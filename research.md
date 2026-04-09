# Architecting a reliable AI recruiter chatbot over structured and semantic data

**A hybrid tools-first architecture with text-to-SQL fallback, pgvector-native hybrid search, and PostgreSQL Row-Level Security is the optimal path for your stack.** Your three core failure modes — wrong tool, no matching tool, and incomplete answers — stem from a common root: a rigid, static tool surface that can't flex with unpredictable recruiter queries. The solution isn't replacing your 8 tools — it's layering a tiered fallback system beneath them, improving tool routing with few-shot examples and confidence scoring, and adding a text-to-SQL escape hatch for the long tail of queries no pre-built tool anticipated. This architecture, running on Mastra + Express.js + PostgreSQL + pgvector, can reach **90%+ query satisfaction** based on patterns from production systems at Pinterest, LinkedIn, and Ashby.

---

## Your 8 tools aren't the problem — their descriptions and fallback strategy are

Research from OpenAI, Anthropic, and Paragon's 2025 benchmarking study converges on a clear finding: **8 non-overlapping tools is well within the optimal range** for a single LLM agent. OpenAI's function calling guide states that setups with fewer than ~100 tools are "in-distribution," while production data shows accuracy degrades noticeably beyond 15–20 tools. Paragon tested GPT-4o with ~20 tools and measured **74.8% tool correctness** — and found that routing to sub-agents with ~5 tools each produced negligible improvement for GPT-4o specifically (though it helped Claude).

The highest-leverage fix is tool description quality, not tool count. Anthropic's "Writing Effective Tools for Agents" guide (September 2025) identifies the critical failure: vague descriptions that create ambiguity between tools. Each tool description should include trigger phrases ("Use when the user asks about..."), negative examples ("Do NOT use for aggregate statistics — use getStats instead"), expected return format, and example parameter values. In a car-dealer chatbot case study, **adding few-shot examples raised routing precision from ~75% to 92–96%**.

For your system, the recommended tool description pattern looks like this:

- **searchCandidates**: "Search for candidates matching structured criteria: skills, years of experience, location, application date range, employment status. Use when the query involves filtering candidates by specific attributes. Do NOT use for semantic/narrative questions about candidate qualities — use semanticSearch instead. Returns: list of candidate profiles with match metadata."
- **semanticSearch**: "Find candidates whose resumes semantically match a description, job requirement, or qualitative trait (e.g., 'leadership-oriented', 'startup experience', 'strong communicator'). Use when the query involves subjective qualities, cultural fit, or similarity to a job description. Do NOT use for precise numeric filters — use searchCandidates instead."

Additionally, implement a **query classification pre-step** using GPT-4o-mini with structured output. This lightweight router (adding ~200ms) classifies each query into CANDIDATE_SEARCH, CANDIDATE_DETAIL, COMPARISON, ANALYTICS, SEMANTIC, HYBRID, or GENERAL before the main agent selects tools. Embedding-based routers like Semantic Router (aurelio-labs) offer even faster classification at 50–100ms by matching queries against pre-encoded example utterances in vector space.

---

## Text-to-SQL as a controlled escape hatch, not a replacement

The consensus across Google Cloud, Vercel, AWS, LinkedIn, and Pinterest engineering teams is unambiguous: **pure text-to-SQL is fragile; hybrid (tools-first + SQL fallback) wins**. Vercel's own data team built a sophisticated text-to-SQL agent, found it achieved only ~80% success with "constant maintenance," and ultimately simplified their architecture. LinkedIn's SQL Bot uses a multi-agent architecture achieving **95% user satisfaction**, but relies on RAG + knowledge graphs + correction loops — not raw SQL generation alone. State-of-the-art text-to-SQL accuracy sits at **52–67% for GPT-4o on complex benchmarks**, rising to 83–87% with multi-agent correction loops.

For your TypeScript/Express.js/Mastra stack, the most aligned implementation is the **Vercel AI SDK pattern** — native TypeScript, type-safe via Zod, no Python dependencies:

