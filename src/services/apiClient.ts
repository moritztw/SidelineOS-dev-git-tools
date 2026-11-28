import type {
  BuildOperationErrorBody,
  BuildOperationResult,
  BuildPipelineStep,
  BuildRunDTO,
  CloneBuildRequest,
  DevWorkspaceDTO,
  RebuildWorkspaceRequest,
  WorkspacesOverviewResponse,
} from '../types/devGit';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

export class DevGitApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly step?: BuildPipelineStep;
  readonly buildLog?: string;
  readonly workspace?: DevWorkspaceDTO | null;

  constructor(status: number, body: Partial<BuildOperationErrorBody>, fallback: string) {
    super(body.fehler || fallback);
    this.name = 'DevGitApiError';
    this.status = status;
    this.code = body.code || 'API_ERROR';
    this.step = body.step;
    this.buildLog = body.buildLog;
    this.workspace = body.workspace;
  }
}

async function parseJsonSafe<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

async function requestJson<T>(
  apiFetch: ApiFetchFn,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await apiFetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let errorBody: Partial<BuildOperationErrorBody> = {};
    try {
      errorBody = await parseJsonSafe<Partial<BuildOperationErrorBody>>(res);
    } catch {
      errorBody = {};
    }
    throw new DevGitApiError(
      res.status,
      errorBody,
      `Anfrage fehlgeschlagen (HTTP ${res.status}).`
    );
  }

  return parseJsonSafe<T>(res);
}

export function fetchWorkspacesOverview(apiFetch: ApiFetchFn): Promise<WorkspacesOverviewResponse> {
  return requestJson<WorkspacesOverviewResponse>(apiFetch, '/workspaces', { method: 'GET' });
}

export function cloneAndBuildWorkspace(
  apiFetch: ApiFetchFn,
  payload: CloneBuildRequest
): Promise<BuildOperationResult> {
  return requestJson<BuildOperationResult>(apiFetch, '/workspaces/clone', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function rebuildExistingWorkspace(
  apiFetch: ApiFetchFn,
  pluginId: string,
  payload: RebuildWorkspaceRequest = {}
): Promise<BuildOperationResult> {
  return requestJson<BuildOperationResult>(
    apiFetch,
    `/workspaces/${encodeURIComponent(pluginId)}/rebuild`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function fetchWorkspaceBuildRuns(
  apiFetch: ApiFetchFn,
  pluginId: string
): Promise<{ pluginId: string; runs: BuildRunDTO[] }> {
  return requestJson<{ pluginId: string; runs: BuildRunDTO[] }>(
    apiFetch,
    `/workspaces/${encodeURIComponent(pluginId)}/runs?limit=15`,
    { method: 'GET' }
  );
}

export function deleteLinkedWorkspace(
  apiFetch: ApiFetchFn,
  pluginId: string,
  deleteDirectory = true
): Promise<{ removed: boolean; directoryRemoved: boolean }> {
  const query = deleteDirectory ? '' : '?deleteDirectory=false';
  return requestJson<{ removed: boolean; directoryRemoved: boolean }>(
    apiFetch,
    `/workspaces/${encodeURIComponent(pluginId)}${query}`,
    { method: 'DELETE' }
  );
}
