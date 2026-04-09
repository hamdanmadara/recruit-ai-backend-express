-- ============================================================
-- RecruitAI - Add candidate_skill_matches table
-- Run this in Supabase SQL Editor
-- ============================================================

CREATE TABLE candidate_skill_matches (
    id              SERIAL PRIMARY KEY,
    candidate_position_id UUID NOT NULL REFERENCES candidate_positions(id) ON DELETE CASCADE,
    position_skill_id     INTEGER REFERENCES position_skills(id) ON DELETE SET NULL,
    candidate_skill_id    INTEGER REFERENCES candidate_skills(id) ON DELETE SET NULL,
    status          VARCHAR(20) NOT NULL,
    jd_term         VARCHAR(255),
    resume_term     VARCHAR(255),
    match_notes     VARCHAR(500),

    CONSTRAINT chk_match_status CHECK (status IN ('matched', 'missing', 'partial', 'extra'))
);

CREATE INDEX idx_skill_matches_cp_id ON candidate_skill_matches(candidate_position_id);
