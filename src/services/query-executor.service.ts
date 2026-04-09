import { query, queryOne } from '../config/database';
import { generateEmbedding } from '../utils/embeddings';
import { pgVector, INDEX_NAME } from '../config/vector';
import { secureQuery } from '../utils/secureQuery';
import { QueryRoute } from './query-router.service';

export interface QueryResult {
  data: any;
  source: string;
  isEmpty: boolean;
}

export async function executeQuery(
  route: QueryRoute,
  userId: string,
  positionId: string | null
): Promise<QueryResult> {
  const p = route.extractedParams;

  try {
    switch (route.tool) {
      case 'searchCandidates':
        return await searchCandidates(userId, positionId, p);

      case 'getCandidateDetail':
        return await getCandidateDetail(userId, positionId, p.candidateName);

      case 'compareCandidates':
        return await compareCandidates(userId, positionId, p);

      case 'getSkillGap':
        return await getSkillGap(userId, positionId, p.candidateName);

      case 'getStats':
        return await getStats(userId, positionId);

      case 'searchByCompany':
        return await searchByCompany(userId, positionId, p.company);

      case 'getPosition':
        return await getPositions(userId, p.positionTitle);

      case 'hybridSearch':
        return await hybridSearch(userId, positionId, p);

      case 'semanticSearch':
        return await semanticSearch(userId, positionId, p.semanticQuery || '');

      case 'sqlFallback':
        return { data: null, source: 'sqlFallback', isEmpty: true };

      default:
        return { data: null, source: 'unknown', isEmpty: true };
    }
  } catch (err: any) {
    console.error(`[query-executor] ${route.tool} error:`, err.message);
    return { data: { error: err.message }, source: route.tool, isEmpty: true };
  }
}

// --- Tool implementations ---

async function searchCandidates(userId: string, positionId: string | null, p: any): Promise<QueryResult> {
  const conditions = [`cp.user_id = $1`];
  const params: any[] = [userId];
  let idx = 2;

  if (positionId) {
    conditions.push(`cp.position_id = $${idx++}`);
    params.push(positionId);
  }

  if (p.skills?.length) {
    if (p.matchAllSkills === false) {
      // Partial match — find candidates with ANY of these skills, ranked by how many they have
      conditions.push(`c.id IN (
        SELECT cs2.candidate_id FROM candidate_skills cs2
        JOIN skills s2 ON s2.id = cs2.skill_id
        WHERE LOWER(s2.name) = ANY($${idx++})
      )`);
      params.push(p.skills.map((s: string) => s.toLowerCase()));
    } else {
      // Strict match — must have ALL skills
      conditions.push(`c.id IN (
        SELECT cs2.candidate_id FROM candidate_skills cs2
        JOIN skills s2 ON s2.id = cs2.skill_id
        WHERE LOWER(s2.name) = ANY($${idx++})
        GROUP BY cs2.candidate_id
        HAVING COUNT(DISTINCT LOWER(s2.name)) = $${idx++}
      )`);
      params.push(p.skills.map((s: string) => s.toLowerCase()));
      params.push(p.skills.length);
    }
  }

  if (p.roleKeyword) {
    conditions.push(`(
      LOWER(c.current_title) LIKE $${idx} OR
      c.id IN (SELECT ce.candidate_id FROM candidate_experience ce WHERE LOWER(ce.title) LIKE $${idx})
    )`);
    params.push(`%${p.roleKeyword.toLowerCase()}%`);
    idx++;
  }

  if (p.minExperience) {
    conditions.push(`c.total_experience >= $${idx++}`);
    params.push(p.minExperience);
  }

  if (p.experienceLevel) {
    conditions.push(`c.experience_level = $${idx++}`);
    params.push(p.experienceLevel);
  }

  if (p.location) {
    conditions.push(`(LOWER(c.location) LIKE $${idx} OR LOWER(cp.raw_text) LIKE $${idx})`);
    params.push(`%${p.location.toLowerCase()}%`);
    idx++;
  }

  const limit = p.limit || 10;

  const sql = `
    SELECT * FROM (
      SELECT DISTINCT ON (c.id)
        c.id, c.full_name, c.email, c.current_title, c.location,
        c.total_experience, c.experience_level,
        cp.match_score, cp.ai_summary, cp.status AS position_status,
        cp.resume_url, p.title AS position_title,
        COALESCE(
          (SELECT jsonb_agg(jsonb_build_object('name', s.name, 'years', cs.years) ORDER BY cs.years DESC NULLS LAST)
           FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
           WHERE cs.candidate_id = c.id), '[]'::jsonb
        ) AS skills${p.skills?.length && p.matchAllSkills === false ? `,
        (SELECT COUNT(DISTINCT LOWER(s3.name)) FROM candidate_skills cs3
         JOIN skills s3 ON s3.id = cs3.skill_id
         WHERE cs3.candidate_id = c.id AND LOWER(s3.name) = ANY(ARRAY[${p.skills.map((s: string) => `'${s.toLowerCase().replace(/'/g, "''")}'`).join(',')}])
        ) AS matched_skill_count` : ''}
      FROM candidates c
      INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
      LEFT JOIN positions p ON p.id = cp.position_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.id, cp.match_score DESC NULLS LAST
    ) AS deduped
    ORDER BY ${p.skills?.length && p.matchAllSkills === false ? 'matched_skill_count DESC NULLS LAST,' : ''} match_score DESC NULLS LAST
    LIMIT $${idx}
  `;
  params.push(Math.min(Math.max(parseInt(String(limit)) || 10, 1), 50));

  const rows = await query(sql, params);
  return { data: { count: rows.length, candidates: rows }, source: 'searchCandidates', isEmpty: rows.length === 0 };
}

