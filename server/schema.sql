-- Legacy password-trip sync (still used by the original page until it is retired).
CREATE TABLE IF NOT EXISTS trips (
  trip TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS states (
  trip TEXT NOT NULL,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,
  by_user TEXT,
  iv TEXT NOT NULL,
  ct TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (trip, device)
);
CREATE INDEX IF NOT EXISTS states_trip_updated ON states (trip, updated);

-- Accounts (Google / Apple sign-in).
CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  auth_sub TEXT NOT NULL UNIQUE,          -- "google:<sub>" or "apple:<sub>"
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',  -- 'waiting' (new sign-ups, until approved) | 'active' | 'denied'
  decided INTEGER,                        -- when an admin last approved or declined
  sessions_after INTEGER                  -- "Sign out everywhere": sessions issued before this (ms) no longer work
);
CREATE INDEX IF NOT EXISTS users_email ON users (email);
-- Databases created before the waitlist: ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
--                                        ALTER TABLE users ADD COLUMN decided INTEGER;
-- Databases created before "Sign out everywhere": ALTER TABLE users ADD COLUMN sessions_after INTEGER;

-- Trips: `data` is the trip document (days, places, reservations, budget, ...).
CREATE TABLE IF NOT EXISTS tb_trips (
  trip_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  data TEXT NOT NULL,
  created_by INTEGER,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tb_members (
  trip_id TEXT NOT NULL REFERENCES tb_trips (trip_id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined INTEGER NOT NULL,
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX IF NOT EXISTS tb_members_user ON tb_members (user_id);
CREATE TABLE IF NOT EXISTS tb_invites (
  code TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES tb_trips (trip_id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by INTEGER NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
-- Each device's changes to a trip (added stops, expenses, to-dos...), merged by the app.
CREATE TABLE IF NOT EXISTS tb_states (
  trip_id TEXT NOT NULL REFERENCES tb_trips (trip_id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  user_id INTEGER,
  by_name TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (trip_id, device)
);
CREATE INDEX IF NOT EXISTS tb_states_updated ON tb_states (trip_id, updated);

-- Attachments shared with tripmates (bytes in the SITE KV namespace as file:<trip>:<file>).
CREATE TABLE IF NOT EXISTS tb_files (
  file_id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES tb_trips (trip_id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  res TEXT NOT NULL DEFAULT '',
  by_user INTEGER,
  by_name TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tb_files_trip ON tb_files (trip_id);

-- Rate limits (ratelimit.js): uses of `key` in the window that ends at `reset` (ms).
CREATE TABLE IF NOT EXISTS tb_rate (
  key TEXT PRIMARY KEY,
  reset INTEGER NOT NULL,
  n INTEGER NOT NULL
);
