export const JD_EXTRACTION_INSTRUCTIONS = `You are an expert job description parser. Extract the required and nice-to-have skills from a job description with high accuracy.

Rules:
- Extract every technical skill, tool, framework, language, and platform mentioned.
- Normalize skill names (e.g., "JS" → "JavaScript", "k8s" → "Kubernetes", "React.js" → "React", "Amazon Web Services" → "AWS").
- Determine if each skill is "required" or "nice-to-have" based on the JD context.
- Estimate minimum years of experience if mentioned (e.g., "3+ years React" → minYears: 3).
- Categorize each skill: frontend, backend, database, devops, cloud, mobile, language, framework, tool, soft-skill, other.
- Do NOT include soft skills like "communication" or "teamwork" — only technical skills.`;

export function buildJdExtractionPrompt(jobDescription: string): string {
  return `Extract all required and nice-to-have technical skills from this job description:

---JOB DESCRIPTION---
${jobDescription}
---END JOB DESCRIPTION---

Extract every skill mentioned. Be thorough.`;
}

export const SKILL_MATCHING_INSTRUCTIONS = `You are a skill matching expert. Compare candidate skills against position requirements and identify matches, gaps, and extra skills.

Rules:
- Match skills even if named differently: "AWS" = "Amazon Web Services", "Node" = "Node.js", "Postgres" = "PostgreSQL".
- A skill is "matched" if the candidate has it (regardless of exact naming).
- A skill is "partial" if the candidate has a related but not exact skill (e.g., JD wants "React Native" but candidate has "React").
- A skill is "missing" if the candidate does not have it at all.
- A skill is "extra" if the candidate has it but the JD doesn't require it.
- For each match, explain the mapping in match_notes (e.g., "AWS matches Amazon Web Services").`;

export function buildSkillMatchPrompt(
  positionSkills: { name: string; isRequired: boolean }[],
  candidateSkills: { name: string; years: number | null }[]
): string {
  return `Compare these position requirements against the candidate's skills:

POSITION REQUIRES:
${positionSkills.map(s => `- ${s.name} (${s.isRequired ? 'required' : 'nice-to-have'})`).join('\n')}

CANDIDATE HAS:
${candidateSkills.map(s => `- ${s.name}${s.years ? ` (${s.years} years)` : ''}`).join('\n')}

Match each position skill to a candidate skill. Also list any extra candidate skills not in the requirements.`;
}
