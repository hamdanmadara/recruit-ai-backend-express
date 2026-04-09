import { Agent } from '@mastra/core/agent';
import { RECRUITER_CHAT_INSTRUCTIONS } from '../prompts/recruiter-chat.prompt';
import { searchCandidatesTool } from '../tools/search-candidates.tool';
import { getCandidateDetailTool } from '../tools/get-candidate.tool';
import { compareCandidatesTool } from '../tools/compare-candidates.tool';
import { getSkillGapTool } from '../tools/get-skill-gap.tool';
import { getStatsTool } from '../tools/get-stats.tool';
import { searchByCompanyTool } from '../tools/search-by-company.tool';
import { getPositionTool } from '../tools/get-position.tool';
import { hybridSearchTool } from '../tools/hybrid-search.tool';
import { semanticSearchTool } from '../tools/semantic-search.tool';
import { sqlFallbackTool } from '../tools/sql-fallback.tool';

export const recruiterChatAgent = new Agent({
  name: 'RecruitAI Assistant',
  instructions: RECRUITER_CHAT_INSTRUCTIONS,
  model: 'openai/gpt-4o',
  tools: {
    searchCandidates: searchCandidatesTool,
    getCandidateDetail: getCandidateDetailTool,
    compareCandidates: compareCandidatesTool,
    getSkillGap: getSkillGapTool,
    getStats: getStatsTool,
    searchByCompany: searchByCompanyTool,
    getPosition: getPositionTool,
    hybridSearch: hybridSearchTool,
    semanticSearch: semanticSearchTool,
    sqlFallback: sqlFallbackTool,
  },
});
