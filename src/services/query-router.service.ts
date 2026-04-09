import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

const routerSchema = z.object({
  queryType: z.enum(['STRUCTURED', 'SEMANTIC', 'COMPLEX', 'HYBRID']).describe(
    'STRUCTURED: exact filters like skills, experience, counts, comparisons, specific person lookup, company search. ' +
    'SEMANTIC: subjective qualities like "good leader", "startup mindset", "strong communicator". ' +
    'COMPLEX: unusual analytical questions no pre-built tool handles like "who changed 3 jobs in 2 years". ' +
    'HYBRID: needs both structured filters AND semantic meaning like "React devs with leadership skills".'
  ),
  tool: z.enum([
    'searchCandidates', 'getCandidateDetail', 'compareCandidates',
    'getSkillGap', 'getStats', 'searchByCompany', 'getPosition',
    'hybridSearch', 'semanticSearch', 'sqlFallback'
  ]).describe('The best tool to use first'),
  extractedParams: z.object({
    candidateName: z.string().nullable().optional().describe('If user mentions a specific person'),
    roleKeyword: z.string().nullable().optional().describe('Job role like QA, frontend, DevOps'),
    skills: z.array(z.string()).nullable().optional().describe('Specific skill names mentioned'),
    matchAllSkills: z.boolean().nullable().optional().describe('true = must have ALL skills (default). false = find candidates with ANY/MOST of these skills, ranked by how many they match. Use false for "closest match", "similar", "any of these", "at least some"'),
    minExperience: z.number().nullable().optional().describe('Years mentioned'),
    experienceLevel: z.enum(['junior', 'mid', 'senior', 'lead']).nullable().optional(),
    location: z.string().nullable().optional(),
    company: z.string().nullable().optional().describe('Company name if mentioned'),
    positionTitle: z.string().nullable().optional().describe('Position title if mentioned by name'),
    limit: z.number().nullable().optional().describe('How many results requested'),
    semanticQuery: z.string().nullable().optional().describe('The subjective/fuzzy part of the query for semantic search'),
  }),
});

export type QueryRoute = z.infer<typeof routerSchema>;

const routerAgent = new Agent({
  name: 'Query Router',
  instructions: `You classify recruitment queries and extract parameters.

CLASSIFICATION RULES:
- If query mentions SPECIFIC SKILL NAMES (React, AWS, Docker, Python, etc.) → STRUCTURED, tool: searchCandidates, put them in skills[]
- If query mentions a JOB ROLE (QA, frontend, DevOps, SDET) → STRUCTURED, tool: searchCandidates, put in roleKeyword
- If query asks about a SPECIFIC PERSON by name → STRUCTURED, tool: getCandidateDetail
- If query says "compare" or "vs" or "versus" → STRUCTURED, tool: compareCandidates
- If query asks "how many", "count", "average", "total", "stats" → STRUCTURED, tool: getStats
- If query mentions a COMPANY name ("worked at Google") → STRUCTURED, tool: searchByCompany
- If query mentions a POSITION by title → STRUCTURED, tool: getPosition
- If query asks about SKILL GAP or "missing skills" → STRUCTURED, tool: getSkillGap
- ONLY use SEMANTIC for purely subjective qualities: "good leader", "startup mindset", "strong communicator"
- Use COMPLEX + sqlFallback for analytical/counting questions about specific data like projects, certifications, education, work history details:
  "Which candidate has the most projects?" → COMPLEX, sqlFallback
  "Who has the most certifications?" → COMPLEX, sqlFallback
  "Who changed 3 jobs in 2 years?" → COMPLEX, sqlFallback
  "Average experience by skill?" → COMPLEX, sqlFallback
  "Candidates who graduated after 2020?" → COMPLEX, sqlFallback
  "Who worked at more than 2 companies?" → COMPLEX, sqlFallback
- ONLY use HYBRID when query has BOTH skill names AND subjective qualities

EXAMPLES:
- "Any candidate with AWS, Docker?" → STRUCTURED, searchCandidates, skills: ["AWS", "Docker"]
- "Find QA candidates" → STRUCTURED, searchCandidates, roleKeyword: "QA"
- "Tell me about Hamdan" → STRUCTURED, getCandidateDetail, candidateName: "Hamdan"
- "Compare top 3" → STRUCTURED, compareCandidates, limit: 3
- "How many candidates?" → STRUCTURED, getStats
- "Who worked at Google?" → STRUCTURED, searchByCompany, company: "Google"
- "Good team leader?" → SEMANTIC, semanticSearch, semanticQuery: "good team leader"
- "Who switched companies last year?" → COMPLEX, sqlFallback

- "Any candidate with AWS, Docker, Kubernetes, and React?" → skills: ["AWS","Docker","Kubernetes","React"], matchAllSkills: true
- "Any closest one?" (follow-up to above) → skills: ["AWS","Docker","Kubernetes","React"], matchAllSkills: false
- "Find someone with most of these skills" → matchAllSkills: false
- "remote candidates" → location: "remote"
- "remote friendly" → location: "remote"

IMPORTANT: Leave ALL unmentioned fields as null. Do NOT guess or infer values.`,
  model: 'openai/gpt-4o',
});

export async function classifyQuery(userMessage: string): Promise<QueryRoute> {
  const result = await routerAgent.generate(
    `Classify this recruitment query and extract ONLY explicitly mentioned parameters:\n\n"${userMessage}"`,
    { structuredOutput: { schema: routerSchema as any } }
  );
  const route = result.object as unknown as QueryRoute;
  if (!route || !route.queryType || !route.tool) {
    // Default fallback if router fails
    return {
      queryType: 'STRUCTURED' as const,
      tool: 'searchCandidates' as const,
      extractedParams: {},
    };
  }
  return route;
}
