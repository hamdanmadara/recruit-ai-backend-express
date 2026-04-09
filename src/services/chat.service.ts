import { Agent } from '@mastra/core/agent';
import { query, queryOne } from '../config/database';
import { classifyQuery, QueryRoute } from './query-router.service';
import { executeQuery, QueryResult } from './query-executor.service';
import { generateSqlAndExecute } from './sql-fallback.service';

const formatterAgent = new Agent({
  name: 'Response Formatter',
  instructions: `You format recruitment data into concise, readable responses for recruiters.

RULES:
- Answer ONLY what was asked. Nothing extra.
- "How many candidates?" → Just the number. Not a list of candidates.
- "Find QA candidates" → Name, title, match score, key skills. NOT full profiles.
- "What's Hamdan's email?" → Just the email.
- "Compare candidates" → Side-by-side key differences only.
- Keep responses SHORT. Recruiters are busy.
- Include resume download links when available.
- Never show database IDs. Use names.
- If data contains an error, explain it simply.
- If no results found, say so clearly in one sentence.
- Format nicely with bullet points and bold names.`,
  model: 'openai/gpt-4o-mini',
});

interface ChatInput {
  userId: string;
  message: string;
  threadId?: string;
  positionId?: string;
}

interface ChatResponse {
  threadId: string;
  response: string;
  route: { queryType: string; tool: string };
}

