-- Part 2: accounts, developer workflow, media, verification, reviews moderation, collections, profiles, notification prefs.

/* ---- users ---- */
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'hinglish';
ALTER TABLE users ADD COLUMN password_changed_at TEXT;

CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('verify','change')),
  new_email TEXT,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_email_tokens_user ON email_tokens(user_id);

/* ---- app metadata ---- */
ALTER TABLE apps ADD COLUMN short_desc TEXT;
ALTER TABLE apps ADD COLUMN features TEXT;            -- JSON array of strings
ALTER TABLE apps ADD COLUMN takedown_reason TEXT;
ALTER TABLE apps ADD COLUMN ever_published INTEGER NOT NULL DEFAULT 0;
UPDATE apps SET ever_published = 1 WHERE status = 'approved';

CREATE TABLE app_tags (
  app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (app_id, tag)
);
CREATE INDEX idx_app_tags_tag ON app_tags(tag);

CREATE TABLE app_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('icon','screenshot')),
  file_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size INTEGER NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_app_media_app ON app_media(app_id, kind, position);

/* ---- categories (managed by admins; the 8 original ones are built-in and use the locale labels) ---- */
CREATE TABLE categories (
  slug TEXT PRIMARY KEY,
  label_en TEXT, label_hi TEXT, label_hinglish TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0
);
INSERT INTO categories(slug,position,builtin) VALUES
  ('games',1,1),('productivity',2,1),('education',3,1),('entertainment',4,1),('social',5,1),('tools',6,1),('finance',7,1),('health',8,1);

/* ---- release workflow: draft -> submitted -> under_review -> changes_requested | approved | rejected -> published ----
   `status` keeps its Part 1 meaning and is the ONLY thing public queries read: status='approved' <=> stage='published'. */
ALTER TABLE app_versions ADD COLUMN stage TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE app_versions ADD COLUMN auto_publish INTEGER NOT NULL DEFAULT 1;
ALTER TABLE app_versions ADD COLUMN assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE app_versions ADD COLUMN submitted_at TEXT;
ALTER TABLE app_versions ADD COLUMN published_at TEXT;
UPDATE app_versions SET stage = CASE status WHEN 'approved' THEN 'published' WHEN 'rejected' THEN 'rejected' ELSE 'submitted' END,
  submitted_at = created_at, published_at = CASE status WHEN 'approved' THEN created_at END;
CREATE INDEX idx_versions_stage ON app_versions(stage);

CREATE TABLE version_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  note TEXT,
  internal INTEGER NOT NULL DEFAULT 0,               -- 1 = moderator-only note, never shown to the developer
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_version_events ON version_events(version_id);

/* ---- developer verification requests ---- */
CREATE TABLE developer_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('individual','organization')),
  legal_name TEXT NOT NULL,
  website TEXT,
  evidence TEXT NOT NULL,
  proof_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decision_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT
);
CREATE INDEX idx_devver_status ON developer_verifications(status);

/* ---- reviews: edit / remove / report ---- */
ALTER TABLE reviews ADD COLUMN updated_at TEXT;
ALTER TABLE reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'visible';   -- visible | removed
ALTER TABLE reviews ADD COLUMN removed_reason TEXT;
CREATE TABLE review_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (review_id, reporter_id)
);

/* ---- public profiles (everything private until the user opts in) ---- */
CREATE TABLE profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  handle TEXT UNIQUE,
  display_name TEXT,
  bio TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  show_bio INTEGER NOT NULL DEFAULT 0,
  show_reviews INTEGER NOT NULL DEFAULT 0,
  show_collections INTEGER NOT NULL DEFAULT 0,
  show_apps INTEGER NOT NULL DEFAULT 0,
  show_joined INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

/* ---- named collections ---- */
CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_collections_user ON collections(user_id);
CREATE TABLE collection_items (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (collection_id, app_id)
);

/* ---- notification preferences (security alerts are not optional and have no row) ---- */
CREATE TABLE notification_prefs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  in_app INTEGER NOT NULL DEFAULT 1,
  email INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, category)
);
