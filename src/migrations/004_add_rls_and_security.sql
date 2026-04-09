-- ============================================================
-- RecruitAI - Row Level Security + Read-only AI role
-- Run this in Supabase SQL Editor
-- ============================================================

-- 1. Create read-only role for AI queries
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ai_reader') THEN
    CREATE ROLE ai_reader NOLOGIN;
  END IF;
END $$;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO ai_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ai_reader;

-- 2. Enable RLS on data tables
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_education ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_experience ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_certifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidate_skill_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE position_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

-- 3. RLS Policies — filter by current user
-- Positions: user sees only their positions
CREATE POLICY positions_tenant ON positions
  USING (user_id = current_setting('app.current_user_id', true)::UUID);

-- Candidate positions: user sees only their uploads
CREATE POLICY cp_tenant ON candidate_positions
  USING (user_id = current_setting('app.current_user_id', true)::UUID);

-- Candidates: user sees candidates they uploaded (via candidate_positions)
CREATE POLICY candidates_tenant ON candidates
  USING (id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

-- Candidate sub-tables: access through candidate ownership
CREATE POLICY cs_tenant ON candidate_skills
  USING (candidate_id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY ce_tenant ON candidate_education
  USING (candidate_id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY cex_tenant ON candidate_experience
  USING (candidate_id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY cc_tenant ON candidate_certifications
  USING (candidate_id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY cp_tenant_projects ON candidate_projects
  USING (candidate_id IN (
    SELECT candidate_id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY ca_tenant ON candidate_assessments
  USING (candidate_position_id IN (
    SELECT id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY csm_tenant ON candidate_skill_matches
  USING (candidate_position_id IN (
    SELECT id FROM candidate_positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY ps_tenant ON position_skills
  USING (position_id IN (
    SELECT id FROM positions
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

CREATE POLICY ct_tenant ON chat_threads
  USING (user_id = current_setting('app.current_user_id', true)::UUID);

CREATE POLICY cm_tenant ON chat_messages
  USING (thread_id IN (
    SELECT id FROM chat_threads
    WHERE user_id = current_setting('app.current_user_id', true)::UUID
  ));

-- Skills master table is shared — no RLS needed
-- Users and profiles use their own auth — no RLS needed here
