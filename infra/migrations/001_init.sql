-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Users & identity
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  password_hash TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  is_verified_today BOOLEAN DEFAULT false,
  verification_refreshed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  birthdate DATE NOT NULL,
  gender TEXT,
  location GEOGRAPHY(Point, 4326),
  bio TEXT,
  photos JSONB DEFAULT '[]',
  visibility TEXT DEFAULT 'standard'
);

-- Values & preferences
CREATE TABLE IF NOT EXISTS values_map (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  map JSONB NOT NULL,
  embed VECTOR(768)
);

CREATE TABLE IF NOT EXISTS preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  age_min INT, age_max INT,
  max_distance_km INT,
  dealbreakers JSONB DEFAULT '[]'
);

-- Matching & handshakes
CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  a UUID REFERENCES users(id),
  b UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  status TEXT CHECK (status IN ('suggested','handshake','scheduled','closed')),
  closes_at TIMESTAMPTZ,
  UNIQUE(a,b)
);

CREATE TABLE IF NOT EXISTS bot_negotiations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
  proposal JSONB,
  rationale TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Dates & stakes
CREATE TABLE IF NOT EXISTS dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
  activity TEXT,
  venue TEXT,
  starts_at TIMESTAMPTZ,
  status TEXT CHECK (status IN ('proposed','confirmed','completed','no_show','cancelled'))
);

CREATE TABLE IF NOT EXISTS stakes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date_id UUID REFERENCES dates(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  amount_cents INT NOT NULL,
  stripe_pi TEXT,
  state TEXT CHECK (state IN ('authorized','refunded','donated')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Safety & feedback
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter UUID REFERENCES users(id),
  reported UUID REFERENCES users(id),
  reason TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date_id UUID REFERENCES dates(id) ON DELETE CASCADE,
  from_user UUID REFERENCES users(id),
  scores JSONB,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
