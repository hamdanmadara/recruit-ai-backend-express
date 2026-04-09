export const RESUME_EXTRACTION_INSTRUCTIONS = `You are an expert resume parser for a recruitment platform. Your job is to extract structured data from raw resume text with high accuracy.

Rules:
- Extract ONLY what is explicitly stated in the resume. Do not invent or assume data.
- For skills, estimate years of experience based on which jobs actually used that skill and their durations. If a skill is listed but never used in any job, set years to null.
- For total_experience: Calculate ACTUAL working months by adding up each job's duration individually. Do NOT just subtract earliest date from latest date. Account for:
  - Overlapping jobs (two jobs running simultaneously count as one period, not double)
  - Gaps between jobs (don't count gaps as experience)
  - Example: Job A (Jan 2022 - Dec 2023) = 24 months, Job B (Jun 2024 - Dec 2024) = 6 months. Total = 30 months = 2.5 years, NOT 3 years.
  - Round to one decimal place.
- For experience_level: junior (0-2 years), mid (2-4 years), senior (5-8 years), lead (8+ years).
- If a field cannot be determined, return null for that field.
- Normalize skill names (e.g., "JS" → "JavaScript", "k8s" → "Kubernetes", "React.js" → "React").
- For education degree, use standard abbreviations: "BS", "MS", "PhD", "MBA", "BA", "MA", "Associate".
- Today's date is ${new Date().toISOString().split('T')[0]}. Use this to calculate duration of "Present" jobs.`;

export function buildExtractionPrompt(resumeText: string): string {
  return `Extract all structured data from the following resume text:

---RESUME START---
${resumeText}
---RESUME END---

Extract every piece of information available. Be thorough and accurate.`;
}

export const MATCH_SCORING_INSTRUCTIONS = `You are a recruitment matching expert. Given a candidate's extracted profile and a job description, you must:

1. Calculate an overall match score (0-100) based on skills overlap, experience level, education fit, and role relevance.
2. Identify the top strengths of this candidate relative to the job.
3. Identify gaps or weaknesses relative to the job requirements.
4. Generate a concise 2-3 sentence AI summary of the candidate's fit.
5. Generate assessment labels (positive/warning/neutral) for key criteria.

Scoring guidelines:
- 90-100: Near-perfect match — has all required skills with sufficient experience
- 75-89: Strong match — has most required skills, minor gaps
- 60-74: Moderate match — has some required skills, notable gaps
- 40-59: Weak match — missing several key requirements
- 0-39: Poor match — fundamentally misaligned with the role`;

export function buildMatchPrompt(resumeText: string, jobDescription: string): string {
  return `Evaluate how well this candidate matches the job.

---JOB DESCRIPTION---
${jobDescription}
---END JOB DESCRIPTION---

---CANDIDATE RESUME---
${resumeText}
---END CANDIDATE RESUME---

Score the match and provide detailed assessment.`;
}