async function getCandidateDetail(userId: string, positionId: string | null, name: string | null | undefined): Promise<QueryResult> {
  if (!name) return { data: { error: 'No candidate name provided' }, source: 'getCandidateDetail', isEmpty: true };

  const candidate = await queryOne(
    `SELECT c.* FROM candidates c
     INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
     WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2 LIMIT 1`,
    [userId, `%${name.toLowerCase()}%`]
  ) as any;

  if (!candidate) return { data: { error: `"${name}" not found` }, source: 'getCandidateDetail', isEmpty: true };

  const [skills, education, experience, certifications, projects, positionData] = await Promise.all([
    query(`SELECT s.name, cs.years FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.candidate_id = $1 ORDER BY cs.years DESC NULLS LAST`, [candidate.id]),
    query('SELECT degree, field, institution, end_year FROM candidate_education WHERE candidate_id = $1', [candidate.id]),
    query('SELECT title, company, start_date, end_date, is_current FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC NULLS LAST', [candidate.id]),
    query('SELECT name, issuer, year FROM candidate_certifications WHERE candidate_id = $1', [candidate.id]),
    query('SELECT name, description, technologies FROM candidate_projects WHERE candidate_id = $1', [candidate.id]),
    positionId
      ? queryOne(`SELECT match_score, ai_summary, strengths, gaps, status, resume_url FROM candidate_positions WHERE candidate_id = $1 AND position_id = $2 AND user_id = $3`, [candidate.id, positionId, userId])
      : queryOne(`SELECT match_score, ai_summary, strengths, gaps, status, resume_url FROM candidate_positions WHERE candidate_id = $1 AND user_id = $2 ORDER BY match_score DESC NULLS LAST LIMIT 1`, [candidate.id, userId]),
  ]);

  const pd = positionData as any;

  return {
    data: {
      name: candidate.full_name, email: candidate.email, phone: candidate.phone,
      location: candidate.location, title: candidate.current_title,
      experience: candidate.total_experience, experienceLevel: candidate.experience_level,
      linkedin: candidate.linkedin_url, github: candidate.github_url,
      skills, education, workHistory: experience, certifications, projects,
      matchScore: pd?.match_score, summary: pd?.ai_summary,
      strengths: pd?.strengths, gaps: pd?.gaps, status: pd?.status, resumeUrl: pd?.resume_url,
    },
    source: 'getCandidateDetail',
    isEmpty: false,
  };
}