```typescript
const sqlFallbackTool = createTool({
  id: 'freeform-sql',
  description: `Execute a read-only SQL query for recruiting questions that no other tool can answer.
    Schema: candidates(id, tenant_id, name, email, status, years_experience, location),
    positions(id, title, department), candidate_skills(candidate_id, skill_name),
    assessments(candidate_id, position_id, score). Only SELECT queries.`,
  inputSchema: z.object({
    query: z.string(),
    explanation: z.string()
  }),
  execute: async ({ context: { query } }) => {
    if (!query.trim().toUpperCase().startsWith('SELECT')) throw new Error('SELECT only');
    return await executeWithTenantRLS(tenantId, query);
  }
});
```

Mastra has an **official text-to-SQL template** (`npx create-mastra@latest --template text-to-sql`) that demonstrates this pattern. The key architectural decision is making SQL generation the *last resort*, not the first choice. Your pre-built tools should handle 60–70% of queries with parameterized SQL (zero injection risk, predictable performance). The SQL fallback handles the remaining 20–30% with full security layers.

**Five security layers are non-negotiable for LLM-generated SQL.** The ICSE 2025 paper "From Prompt Injections to SQL Injection Attacks" demonstrated that LangChain-based SQL agents are highly susceptible to P2SQL injection — prompt restrictions alone are not provably secure. The required defense-in-depth stack:

1. **Database role hardening**: Create a `ai_reader` PostgreSQL role with SELECT-only permissions
2. **SQL AST parsing**: Use `node-sql-parser` to validate only SELECT statements pass through
3. **PostgreSQL RLS** (see next section): Tenant isolation at the database level
4. **Read-only transactions**: Execute within `BEGIN READ ONLY; ... ROLLBACK;`
5. **Execution limits**: `statement_timeout = '30s'` and automatic `LIMIT 1000` injection

---

## PostgreSQL Row-Level Security is the non-negotiable foundation for multi-tenant SQL

When an LLM generates arbitrary SQL, **you cannot trust prompt instructions to enforce tenant isolation**. PostgreSQL Row-Level Security (RLS) solves this at the database engine level — even if the LLM generates a query without a `WHERE tenant_id = X` clause, RLS silently filters results to the current tenant's data.

The implementation pattern for Express.js with connection pooling:

```sql
-- Enable RLS on every table
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidates FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON candidates
  USING (tenant_id = current_setting('app.current_tenant_id')::INTEGER);
-- Repeat for all 15 tables
```

```typescript
async function executeWithTenantRLS(tenantId: number, sql: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query('SET LOCAL app.current_tenant_id = $1', [tenantId.toString()]);
    await client.query("SET LOCAL statement_timeout = '30s'");
    const result = await client.query(sql);
    await client.query('COMMIT');
    return result.rows;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
```

The critical detail: use `SET LOCAL` (transaction-scoped), never `SET` (session-scoped), because connection pools reuse sessions across requests. This pattern ensures that even if the LLM is manipulated via prompt injection to query another tenant's data, PostgreSQL itself blocks the access. AWS, Nile, and Crunchy Data all document this as the gold standard for multi-tenant SaaS with dynamic SQL.

---

## Hybrid queries need pgvector's single-query architecture, not separate pipelines

Your recruiter's query "find candidates with startup experience who also match more than 80% on this JD" demands *simultaneous* semantic and structured filtering. pgvector's killer advantage over external vector databases is that **embeddings live alongside relational data in the same query, same transaction, same index scan**. You don't need to query Pinecone separately and then merge results in application code.

The production-ready pattern uses CTEs to combine vector similarity with structured filters in a single SQL statement:

```sql
WITH jd_embedding AS (
  SELECT $1::vector(1536) AS vec
),
qualified AS (
  SELECT c.id, c.name, c.years_experience,
         1 - (r.embedding <=> (SELECT vec FROM jd_embedding)) AS similarity
  FROM candidates c
  JOIN resumes r ON r.candidate_id = c.id
  WHERE c.status = 'active'
    AND EXISTS (
      SELECT 1 FROM candidate_skills cs
      WHERE cs.candidate_id = c.id AND cs.skill_name = ANY($2::text[])
    )
)
SELECT id, name, years_experience,
       ROUND((similarity * 100)::numeric, 1) AS jd_match_pct
FROM qualified
WHERE similarity >= 0.80
ORDER BY similarity DESC LIMIT 20;
```

