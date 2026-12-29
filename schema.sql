CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC'
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  alias TEXT,
  alias_icon TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  times_per_week INTEGER NOT NULL CHECK (times_per_week BETWEEN 1 AND 7),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS entries (
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('done', 'skip')),
  PRIMARY KEY (task_id, date)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT NOT NULL,
  time INTEGER NOT NULL
);

-- The single owner for now.
INSERT OR IGNORE INTO users (id, name) VALUES (1, 'Me');
