-- ============================================================
-- RecruitAI - Initial Database Schema
-- Run this manually in Supabase SQL Editor
-- ============================================================

-- ============================================================
-- DROP OLD DJANGO TABLES (profiles depends on users, so drop profiles first)
-- ============================================================
DROP TABLE IF EXISTS profiles CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- Also drop Django system tables if they exist
DROP TABLE IF EXISTS django_migrations CASCADE;
DROP TABLE IF EXISTS django_content_type CASCADE;
DROP TABLE IF EXISTS django_admin_log CASCADE;
DROP TABLE IF EXISTS django_session CASCADE;
DROP TABLE IF EXISTS auth_permission CASCADE;
DROP TABLE IF EXISTS auth_group_permissions CASCADE;
DROP TABLE IF EXISTS auth_group CASCADE;
DROP TABLE IF EXISTS users_groups CASCADE;
DROP TABLE IF EXISTS users_user_permissions CASCADE;

-- Enable UUID extension (Supabase has this by default)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- 1. USERS (recruiter accounts)
-- ============================================================
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    first_name      VARCHAR(100) NOT NULL DEFAULT '',
    last_name       VARCHAR(100) NOT NULL DEFAULT '',
    password_hash   VARCHAR(255) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT true,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);

-- ============================================================
-- 2. PROFILES (extends user with role & company info)
-- ============================================================
CREATE TABLE profiles (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL DEFAULT 'recruiter',
    company_name    VARCHAR(255) NOT NULL DEFAULT '',
    phone           VARCHAR(50) NOT NULL DEFAULT '',
    avatar_url      VARCHAR(500),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_profiles_user_id ON profiles(user_id);

-- ============================================================
-- 3. POSITIONS (job openings)
-- ============================================================
CREATE TABLE positions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           VARCHAR(255) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    department      VARCHAR(100),
    location        VARCHAR(255),
    employment_type VARCHAR(50),
    experience_min  INTEGER,
    experience_max  INTEGER,
    status          VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_position_status CHECK (status IN ('active', 'draft', 'closed')),
    CONSTRAINT chk_experience_range CHECK (experience_min IS NULL OR experience_max IS NULL OR experience_min <= experience_max)
);

CREATE INDEX idx_positions_user_id ON positions(user_id);
CREATE INDEX idx_positions_status ON positions(status);

-- ============================================================
-- 4. SKILLS (master lookup table - normalized)
-- ============================================================
CREATE TABLE skills (
    id              SERIAL PRIMARY KEY,
    name            VARCHAR(100) NOT NULL UNIQUE,
    category        VARCHAR(50)
);

CREATE UNIQUE INDEX idx_skills_name_lower ON skills(LOWER(name));

-- ============================================================
-- 5. POSITION_SKILLS (required skills per position)
-- ============================================================
CREATE TABLE position_skills (
    id              SERIAL PRIMARY KEY,
    position_id     UUID NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
    skill_id        INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    is_required     BOOLEAN NOT NULL DEFAULT true,
    min_years       INTEGER,

    UNIQUE(position_id, skill_id)
);

CREATE INDEX idx_position_skills_position_id ON position_skills(position_id);

-- ============================================================
-- 6. CANDIDATES (one row per person)
-- ============================================================
CREATE TABLE candidates (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name       VARCHAR(255) NOT NULL,
    email           VARCHAR(255),
    phone           VARCHAR(50),
    location        VARCHAR(255),
    current_title   VARCHAR(255),
    total_experience DECIMAL(4,1),
    experience_level VARCHAR(20),
    linkedin_url    VARCHAR(500),
    github_url      VARCHAR(500),
    portfolio_url   VARCHAR(500),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_experience_level CHECK (experience_level IS NULL OR experience_level IN ('junior', 'mid', 'senior', 'lead'))
);

CREATE INDEX idx_candidates_email ON candidates(email);
CREATE INDEX idx_candidates_experience_level ON candidates(experience_level);

-- ============================================================
-- 7. CANDIDATE_POSITIONS (junction: candidate x position)
--    This is the CORE table - match score, status, resume
-- ============================================================
CREATE TABLE candidate_positions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    position_id     UUID NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resume_url      VARCHAR(500) NOT NULL,
    raw_text        TEXT NOT NULL DEFAULT '',
    ai_summary      TEXT,
    match_score     DECIMAL(5,2),
    strengths       JSONB,
    gaps            JSONB,
    status          VARCHAR(20) NOT NULL DEFAULT 'new',
    parsed_at       TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(candidate_id, position_id),
    CONSTRAINT chk_cp_status CHECK (status IN ('new', 'reviewed', 'shortlisted', 'rejected')),
    CONSTRAINT chk_match_score CHECK (match_score IS NULL OR (match_score >= 0 AND match_score <= 100))
);