For unified ranking across semantic and structured dimensions, use a **weighted linear combination**:

```sql
(0.50 * semantic_similarity) +
(0.25 * skills_match_ratio) +
(0.15 * normalized_assessment_score) +
(0.10 * experience_score)
AS unified_score
```

pgvector 0.8.0+ introduced **iterative index scans**, providing a 5.7x performance improvement for filtered vector searches. Enable this with `SET hnsw.iterative_scan = relaxed_order;`. Create HNSW indexes on embeddings (`m=16, ef_construction=256`) alongside B-tree indexes on frequently filtered columns (status, skill_name, years_experience). For text-embedding-3-small's 1536 dimensions, this architecture handles up to ~5M vectors efficiently on a single PostgreSQL node.

For queries that combine full-text keyword search with vector similarity, the **Reciprocal Rank Fusion (RRF)** pattern merges ranked lists from each signal without requiring score normalization — run each retrieval method, rank results independently, then combine with `1/(rank + k)` scoring where `k=60` is standard.

---

## The tiered fallback chain that eliminates hallucination on unmatched queries

Your third failure mode — no tool matches, so the agent hallucinates — requires a deliberate fallback architecture. The recommended six-step chain, implementable as a Mastra workflow:

| Step | Confidence threshold | Action |
|------|---------------------|--------|
| 1. Query analysis | — | GPT-4o-mini decomposes query, classifies type, estimates confidence |
| 2. Specific tool | ≥ 0.7 | Route to best-matching pre-built tool (searchCandidates, getStats, etc.) |
| 3. Hybrid search | 0.5–0.7 | Universal tool combining vector + structured search with caveat: "I interpreted your request as..." |
| 4. Text-to-SQL | 0.3–0.5 | Generate read-only SQL, validate AST, execute with RLS. Retry once on error |
| 5. Clarification | < 0.3 | Generate 2–3 specific options: "Did you mean [A] or [B]?" |
| 6. Graceful limit | All fail | "I can help with candidate search, comparisons, skill gaps, and analytics. Could you rephrase?" |

Implement confidence scoring via structured output:

```typescript
const routingSchema = z.object({
  selectedTool: z.enum([
    'searchCandidates', 'getCandidateDetail', 'compareCandidates',
    'getSkillGap', 'getStats', 'searchByCompany', 'getPosition',
    'semanticSearch', 'hybridSearch', 'freeformSQL', 'askClarification'
  ]),
  confidence: z.number().min(0).max(1),
  reasoning: z.string()
});
```

Google Cloud's production text-to-SQL system uses a similar disambiguation pattern: when the system detects ambiguity (e.g., "best candidate" — by assessment score or JD match?), the LLM generates a clarifying question rather than guessing. The key principle: **always return something** — even partial results with an explanation of what was searched and what was missing. Mastra's workflow system supports this via conditional branching (`.then(step, { when: ... })`) and its processor pipeline enables retry-with-feedback via `abort(reason, { retry: true })`.

---

## What production recruiting platforms actually do

No major ATS platform has shipped a true general-purpose NL query interface. **Ashby is the closest** — it offers NL-to-filter translation where recruiters describe candidates in plain language and the AI builds structured search filters, which users can review and tweak. This "NL → structured filter" pattern is architecturally significant: rather than generating raw SQL, it translates natural language into the platform's existing filter system, which is safer and more auditable.

**SeekOut** ships SeekOut Assist, a GPT-powered conversational search that translates plain language into sophisticated queries across 800M+ profiles. **Greenhouse** uses AI for candidate ranking (Talent Match) and resume parsing but not NL querying. **Lever** has no NL search natively — third-party products like CandidateSearch.ai provide NL search overlays. **Eightfold.ai** uses deep learning on 1.6B+ career profiles for skills-based matching but doesn't expose a conversational NL interface.

