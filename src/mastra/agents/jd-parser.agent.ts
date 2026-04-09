import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import { JD_EXTRACTION_INSTRUCTIONS, SKILL_MATCHING_INSTRUCTIONS } from '../prompts/jd-extraction.prompt';

// -- Schemas --

export const jdSkillsSchema = z.object({
  skills: z.array(
    z.object({
      name: z.string().describe('Normalized skill name'),
      isRequired: z.boolean().describe('true if required, false if nice-to-have'),
      minYears: z.number().nullable().describe('Minimum years required, null if not specified'),
      category: z
        .enum(['frontend', 'backend', 'database', 'devops', 'cloud', 'mobile', 'language', 'framework', 'tool', 'other'])
        .nullable(),
    })
  ),
});

export const skillMatchSchema = z.object({
  matches: z.array(
    z.object({
      jdSkill: z.string().describe('Skill name from the JD'),
      resumeSkill: z.string().nullable().describe('Matching skill from resume, null if missing'),
      status: z.enum(['matched', 'missing', 'partial']),
      matchNotes: z.string().nullable().describe('Brief explanation of the match'),
    })
  ),
  extraSkills: z.array(
    z.object({
      resumeSkill: z.string().describe('Extra skill from resume not in JD'),
      matchNotes: z.string().nullable(),
    })
  ),
});

// -- Agents --

export const jdExtractorAgent = new Agent({
  name: 'JD Skill Extractor',
  instructions: JD_EXTRACTION_INSTRUCTIONS,
  model: 'openai/gpt-4o-mini',
});

export const skillMatcherAgent = new Agent({
  name: 'Skill Matcher',
  instructions: SKILL_MATCHING_INSTRUCTIONS,
  model: 'openai/gpt-4o-mini',
});

// -- Types --

export type JdSkills = z.infer<typeof jdSkillsSchema>;
export type SkillMatchResult = z.infer<typeof skillMatchSchema>;