async function compareCandidates(userId: string, positionId: string | null, p: any): Promise<QueryResult> {
  let candidateIds: string[] = [];

  if (p.candidateName) {
    // Single name mentioned — shouldn't be here, but handle it
    const rows = await query(
      `SELECT DISTINCT c.id FROM candidates c INNER JOIN candidate_positions cp ON cp.candidate_id = c.id WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2`,
      [userId, `%${p.candidateName.toLowerCase()}%`]
    );
    candidateIds = rows.map((r: any) => r.id);
  }

  if (candidateIds.length === 0) {
    const filter = positionId
      ? { sql: 'WHERE cp.user_id = $1 AND cp.position_id = $2', params: [userId, positionId] }
      : { sql: 'WHERE cp.user_id = $1', params: [userId] };

    const rows = await query(
      `SELECT DISTINCT ON (cp.candidate_id) cp.candidate_id, cp.match_score
       FROM candidate_positions cp ${filter.sql}
       ORDER BY cp.candidate_id, cp.match_score DESC NULLS LAST`,
      filter.params
    );

    candidateIds = rows
      .sort((a: any, b: any) => (b.match_score || 0) - (a.match_score || 0))
      .slice(0, p.limit || 3)
      .map((r: any) => r.candidate_id);
  }

  if (candidateIds.length === 0) return { data: { error: 'No candidates to compare' }, source: 'compareCandidates', isEmpty: true };

  const candidates = await Promise.all(candidateIds.map(async (cid: string) => {
    const [cRows, skills, exp, pd] = await Promise.all([
      query('SELECT * FROM candidates WHERE id = $1', [cid]),
      query(`SELECT s.name, cs.years FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.candidate_id = $1 ORDER BY cs.years DESC NULLS LAST`, [cid]),
      query('SELECT title, company, start_date, end_date, is_current FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC NULLS LAST', [cid]),
      positionId
        ? queryOne('SELECT match_score, ai_summary, strengths, gaps, resume_url FROM candidate_positions WHERE candidate_id = $1 AND position_id = $2', [cid, positionId])
        : queryOne('SELECT match_score, ai_summary, strengths, gaps, resume_url FROM candidate_positions WHERE candidate_id = $1 ORDER BY match_score DESC NULLS LAST LIMIT 1', [cid]),
    ]);
    const c = cRows[0] as any;
    const posData = pd as any;
    if (!c) return null;
    return {
      name: c.full_name, title: c.current_title, location: c.location,
      experience: c.total_experience, matchScore: posData?.match_score,
      strengths: posData?.strengths, gaps: posData?.gaps, resumeUrl: posData?.resume_url,
      skills, workHistory: exp,
    };
  }));

  return { data: { count: candidates.filter(Boolean).length, candidates: candidates.filter(Boolean) }, source: 'compareCandidates', isEmpty: candidates.filter(Boolean).length === 0 };
}

async function getSkillGap(userId: string, positionId: string | null, name: string | null | undefined): Promise<QueryResult> {
  if (!name) return { data: { error: 'No candidate name provided' }, source: 'getSkillGap', isEmpty: true };

  const candidate = await queryOne(
    `SELECT c.id FROM candidates c INNER JOIN candidate_positions cp ON cp.candidate_id = c.id WHERE cp.user_id = $1 AND LOWER(c.full_name) LIKE $2 LIMIT 1`,
    [userId, `%${name.toLowerCase()}%`]
  ) as any;

  if (!candidate) return { data: { error: `"${name}" not found` }, source: 'getSkillGap', isEmpty: true };

  const cp = positionId
    ? await queryOne('SELECT id, position_id FROM candidate_positions WHERE candidate_id = $1 AND position_id = $2', [candidate.id, positionId])
    : await queryOne('SELECT id, position_id FROM candidate_positions WHERE candidate_id = $1 ORDER BY match_score DESC NULLS LAST LIMIT 1', [candidate.id]);

  if (!cp) return { data: { error: 'No position data for this candidate' }, source: 'getSkillGap', isEmpty: true };
  const cpData = cp as any;

  const [posSkills, candSkills] = await Promise.all([
    query(`SELECT s.name, ps.is_required FROM position_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.position_id = $1`, [cpData.position_id]),
    query(`SELECT s.name, cs.years FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.candidate_id = $1`, [candidate.id]),
  ]);

  const candSet = new Set(candSkills.map((s: any) => s.name.toLowerCase()));
  const matched = posSkills.filter((s: any) => candSet.has(s.name.toLowerCase()));
  const missing = posSkills.filter((s: any) => !candSet.has(s.name.toLowerCase()));
  const posSet = new Set(posSkills.map((s: any) => s.name.toLowerCase()));
  const extra = candSkills.filter((s: any) => !posSet.has(s.name.toLowerCase()));

  return {
    data: {
      matched: matched.map((s: any) => ({ skill: s.name, required: s.is_required })),
      missing: missing.map((s: any) => ({ skill: s.name, required: s.is_required })),
      extra: extra.map((s: any) => ({ skill: s.name, years: s.years })),
      matchRate: `${matched.length}/${posSkills.length} position skills matched`,
    },
    source: 'getSkillGap', isEmpty: false,
  };
}

async function getStats(userId: string, positionId: string | null): Promise<QueryResult> {
  const cond = positionId ? 'WHERE cp.user_id = $1 AND cp.position_id = $2' : 'WHERE cp.user_id = $1';
  const params = positionId ? [userId, positionId] : [userId];

  const [stats, topSkills] = await Promise.all([
    queryOne(`SELECT COUNT(DISTINCT cp.candidate_id) AS total, COUNT(DISTINCT cp.candidate_id) FILTER (WHERE cp.status='shortlisted') AS shortlisted, ROUND(AVG(cp.match_score),1) AS avg_score, MAX(cp.match_score) AS top_score FROM candidate_positions cp ${cond}`, params),
    query(`SELECT s.name, COUNT(DISTINCT cs.candidate_id) AS cnt FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id JOIN candidate_positions cp ON cp.candidate_id = cs.candidate_id ${cond} GROUP BY s.name ORDER BY cnt DESC LIMIT 10`, params),
  ]);

  return { data: { total: parseInt(stats?.total || '0'), shortlisted: parseInt(stats?.shortlisted || '0'), avgScore: parseFloat(stats?.avg_score || '0'), topScore: parseFloat(stats?.top_score || '0'), topSkills }, source: 'getStats', isEmpty: false };
}

