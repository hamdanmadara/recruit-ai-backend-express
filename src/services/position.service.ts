import { query, queryOne } from '../config/database';
import { Position } from '../types';
import { extractAndSavePositionSkills } from './position-skills.service';

interface CreatePositionInput {
  userId: string;
  title: string;
  description: string;
  department?: string;
  location?: string;
  employmentType?: string;
  experienceMin?: number;
  experienceMax?: number;
}

export async function createPosition(input: CreatePositionInput): Promise<Position> {
  const position = await queryOne<Position>(
    `INSERT INTO positions (user_id, title, description, department, location, employment_type, experience_min, experience_max)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      input.userId,
      input.title,
      input.description,
      input.department || null,
      input.location || null,
      input.employmentType || null,
      input.experienceMin ?? null,
      input.experienceMax ?? null,
    ]
  );

  if (!position) throw new Error('Failed to create position');

  // Extract skills from JD (non-blocking)
  extractAndSavePositionSkills(position.id, input.description)
    .catch((err) => console.error('JD skill extraction error:', err.message));

  return position;
}

export async function getPositionsByUser(userId: string): Promise<any[]> {
  return query(
    `SELECT p.*,
            COUNT(cp.id) AS resume_count,
            COUNT(cp.id) FILTER (WHERE cp.status = 'shortlisted') AS shortlisted_count
     FROM positions p
     LEFT JOIN candidate_positions cp ON cp.position_id = p.id
     WHERE p.user_id = $1
     GROUP BY p.id
     ORDER BY p.created_at DESC`,
    [userId]
  );
}

export async function getPositionById(positionId: string, userId: string): Promise<Position | null> {
  return queryOne<Position>(
    'SELECT * FROM positions WHERE id = $1 AND user_id = $2',
    [positionId, userId]
  );
}
