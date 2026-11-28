CREATE TABLE studio_videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','drive','vimeo','other')),
  ext_id TEXT,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (url)
);
CREATE INDEX idx_studio_status ON studio_videos(status);
