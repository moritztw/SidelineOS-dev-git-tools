-- SidelineOS-dev-git-tools Schema (ausgeführt im isolierten Schema plugin_dev_git_tools)

CREATE TABLE IF NOT EXISTS workspaces (
  plugin_id TEXT PRIMARY KEY,
  repo_url TEXT NOT NULL,
  branch TEXT NOT NULL,
  workspace_dir TEXT NOT NULL,
  last_commit_hash TEXT,
  last_commit_subject TEXT,
  last_built_version TEXT,
  last_status TEXT NOT NULL DEFAULT 'IDLE', -- IDLE | BUILDING | SUCCESS | FAILED
  last_build_log TEXT,
  last_error TEXT,
  last_duration_ms INTEGER,
  last_built_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS build_runs (
  id BIGSERIAL PRIMARY KEY,
  plugin_id TEXT NOT NULL REFERENCES workspaces (plugin_id) ON DELETE CASCADE,
  action TEXT NOT NULL, -- CLONE_BUILD | PULL_REBUILD
  branch TEXT NOT NULL,
  commit_hash TEXT,
  built_version TEXT,
  status TEXT NOT NULL, -- SUCCESS | FAILED
  duration_ms INTEGER NOT NULL DEFAULT 0,
  log_output TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  triggered_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_build_runs_plugin_created
  ON build_runs (plugin_id, created_at DESC);
