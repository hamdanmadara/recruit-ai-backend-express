RecruitAI — Summary

  What It Is

  A recruitment platform where recruiters upload resumes, AI parses them, and a chatbot answers any question about candidates.

  Tech Stack

  Express + TypeScript + Mastra + GPT-4o + PostgreSQL (Supabase) + pgvector

  Two Main Flows

  1. Resume Upload
  PDF/DOCX → extract text → AI extracts data → AI scores match
  → save to 15 DB tables → generate embeddings → match skills vs JD

  2. Chatbot Query (3-layer system)
  Question → Router (classifies) → Layer 1 (pre-built SQL)
  → if empty → Layer 2 (semantic/RAG)
  → if empty → Layer 3 (AI-generated SQL)
  → Formatter (concise answer)

  What's Built

  - Auth (signup, login, JWT)
  - Position creation with JD skill extraction
  - Resume upload + AI parsing + scoring + skill matching
  - Chatbot with 7 pre-built tools + semantic search + SQL fallback
  - Conversation memory (follow-ups work)
  - Partial skill matching ("closest match")
  - Test UI at localhost:3001
  - React frontend (not yet connected)