async function searchByCompany(userId: string, positionId: string | null, company: string | null | undefined): Promise<QueryResult> {
  if (!company) return { data: { error: 'No company name provided' }, source: 'searchByCompany', isEmpty: true };

  const conds = ['cp.user_id = $1', 'LOWER(ce.company) LIKE $2'];
  const params: any[] = [userId, `%${company.toLowerCase()}%`];
  if (positionId) { conds.push('cp.position_id = $3'); params.push(positionId); }

  const rows = await query(`
    SELECT DISTINCT ON (c.id) c.full_name, c.current_title, ce.title AS role_at_company, ce.company, ce.start_date, ce.end_date, cp.match_score, cp.resume_url
    FROM candidates c JOIN candidate_experience ce ON ce.candidate_id = c.id INNER JOIN candidate_positions cp ON cp.candidate_id = c.id
    WHERE ${conds.join(' AND ')} ORDER BY c.id, cp.match_score DESC NULLS LAST
  `, params);

  return { data: { count: rows.length, candidates: rows }, source: 'searchByCompany', isEmpty: rows.length === 0 };
}

async function getPositions(userId: string, titleKeyword: string | null | undefined): Promise<QueryResult> {
  const rows = titleKeyword
    ? await query(`SELECT p.id, p.title, p.status, COUNT(cp.id) AS resume_count, ROUND(AVG(cp.match_score),1) AS avg_score FROM positions p LEFT JOIN candidate_positions cp ON cp.position_id = p.id WHERE p.user_id = $1 AND LOWER(p.title) LIKE $2 GROUP BY p.id ORDER BY p.created_at DESC`, [userId, `%${titleKeyword.toLowerCase()}%`])
    : await query(`SELECT p.id, p.title, p.status, COUNT(cp.id) AS resume_count, ROUND(AVG(cp.match_score),1) AS avg_score FROM positions p LEFT JOIN candidate_positions cp ON cp.position_id = p.id WHERE p.user_id = $1 GROUP BY p.id ORDER BY p.created_at DESC`, [userId]);

  return { data: { count: rows.length, positions: rows }, source: 'getPosition', isEmpty: rows.length === 0 };
}

async function semanticSearch(userId: string, positionId: string | null, searchQuery: string): Promise<QueryResult> {
  if (!searchQuery) return { data: { error: 'No search query' }, source: 'semanticSearch', isEmpty: true };

  const queryVector = await generateEmbedding(searchQuery);
  const filter: Record<string, any> = {};
  if (positionId) filter.positionId = positionId;

  const results = await pgVector.query({
    indexName: INDEX_NAME, queryVector, topK: 10,
    filter: Object.keys(filter).length > 0 ? filter : undefined,
    minScore: 0.45,
  });

  if (!results?.length) return { data: { count: 0, results: [] }, source: 'semanticSearch', isEmpty: true };

  const candidateMap = new Map<string, any>();
  for (const r of results) {
    const meta = r.metadata as any;
    if (!meta?.candidateId) continue;
    if (!candidateMap.has(meta.candidateId) || r.score > candidateMap.get(meta.candidateId).score) {
      candidateMap.set(meta.candidateId, {
        candidateName: meta.candidateName, score: Math.round(r.score * 100) / 100,
        matchedText: meta.text?.substring(0, 200),
      });
    }
  }

  const grouped = Array.from(candidateMap.values()).sort((a, b) => b.score - a.score);
  return { data: { count: grouped.length, results: grouped }, source: 'semanticSearch', isEmpty: grouped.length === 0 };
}

async function hybridSearch(userId: string, positionId: string | null, p: any): Promise<QueryResult> {
  // Run structured + semantic in parallel
  const [structuredResult, semanticResult] = await Promise.all([
    searchCandidates(userId, positionId, p),
    p.semanticQuery ? semanticSearch(userId, positionId, p.semanticQuery) : Promise.resolve({ data: { results: [] }, source: 'semantic', isEmpty: true } as QueryResult),
  ]);

  if (!structuredResult.isEmpty) return structuredResult;
  if (!semanticResult.isEmpty) return semanticResult;
  return { data: { count: 0, candidates: [] }, source: 'hybridSearch', isEmpty: true };
}
