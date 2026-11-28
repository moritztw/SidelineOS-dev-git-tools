import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DevGitDictionary } from '../i18n/woerterbuch';
import type { BuildRunDTO, DevWorkspaceDTO } from '../types/devGit';
import { BuildLogViewer } from './BuildLogViewer';

interface WorkspaceRowProps {
  workspace: DevWorkspaceDTO;
  isRebuilding: boolean;
  isRemoving: boolean;
  isExpanded: boolean;
  gateReady: boolean;
  runs: BuildRunDTO[];
  loadingRuns: boolean;
  dict: DevGitDictionary;
  onToggleExpand: () => void;
  onRebuild: () => void;
  onRemove: () => void;
}

function isSafeHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function formatRepoLabel(repoUrl: string): string {
  try {
    const u = new URL(repoUrl);
    return `${u.hostname}${u.pathname.replace(/\.git$/, '')}`;
  } catch {
    return repoUrl;
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function WorkspaceRow({
  workspace,
  isRebuilding,
  isRemoving,
  isExpanded,
  gateReady,
  runs,
  loadingRuns,
  dict,
  onToggleExpand,
  onRebuild,
  onRemove,
}: WorkspaceRowProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const shortHash = workspace.lastCommitHash ? workspace.lastCommitHash.slice(0, 7) : '—';
  const durationLabel = formatDuration(workspace.lastDurationMs);
  const safeUrl = isSafeHttpsUrl(workspace.repoUrl);

  const coreStatusText = workspace.corePlugin.installed
    ? workspace.corePlugin.enabledGlobally
      ? dict.coreActive
      : dict.coreInstalledDisabled
    : dict.coreNotInstalled;

  return (
    <>
      <tr className="border-t border-sl-border transition-colors hover:bg-sl-elevated/40">
        {/* Plugin & Repository */}
        <td className="py-3.5 pl-5 pr-4 align-top">
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-mono text-sm font-medium text-sl-heading">
                {workspace.pluginId}
              </span>
              {workspace.lastBuiltVersion && (
                <span className="font-mono text-xs text-sl-muted tabular-nums">
                  v{workspace.lastBuiltVersion}
                </span>
              )}
              <span aria-hidden="true" className="text-sl-subtle">
                ·
              </span>
              <span
                className={`text-xs ${
                  workspace.corePlugin.installed && workspace.corePlugin.enabledGlobally
                    ? 'text-sl-success-text'
                    : 'text-sl-muted'
                }`}
              >
                {coreStatusText}
              </span>
            </div>

            <div className="text-xs text-sl-muted">
              {safeUrl ? (
                <a
                  href={workspace.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-sl-muted hover:text-sl-primary transition-colors"
                >
                  <span className="truncate max-w-[300px]">{formatRepoLabel(workspace.repoUrl)}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <span className="font-mono">{workspace.repoUrl}</span>
              )}
            </div>
          </div>
        </td>

        {/* Branch */}
        <td className="py-3.5 px-4 align-top whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-sl-primary">
            <GitBranch className="h-3.5 w-3.5 text-sl-muted shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[160px]" title={workspace.branch}>
              {workspace.branch}
            </span>
          </span>
        </td>

        {/* Commit */}
        <td className="py-3.5 px-4 align-top">
          <div className="space-y-0.5">
            <div
              className="font-mono text-xs text-sl-primary tabular-nums"
              title={workspace.lastCommitHash ?? undefined}
            >
              {shortHash}
            </div>
            {workspace.lastCommitSubject && (
              <p
                className="max-w-[220px] truncate text-xs text-sl-muted"
                title={workspace.lastCommitSubject}
              >
                {workspace.lastCommitSubject}
              </p>
            )}
          </div>
        </td>

        {/* Last Build Status & Timestamp */}
        <td className="py-3.5 px-4 align-top whitespace-nowrap">
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium">
              {isRebuilding || workspace.lastStatus === 'BUILDING' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sl-accent" aria-hidden="true" />
                  <span className="text-sl-warning-text">{dict.statusBuilding}</span>
                </>
              ) : workspace.lastStatus === 'SUCCESS' ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-sl-success-text" aria-hidden="true" />
                  <span className="text-sl-success-text">{dict.statusSuccess}</span>
                </>
              ) : workspace.lastStatus === 'FAILED' ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 text-sl-danger-text" aria-hidden="true" />
                  <span className="text-sl-danger-text">{dict.statusFailed}</span>
                </>
              ) : (
                <span className="text-sl-muted">{dict.statusIdle}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 font-mono text-xs text-sl-subtle tabular-nums">
              <span>{formatTimestamp(workspace.lastBuiltAt)}</span>
              {durationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{durationLabel}</span>
                </>
              )}
            </div>
          </div>
        </td>

        {/* Actions */}
        <td className="py-3.5 pl-4 pr-5 align-top text-right whitespace-nowrap">
          <div className="inline-flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onRebuild}
              disabled={!gateReady || isRebuilding || isRemoving}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-sl-accent px-3 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap shrink-0 transition-colors hover:bg-sl-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isRebuilding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isRebuilding ? dict.pullRebuilding : dict.pullRebuild}</span>
            </button>

            <button
              type="button"
              onClick={onToggleExpand}
              aria-expanded={isExpanded}
              className="inline-flex h-9 items-center gap-1 rounded-md border border-sl-border bg-sl-canvas px-2.5 text-xs font-medium text-sl-primary whitespace-nowrap shrink-0 transition-colors hover:border-sl-border-strong hover:text-sl-heading"
            >
              <span>{isExpanded ? dict.hideBuildLog : dict.showBuildLog}</span>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-sl-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-sl-muted" aria-hidden="true" />
              )}
            </button>

            {confirmingDelete ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onRemove();
                  }}
                  disabled={!gateReady || isRemoving}
                  className="h-9 rounded-md bg-sl-danger px-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {dict.confirmRemove}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="h-9 rounded-md border border-sl-border px-2.5 text-xs text-sl-muted whitespace-nowrap shrink-0 hover:text-sl-primary"
                >
                  {dict.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                disabled={!gateReady || isRebuilding || isRemoving}
                aria-label={`${dict.removeWorkspace}: ${workspace.pluginId}`}
                title={dict.removeWorkspace}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-sl-border text-sl-muted shrink-0 transition-colors hover:border-red-500/40 hover:text-sl-danger-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isRemoving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="border-t border-sl-border/70">
          <td colSpan={5} className="p-0">
            <BuildLogViewer
              logText={workspace.lastBuildLog}
              errorMessage={workspace.lastError}
              workspaceDir={workspace.workspaceDir}
              durationMs={workspace.lastDurationMs}
              runs={runs}
              loadingRuns={loadingRuns}
              dict={dict}
            />
          </td>
        </tr>
      )}
    </>
  );
}