Pinterest's internal text-to-SQL system provides the most relevant architectural case study. Their v1 (user selects tables → schema injection → LLM generates SQL) achieved only 20% first-shot acceptance. Their v2 added a **vector index of table summaries** for automatic table selection and pre-processed low-cardinality column values into schema context, improving acceptance to 40% and task completion speed by 35%. The key lesson: schema context engineering — including sample data, enumerated values, join paths, and business glossary mappings — matters more than model selection.

The most relevant open-source project is **WrenAI** (github.com/Canner/WrenAI), which implements text-to-SQL with a semantic layer that encodes business definitions so LLMs don't guess metric meanings. While Python-based, its architectural patterns — semantic modeling, RAG-augmented SQL generation, query correction loops — translate directly to your Mastra implementation.

---

## Mastra-specific implementation patterns

Mastra (20.9k+ GitHub stars, Apache 2.0) provides the right primitives for this architecture, though you'll assemble them yourself rather than using pre-built abstractions.

**Dynamic tool control at runtime** is supported via `RuntimeContext` and `activeTools`:

```typescript
// Dynamically limit tools based on query classification
const routeResult = await classifyQuery(userMessage);
const activeToolSet = routeResult.type === 'semantic'
  ? ['semanticSearch', 'hybridSearch']
  : routeResult.type === 'structured'
  ? ['searchCandidates', 'getStats', 'freeformSQL']
  : undefined; // all tools

await agent.generate(userMessage, { activeTools: activeToolSet });
```

**Workflow-based fallback chains** use Mastra's graph-based workflow system:

```typescript
const queryWorkflow = createWorkflow({ id: 'recruiter-query' })
  .then(classifyQueryStep)
  .then(specificToolStep, { when: ({ context }) => context.confidence >= 0.7 })
  .then(hybridSearchStep, { when: ({ context }) => context.confidence >= 0.5 })
  .then(sqlFallbackStep, { when: ({ context }) => context.confidence >= 0.3 })
  .then(clarificationStep, { when: ({ context }) => context.confidence < 0.3 })
  .commit();
```

**Key Mastra limitations** to plan around: there is no built-in SQL agent abstraction (unlike LangChain's SQLDatabaseChain), no semantic layer for business definitions, no automatic schema introspection, and no specialized SQL validation → retry → fix loop. You build all of these using Agent + Tool + Workflow primitives. The framework's processor system handles guardrails (input validation, output filtering, PII detection) and supports retry-with-feedback, but SQL-specific validation is custom code.

Compared to alternatives, Mastra consolidates what you'd otherwise need from Vercel AI SDK (model routing, streaming) + LangGraph.js (workflows) + LangChain (tools, RAG) into a single TypeScript-native framework. The main trade-off versus LangChain.js is ecosystem maturity — LangChain has more pre-built integrations and a larger community, but Mastra's opinionated design reduces boilerplate for TypeScript-first teams already using it.

---

## Conclusion

The optimal architecture for your recruiting chatbot is a **three-tier system**: pre-built parameterized tools handling 60–70% of queries (safe, fast, predictable), a hybrid vector+SQL universal search tool catching 20% of queries that need both semantic and structured matching, and a text-to-SQL fallback for the 10% truly novel queries — all protected by PostgreSQL RLS for tenant isolation and AST-level SQL validation. The three core failure modes resolve through different mechanisms: wrong tool selection improves via description optimization and few-shot examples (documented to reach 92–96% routing accuracy); the "no tool matches" hallucination disappears with confidence-gated fallback chains; and incomplete answers improve through pgvector's single-query hybrid search that combines semantic similarity with structured filters in one SQL statement.

The critical insight from production systems like Pinterest and Ashby is that **schema context engineering outweighs model selection** — investing in annotated DDL, business glossaries, column-value enumerations, and few-shot SQL examples yields more accuracy improvement than any model upgrade. Start with the tools-first + SQL fallback architecture, instrument everything with confidence scores and logging, and let the logs tell you which queries need new pre-built tools versus which ones the SQL fallback handles well enough.