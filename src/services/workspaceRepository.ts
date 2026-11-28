import type { PluginDbScope } from '@sidelineos/plugin-sdk';
import type {
  BuildRunAction,
  BuildRunDTO,
  CorePluginLinkInfo,
  DevWorkspaceDTO,
  WorkspaceBuildStatus,
} from '../types/devGit';

interface WorkspaceRow {
  plugin_id: string;
  repo_url: string;
  branch: string;
  workspace_dir: string;
  last_commit_hash: string | null;
  last_commit_subject: string | null;
  last_built_version: string | null;
  last_status: string;
  last_build_log: string | null;
  last_error: string | null;
  last_duration_ms: number | null;
  last_built_at: string | Date | null;
  created_by: string;
  created_at: string | Date;
  updated_at: string | Date;
}

interface BuildRunRow {
  id: number | string;
  plugin_id: string;
  action: string;
  branch: string;
  commit_hash: string | null;
  built_version: string | null;
  status: string;
  duration_ms: number | string;
  log_output: string;
  error_message: string | null;
  triggered_by: string;
  created_at: string | Date;
}

function toIsoString(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

const DEFAULT_CORE_LINK: CorePluginLinkInfo = {
  installed: false,
  installedVersion: null,
  enabledGlobally: false,
  lastError: null,
};

function mapWorkspaceRow(
  row: WorkspaceRow,
  coreMap?: Map<string, CorePluginLinkInfo>
): DevWorkspaceDTO {
  const validStatus = (
    ['IDLE', 'BUILDING', 'SUCCESS', 'FAILED'].includes(row.last_status)
      ? row.last_status
      : 'IDLE'
  ) as WorkspaceBuildStatus;

  return {
    pluginId: row.plugin_id,
    repoUrl: row.repo_url,
    branch: row.branch,
    workspaceDir: row.workspace_dir,
    lastCommitHash: row.last_commit_hash,
    lastCommitSubject: row.last_commit_subject,
    lastBuiltVersion: row.last_built_version,
    lastStatus: validStatus,
    lastBuildLog: row.last_build_log,
    lastError: row.last_error,
    lastDurationMs:
      row.last_duration_ms !== null && row.last_duration_ms !== undefined
        ? Number(row.last_duration_ms)
        : null,
    lastBuiltAt: toIsoString(row.last_built_at),
    createdBy: row.created_by,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
    corePlugin: coreMap?.get(row.plugin_id) ?? DEFAULT_CORE_LINK,
  };
}

function mapBuildRunRow(row: BuildRunRow): BuildRunDTO {
  return {
    id: Number(row.id),
    pluginId: row.plugin_id,
    action: row.action === 'PULL_REBUILD' ? 'PULL_REBUILD' : 'CLONE_BUILD',
    branch: row.branch,
    commitHash: row.commit_hash,
    builtVersion: row.built_version,
    status: row.status === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
    durationMs: Number(row.duration_ms ?? 0),
    logOutput: row.log_output ?? '',
    errorMessage: row.error_message,
    triggeredBy: row.triggered_by,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
  };
}

export async function listWorkspaces(
  db: PluginDbScope,
  coreMap?: Map<string, CorePluginLinkInfo>
): Promise<DevWorkspaceDTO[]> {
  const res = await db.query<WorkspaceRow>(
    `SELECT plugin_id, repo_url, branch, workspace_dir, last_commit_hash, last_commit_subject,
            last_built_version, last_status, last_build_log, last_error, last_duration_ms,
            last_built_at, created_by, created_at, updated_at
     FROM workspaces
     ORDER BY COALESCE(last_built_at, updated_at) DESC, plugin_id ASC`
  );
  return res.rows.map((row) => mapWorkspaceRow(row, coreMap));
}

export async function findWorkspaceByPluginId(
  db: PluginDbScope,
  pluginId: string,
  coreMap?: Map<string, CorePluginLinkInfo>
): Promise<DevWorkspaceDTO | null> {
  const res = await db.query<WorkspaceRow>(
    `SELECT plugin_id, repo_url, branch, workspace_dir, last_commit_hash, last_commit_subject,
            last_built_version, last_status, last_build_log, last_error, last_duration_ms,
            last_built_at, created_by, created_at, updated_at
     FROM workspaces
     WHERE plugin_id = $1
     LIMIT 1`,
    [pluginId]
  );
  const row = res.rows[0];
  return row ? mapWorkspaceRow(row, coreMap) : null;
}

export interface UpsertWorkspaceInput {
  pluginId: string;
  repoUrl: string;
  branch: string;
  workspaceDir: string;
  lastCommitHash: string | null;
  lastCommitSubject: string | null;
  lastBuiltVersion: string | null;
  lastStatus: WorkspaceBuildStatus;
  lastBuildLog: string | null;
  lastError: string | null;
  lastDurationMs: number | null;
  lastBuiltAt: string | null;
  actor: string;
}

export async function upsertWorkspace(
  db: PluginDbScope,
  input: UpsertWorkspaceInput,
  coreMap?: Map<string, CorePluginLinkInfo>
): Promise<DevWorkspaceDTO> {
  const res = await db.query<WorkspaceRow>(
    `INSERT INTO workspaces (
       plugin_id, repo_url, branch, workspace_dir, last_commit_hash, last_commit_subject,
       last_built_version, last_status, last_build_log, last_error, last_duration_ms,
       last_built_at, created_by, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
     ON CONFLICT (plugin_id) DO UPDATE SET
       repo_url = EXCLUDED.repo_url,
       branch = EXCLUDED.branch,
       workspace_dir = EXCLUDED.workspace_dir,
       last_commit_hash = EXCLUDED.last_commit_hash,
       last_commit_subject = EXCLUDED.last_commit_subject,
       last_built_version = COALESCE(EXCLUDED.last_built_version, workspaces.last_built_version),
       last_status = EXCLUDED.last_status,
       last_build_log = EXCLUDED.last_build_log,
       last_error = EXCLUDED.last_error,
       last_duration_ms = EXCLUDED.last_duration_ms,
       last_built_at = COALESCE(EXCLUDED.last_built_at, workspaces.last_built_at),
       updated_at = NOW()
     RETURNING plugin_id, repo_url, branch, workspace_dir, last_commit_hash, last_commit_subject,
               last_built_version, last_status, last_build_log, last_error, last_duration_ms,
               last_built_at, created_by, created_at, updated_at`,
    [
      input.pluginId,
      input.repoUrl,
      input.branch,
      input.workspaceDir,
      input.lastCommitHash,
      input.lastCommitSubject,
      input.lastBuiltVersion,
      input.lastStatus,
      input.lastBuildLog,
      input.lastError,
      input.lastDurationMs,
      input.lastBuiltAt,
      input.actor,
    ]
  );

  return mapWorkspaceRow(res.rows[0], coreMap);
}

export async function recordBuildRun(
  db: PluginDbScope,
  input: {
    pluginId: string;
    action: BuildRunAction;
    branch: string;
    commitHash: string | null;
    builtVersion: string | null;
    status: 'SUCCESS' | 'FAILED';
    durationMs: number;
    logOutput: string;
    errorMessage: string | null;
    triggeredBy: string;
  }
): Promise<BuildRunDTO> {
  const res = await db.query<BuildRunRow>(
    `INSERT INTO build_runs (
       plugin_id, action, branch, commit_hash, built_version, status,
       duration_ms, log_output, error_message, triggered_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id, plugin_id, action, branch, commit_hash, built_version, status,
               duration_ms, log_output, error_message, triggered_by, created_at`,
    [
      input.pluginId,
      input.action,
      input.branch,
      input.commitHash,
      input.builtVersion,
      input.status,
      Math.max(0, Math.trunc(input.durationMs)),
      input.logOutput,
      input.errorMessage,
      input.triggeredBy,
    ]
  );

  return mapBuildRunRow(res.rows[0]);
}

export async function listBuildRunsForWorkspace(
  db: PluginDbScope,
  pluginId: string,
  limit = 15
): Promise<BuildRunDTO[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const res = await db.query<BuildRunRow>(
    `SELECT id, plugin_id, action, branch, commit_hash, built_version, status,
            duration_ms, log_output, error_message, triggered_by, created_at
     FROM build_runs
     WHERE plugin_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [pluginId, safeLimit]
  );
  return res.rows.map(mapBuildRunRow);
}

export async function deleteWorkspaceRecord(
  db: PluginDbScope,
  pluginId: string
): Promise<boolean> {
  const res = await db.query(
    `DELETE FROM workspaces WHERE plugin_id = $1`,
    [pluginId]
  );
  return res.rowCount > 0;
}
