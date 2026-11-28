ALTER TABLE app_versions ADD COLUMN platform TEXT NOT NULL DEFAULT 'android';
ALTER TABLE app_versions ADD COLUMN version_code INTEGER;
ALTER TABLE app_versions ADD COLUMN min_sdk INTEGER;
ALTER TABLE app_versions ADD COLUMN abis TEXT;
ALTER TABLE app_versions ADD COLUMN detected_abis TEXT;
CREATE UNIQUE INDEX idx_versions_code ON app_versions(app_id, version_code) WHERE version_code IS NOT NULL;