CREATE INDEX idx_cp_candidate_id ON candidate_positions(candidate_id);
CREATE INDEX idx_cp_position_id ON candidate_positions(position_id);
CREATE INDEX idx_cp_user_id ON candidate_positions(user_id);
CREATE INDEX idx_cp_status ON candidate_positions(status);
CREATE INDEX idx_cp_match_score ON candidate_positions(match_score DESC NULLS LAST);

-- ============================================================
-- 8. CANDIDATE_SKILLS (skills per candidate)
-- ============================================================
CREATE TABLE candidate_skills (
    id              SERIAL PRIMARY KEY,
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    skill_id        INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    years           DECIMAL(3,1),

    UNIQUE(candidate_id, skill_id)
);

CREATE INDEX idx_candidate_skills_candidate_id ON candidate_skills(candidate_id);
CREATE INDEX idx_candidate_skills_skill_id ON candidate_skills(skill_id);

-- ============================================================
-- 9. CANDIDATE_EDUCATION
-- ============================================================
CREATE TABLE candidate_education (
    id              SERIAL PRIMARY KEY,
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    degree          VARCHAR(100),
    field           VARCHAR(255),
    institution     VARCHAR(255),
    start_year      INTEGER,
    end_year        INTEGER,
    gpa             DECIMAL(3,2)
);

CREATE INDEX idx_candidate_education_candidate_id ON candidate_education(candidate_id);

-- ============================================================
-- 10. CANDIDATE_EXPERIENCE (work history)
-- ============================================================
CREATE TABLE candidate_experience (
    id              SERIAL PRIMARY KEY,
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    title           VARCHAR(255) NOT NULL,
    company         VARCHAR(255) NOT NULL,
    employment_type VARCHAR(50),
    start_date      DATE,
    end_date        DATE,
    description     TEXT,
    location        VARCHAR(255),
    is_current      BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX idx_candidate_experience_candidate_id ON candidate_experience(candidate_id);

-- ============================================================
-- 11. CANDIDATE_CERTIFICATIONS
-- ============================================================
CREATE TABLE candidate_certifications (
    id              SERIAL PRIMARY KEY,
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    name            VARCHAR(255) NOT NULL,
    issuer          VARCHAR(255),
    year            INTEGER
);

CREATE INDEX idx_candidate_certifications_candidate_id ON candidate_certifications(candidate_id);

-- ============================================================
-- 12. CANDIDATE_PROJECTS
-- ============================================================
CREATE TABLE candidate_projects (
    id              SERIAL PRIMARY KEY,
    candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    name            VARCHAR(255) NOT NULL,
    description     TEXT,
    technologies    TEXT
);

CREATE INDEX idx_candidate_projects_candidate_id ON candidate_projects(candidate_id);

-- ============================================================
-- 13. CANDIDATE_ASSESSMENTS (AI assessments per position)
-- ============================================================
CREATE TABLE candidate_assessments (
    id                      SERIAL PRIMARY KEY,
    candidate_position_id   UUID NOT NULL REFERENCES candidate_positions(id) ON DELETE CASCADE,
    label                   VARCHAR(255) NOT NULL,
    status                  VARCHAR(20) NOT NULL,

    CONSTRAINT chk_assessment_status CHECK (status IN ('positive', 'warning', 'neutral'))
);

CREATE INDEX idx_candidate_assessments_cp_id ON candidate_assessments(candidate_position_id);

-- ============================================================
-- 14. CHAT_THREADS (conversation sessions)
-- ============================================================
CREATE TABLE chat_threads (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position_id     UUID REFERENCES positions(id) ON DELETE SET NULL,
    title           VARCHAR(255),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_chat_threads_user_id ON chat_threads(user_id);
CREATE INDEX idx_chat_threads_position_id ON chat_threads(position_id);

-- ============================================================
-- 15. CHAT_MESSAGES (message history)
-- ============================================================
CREATE TABLE chat_messages (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    thread_id       UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL,
    content         TEXT NOT NULL,
    metadata        JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_message_role CHECK (role IN ('user', 'assistant'))
);

CREATE INDEX idx_chat_messages_thread_id ON chat_messages(thread_id);
CREATE INDEX idx_chat_messages_created_at ON chat_messages(created_at);

-- ============================================================
-- UPDATED_AT TRIGGER (auto-update updated_at on row changes)
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_positions_updated_at BEFORE UPDATE ON positions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_candidates_updated_at BEFORE UPDATE ON candidates FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_candidate_positions_updated_at BEFORE UPDATE ON candidate_positions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_chat_threads_updated_at BEFORE UPDATE ON chat_threads FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
