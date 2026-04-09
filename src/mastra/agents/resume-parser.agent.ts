import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import { RESUME_EXTRACTION_INSTRUCTIONS, MATCH_SCORING_INSTRUCTIONS } from '../prompts/resume-extraction.prompt';

// -- Schemas --

export const extractedResumeSchema = z.object({
  fullName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  currentTitle: z.string().nullable(),
  totalExperience: z.number().nullable().describe('Total years of experience as decimal, e.g. 6.5'),
  experienceLevel: z.enum(['junior', 'mid', 'senior', 'lead']).nullable(),
  linkedinUrl: z.string().nullable(),
  githubUrl: z.string().nullable(),
  portfolioUrl: z.string().nullable(),
  skills: z.array(
    z.object({
      name: z.string().describe('Normalized skill name'),
      years: z.number().nullable().describe('Years of experience with this skill'),
      category: z
        .enum(['frontend', 'backend', 'database', 'devops', 'cloud', 'mobile', 'language', 'framework', 'tool', 'soft-skill', 'other'])
        .nullable(),
    })
  ),
  education: z.array(
    z.object({
      degree: z.string().nullable().describe('e.g. BS, MS, PhD, MBA'),
      field: z.string().nullable().describe('e.g. Computer Science'),
      institution: z.string().nullable(),
      startYear: z.number().nullable(),
      endYear: z.number().nullable(),
      gpa: z.number().nullable(),
    })
  ),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      employmentType: z.string().nullable().describe('full-time, contract, intern, part-time'),
      startDate: z.string().nullable().describe('ISO date string YYYY-MM-DD or YYYY-MM'),
      endDate: z.string().nullable().describe('ISO date string or null if current'),
      description: z.string().nullable(),
      location: z.string().nullable(),
      isCurrent: z.boolean(),
    })
  ),
  certifications: z.array(
    z.object({
      name: z.string(),
      issuer: z.string().nullable(),
      year: z.number().nullable(),
    })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      technologies: z.string().nullable().describe('Comma-separated technologies used'),
    })
  ),
});

export const matchScoreSchema = z.object({
  matchScore: z.number().min(0).max(100),
  aiSummary: z.string().describe('2-3 sentence summary of candidate fit'),
  strengths: z.array(z.string()).describe('Top strengths relative to the job'),
  gaps: z.array(z.string()).describe('Gaps or weaknesses relative to the job'),
  assessments: z.array(
    z.object({
      label: z.string().describe('Short assessment label, e.g. "Strong React", "Limited AWS"'),
      status: z.enum(['positive', 'warning', 'neutral']),
    })
  ),
});

// -- Agents --

export const resumeExtractorAgent = new Agent({
  name: 'Resume Extractor',
  instructions: RESUME_EXTRACTION_INSTRUCTIONS,
  model: 'openai/gpt-4o-mini',
});

export const matchScorerAgent = new Agent({
  name: 'Match Scorer',
  instructions: MATCH_SCORING_INSTRUCTIONS,
  model: 'openai/gpt-4o-mini',
});

// -- Types --

export type ExtractedResume = z.infer<typeof extractedResumeSchema>;
export type MatchScoreResult = z.infer<typeof matchScoreSchema>;
