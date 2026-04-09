export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  password_hash: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface Profile {
  id: string;
  user_id: string;
  role: 'recruiter' | 'admin';
  company_name: string;
  phone: string;
  avatar_url: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface UserWithProfile extends Omit<User, 'password_hash'> {
  profile: Omit<Profile, 'user_id'>;
}

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface Position {
  id: string;
  user_id: string;
  title: string;
  description: string;
  department: string | null;
  location: string | null;
  employment_type: string | null;
  experience_min: number | null;
  experience_max: number | null;
  status: 'active' | 'draft' | 'closed';
  created_at: Date;
  updated_at: Date;
}

export interface Candidate {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  current_title: string | null;
  total_experience: number | null;
  experience_level: 'junior' | 'mid' | 'senior' | 'lead' | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface CandidatePosition {
  id: string;
  candidate_id: string;
  position_id: string;
  user_id: string;
  resume_url: string;
  raw_text: string;
  ai_summary: string | null;
  match_score: number | null;
  strengths: string[] | null;
  gaps: string[] | null;
  status: 'new' | 'reviewed' | 'shortlisted' | 'rejected';
  parsed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}
