export type WorkspaceBuildStatus = 'IDLE' | 'BUILDING' | 'SUCCESS' | 'FAILED';

export type BuildRunAction = 'CLONE_BUILD' | 'PULL_REBUILD';

export type BuildPipelineStep =
  | 'security-gate'
  | 'validate-input'
  | 'git-clone'
  | 'git-pull'
  | 'git-metadata'
  | 'manifest-validate'
  | 'npm-install'
  | 'npm-build'
  | 'pack-archive'
  | 'core-install';

export interface SecurityGateStatus {
  allowDevPlugins: boolean;
  hasDevGitCapability: boolean;
  hasCorePluginsCapability: boolean;
  isSysadmin: boolean;
  ready: boolean;
  workspacesRoot: string;
  allowedHosts: string[];
}

export interface CorePluginLinkInfo {
  installed: boolean;
  installedVersion: string | null;
  enabledGlobally: boolean;
  lastError: string | null;
}

export interface DevWorkspaceDTO {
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
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  corePlugin: CorePluginLinkInfo;
}

export interface BuildRunDTO {
  id: number;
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
  createdAt: string;
}

export interface WorkspacesOverviewResponse {
  gate: SecurityGateStatus;
  workspaces: DevWorkspaceDTO[];
}

export interface CloneBuildRequest {
  repoUrl: string;
  branch: string;
  autoEnable?: boolean;
}

export interface RebuildWorkspaceRequest {
  branch?: string;
  autoEnable?: boolean;
}

export interface BuildOperationResult {
  workspace: DevWorkspaceDTO;
  run: BuildRunDTO;
  archiveBytes: number;
  archiveSha256: string;
  installedVersion: string;
  step: BuildPipelineStep;
}

export interface BuildOperationErrorBody {
  fehler: string;
  code: string;
  step?: BuildPipelineStep;
  buildLog?: string;
  workspace?: DevWorkspaceDTO | null;
}