export async function chat(input: ChatInput): Promise<ChatResponse> {
  const { userId, message, positionId } = input;
  let { threadId } = input;

  // Create or get thread
  if (!threadId) {
    const thread = await queryOne(
      `INSERT INTO chat_threads (user_id, position_id, title) VALUES ($1, $2, $3) RETURNING *`,
      [userId, positionId || null, message.substring(0, 100)]
    );
    if (!thread) throw Object.assign(new Error('Failed to create chat thread'), { statusCode: 500 });
    threadId = thread.id;
  }

  // Save user message
  await queryOne(
    `INSERT INTO chat_messages (thread_id, role, content) VALUES ($1, 'user', $2) RETURNING id`,
    [threadId, message]
  );

  let responseText: string;
  let route: QueryRoute;

  try {
    // Load recent conversation for context
    const recentMessages = await query(
      `SELECT role, content FROM chat_messages WHERE thread_id = $1 ORDER BY created_at DESC LIMIT 4`,
      [threadId]
    );
    const conversationContext = recentMessages.reverse().map((m: any) => `${m.role}: ${m.content}`).join('\n');

    // Step 1: Router classifies the query WITH conversation context
    console.log('[chat] Classifying query...');
    const fullContext = conversationContext
      ? `Previous conversation:\n${conversationContext}\n\nLatest question: "${message}"`
      : message;
    route = await classifyQuery(fullContext);
    console.log('[chat] Route:', JSON.stringify({ type: route.queryType, tool: route.tool, params: route.extractedParams }));

    // Step 2a: Override router if it misclassified
    // BUT never override if router explicitly chose sqlFallback — it knows it needs custom SQL
    if (route.tool !== 'sqlFallback') {
      if (route.extractedParams.skills?.length && route.tool !== 'searchCandidates') {
        console.log('[chat] Override: skills detected, forcing searchCandidates');
        route.queryType = 'STRUCTURED';
        route.tool = 'searchCandidates';
      }
      if (route.extractedParams.candidateName && route.tool !== 'getCandidateDetail' && route.tool !== 'getSkillGap' && route.tool !== 'compareCandidates') {
        console.log('[chat] Override: candidate name detected, forcing getCandidateDetail');
        route.queryType = 'STRUCTURED';
        route.tool = 'getCandidateDetail';
      }
      if (route.extractedParams.company && route.tool !== 'searchByCompany') {
        console.log('[chat] Override: company detected, forcing searchByCompany');
        route.queryType = 'STRUCTURED';
        route.tool = 'searchByCompany';
      }
    }

    // Step 2b: Execute — if router says sqlFallback, go directly to Layer 3
    let result: QueryResult;
    if (route.tool === 'sqlFallback') {
      console.log('[chat] Router picked SQL fallback, going to Layer 3 directly');
      try {
        result = await generateSqlAndExecute(fullContext, userId, positionId || null);
      } catch (err: any) {
        console.error('[chat] SQL fallback error:', err.message);
        result = { data: { message: 'No matching data found.' }, source: 'sqlFallback', isEmpty: true };
      }
    } else {
      console.log('[chat] Executing:', route.tool);
      result = await executeQuery(route, userId, positionId || null);
    }

    // Step 3: Cascading fallback — try next layer if empty
    // BUT: if it was a specific skills/structured query that returned 0, don't fuzzy-search
    // Only fallback to semantic for NON-skill queries
    const isSkillsQuery = route.extractedParams.skills?.length;
    const isRoleQuery = !!route.extractedParams.roleKeyword;
    const isStructuredSpecific = isSkillsQuery || isRoleQuery || route.extractedParams.candidateName || route.extractedParams.company;

    if (result.isEmpty && !isStructuredSpecific && route.queryType !== 'SEMANTIC') {
      console.log('[chat] Layer 1 empty (non-specific), trying semantic search...');
      const semanticRoute: QueryRoute = {
        ...route,
        queryType: 'SEMANTIC',
        tool: 'semanticSearch',
        extractedParams: { ...route.extractedParams, semanticQuery: message },
      };
      result = await executeQuery(semanticRoute, userId, positionId || null);
    }

    // Layer 3: SQL fallback — try for ANY still-empty result (last resort)
    if (result.isEmpty) {
      console.log('[chat] All layers empty, trying SQL fallback...');
      try {
        result = await generateSqlAndExecute(fullContext, userId, positionId || null);
      } catch (err: any) {
        console.error('[chat] SQL fallback error:', err.message);
        result = { data: { message: 'No matching data found for your query.' }, source: 'sqlFallback', isEmpty: true };
      }
    }

    // Step 4: Format the response with conversation context (GPT-4o-mini, fast)
    console.log('[chat] Formatting response...');

    const formatPrompt = `${conversationContext ? `Recent conversation:\n${conversationContext}\n\n` : ''}The recruiter's latest question: "${message}"

Data from database:
${JSON.stringify(result.data, null, 2)}

Format a concise response answering ONLY what was asked. If this is a follow-up question (like "give me their resume links"), use the data above to answer in context of the previous conversation. Do not add extra information.`;

    const formatResult = await formatterAgent.generate(formatPrompt);
    responseText = formatResult.text || 'Sorry, I could not generate a response.';

  } catch (err: any) {
    console.error('[chat] Error:', err.message);
    responseText = 'I encountered an issue processing your request. Please try rephrasing your question.';
    route = { queryType: 'ERROR', tool: 'none', extractedParams: {} } as any;
  }

  // Save assistant response
  await queryOne(
    `INSERT INTO chat_messages (thread_id, role, content, metadata) VALUES ($1, 'assistant', $2, $3) RETURNING id`,
    [threadId, responseText, JSON.stringify({ route: { type: route.queryType, tool: route.tool } })]
  );

  return {
    threadId: threadId!,
    response: responseText,
    route: { queryType: route.queryType, tool: route.tool },
  };
}

export async function getThreads(userId: string) {
  return query(
    `SELECT t.*,
       (SELECT content FROM chat_messages WHERE thread_id = t.id ORDER BY created_at DESC LIMIT 1) AS last_message,
       (SELECT COUNT(*) FROM chat_messages WHERE thread_id = t.id) AS message_count
     FROM chat_threads t WHERE t.user_id = $1 ORDER BY t.updated_at DESC`,
    [userId]
  );
}

export async function getThreadMessages(threadId: string, userId: string) {
  const thread = await queryOne('SELECT * FROM chat_threads WHERE id = $1 AND user_id = $2', [threadId, userId]);
  if (!thread) return null;

  const messages = await query(
    'SELECT id, role, content, created_at FROM chat_messages WHERE thread_id = $1 ORDER BY created_at ASC',
    [threadId]
  );

  return { thread, messages };
}
