import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { PluginSettingsPanelProps } from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { getDevGitDictionary } from '../i18n/woerterbuch';
import {
  cloneAndBuildWorkspace,
  deleteLinkedWorkspace,
  DevGitApiError,
  fetchWorkspaceBuildRuns,
  fetchWorkspacesOverview,
  rebuildExistingWorkspace,
} from '../services/apiClient';
import type { BuildRunDTO, DevWorkspaceDTO, SecurityGateStatus } from '../types/devGit';
import { BuildLogViewer } from './BuildLogViewer';
import { WorkspaceRow } from './WorkspaceRow';

interface FeedbackState {
  kind: 'success' | 'error';
  message: string;
  buildLog?: string;
}

export function DevGitToolsPanel({
  locale,
  apiFetch,
  onContextRefresh,
}: PluginSettingsPanelProps) {
  const dict = useMemo(() => getDevGitDictionary(locale), [locale]);

  const [gate, setGate] = useState<SecurityGateStatus | null>(null);
  const [workspaces, setWorkspaces] = useState<DevWorkspaceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('dev');
  const [autoEnable, setAutoEnable] = useState(true);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [rebuildingIds, setRebuildingIds] = useState<Record<string, boolean>>({});
  const [removingIds, setRemovingIds] = useState<Record<string, boolean>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [runsByPlugin, setRunsByPlugin] = useState<Record<string, BuildRunDTO[]>>({});
  const [loadingRunsByPlugin, setLoadingRunsByPlugin] = useState<Record<string, boolean>>({});

  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const overview = await fetchWorkspacesOverview(apiFetch);
      setGate(overview.gate);
      setWorkspaces(overview.workspaces);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : dict.loadErrorTitle);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, dict.loadErrorTitle]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadRunsFor = useCallback(
    async (pluginId: string) => {
      setLoadingRunsByPlugin((prev) => ({ ...prev, [pluginId]: true }));
      try {
        const res = await fetchWorkspaceBuildRuns(apiFetch, pluginId);
        setRunsByPlugin((prev) => ({ ...prev, [pluginId]: res.runs }));
      } catch {
        // Fallback: Last build log aus Workspace bleibt sichtbar
      } finally {
        setLoadingRunsByPlugin((prev) => ({ ...prev, [pluginId]: false }));
      }
    },
    [apiFetch]
  );

  const handleToggleExpand = (pluginId: string) => {
    const nextExpanded = !expandedIds[pluginId];
    setExpandedIds((prev) => ({ ...prev, [pluginId]: nextExpanded }));
    if (nextExpanded && !runsByPlugin[pluginId]) {
      void loadRunsFor(pluginId);
    }
  };

  const handleCloneSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    setFeedback(null);

    const trimmedUrl = repoUrl.trim();
    const trimmedBranch = branch.trim();

    if (!trimmedUrl.startsWith('https://')) {
      setFormValidationError(dict.clientHttpsError);
      return;
    }
    if (!trimmedBranch || trimmedBranch.startsWith('-') || /\s/.test(trimmedBranch)) {
      setFormValidationError(dict.clientBranchError);
      return;
    }

    setCloning(true);
    try {
      const result = await cloneAndBuildWorkspace(apiFetch, {
        repoUrl: trimmedUrl,
        branch: trimmedBranch,
        autoEnable,
      });

      setWorkspaces((prev) => {
        const filtered = prev.filter((w) => w.pluginId !== result.workspace.pluginId);
        return [result.workspace, ...filtered];
      });
      setExpandedIds((prev) => ({ ...prev, [result.workspace.pluginId]: true }));
      setRunsByPlugin((prev) => ({
        ...prev,
        [result.workspace.pluginId]: [result.run, ...(prev[result.workspace.pluginId] ?? [])],
      }));
      setRepoUrl('');

      const durationSec = (result.run.durationMs / 1000).toFixed(1);
      setFeedback({
        kind: 'success',
        message: dict.buildSuccessNotice(
          result.workspace.pluginId,
          result.installedVersion,
          durationSec
        ),
      });

      await onContextRefresh();
    } catch (err) {
      if (err instanceof DevGitApiError) {
        if (err.workspace) {
          const failedWs = err.workspace;
          setWorkspaces((prev) => {
            const filtered = prev.filter((w) => w.pluginId !== failedWs.pluginId);
            return [failedWs, ...filtered];
          });
          setExpandedIds((prev) => ({ ...prev, [failedWs.pluginId]: true }));
        }
        setFeedback({
          kind: 'error',
          message: dict.buildFailedNotice(err.step, err.message),
          buildLog: err.workspace ? undefined : err.buildLog,
        });
      } else {
        setFeedback({
          kind: 'error',
          message: err instanceof Error ? err.message : dict.loadErrorTitle,
        });
      }
    } finally {
      setCloning(false);
    }
  };

  const handleRebuild = async (workspace: DevWorkspaceDTO) => {
    setFeedback(null);
    setRebuildingIds((prev) => ({ ...prev, [workspace.pluginId]: true }));
    try {
      const result = await rebuildExistingWorkspace(apiFetch, workspace.pluginId, {
        branch: workspace.branch,
      });
      setWorkspaces((prev) =>
        prev.map((w) => (w.pluginId === workspace.pluginId ? result.workspace : w))
      );
      setExpandedIds((prev) => ({ ...prev, [workspace.pluginId]: true }));
      setRunsByPlugin((prev) => ({
        ...prev,
        [workspace.pluginId]: [result.run, ...(prev[workspace.pluginId] ?? [])],
      }));
      const durationSec = (result.run.durationMs / 1000).toFixed(1);
      setFeedback({
        kind: 'success',
        message: dict.buildSuccessNotice(
          result.workspace.pluginId,
          result.installedVersion,
          durationSec
        ),
      });
      await onContextRefresh();
    } catch (err) {
      if (err instanceof DevGitApiError) {
        if (err.workspace) {
          const failedWs = err.workspace;
          setWorkspaces((prev) =>
            prev.map((w) => (w.pluginId === workspace.pluginId ? failedWs : w))
          );
        }
        setExpandedIds((prev) => ({ ...prev, [workspace.pluginId]: true }));
        void loadRunsFor(workspace.pluginId);
        setFeedback({
          kind: 'error',
          message: dict.buildFailedNotice(err.step, err.message),
        });
      } else {
        setFeedback({
          kind: 'error',
          message: err instanceof Error ? err.message : dict.loadErrorTitle,
        });
      }
    } finally {
      setRebuildingIds((prev) => ({ ...prev, [workspace.pluginId]: false }));
    }
  };

  const handleRemove = async (pluginId: string) => {
    setFeedback(null);
    setRemovingIds((prev) => ({ ...prev, [pluginId]: true }));
    try {
      await deleteLinkedWorkspace(apiFetch, pluginId, true);
      setWorkspaces((prev) => prev.filter((w) => w.pluginId !== pluginId));
      setFeedback({
        kind: 'success',
        message: dict.workspaceRemovedNotice(pluginId),
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : dict.loadErrorTitle,
      });
    } finally {
      setRemovingIds((prev) => ({ ...prev, [pluginId]: false }));
    }
  };

  const filteredWorkspaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) =>
        ws.pluginId.toLowerCase().includes(q) ||
        ws.branch.toLowerCase().includes(q) ||
        ws.repoUrl.toLowerCase().includes(q) ||
        (ws.lastCommitHash ?? '').toLowerCase().includes(q)
    );
  }, [workspaces, searchQuery]);

  const gateReady = Boolean(gate?.ready);

  return (
    <div className="sideline-dev-git-tools-root mx-auto max-w-6xl space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-sl-heading">
            {dict.pageTitle}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-sl-muted">{dict.pageSubtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-sl-border bg-sl-surface px-3.5 text-xs font-medium text-sl-primary whitespace-nowrap shrink-0 transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{dict.refresh}</span>
        </button>
      </div>

      {/* Warnhinweis „Nur für lokale Entwicklung / Staging“ + Doppelte Sicherheitsabsicherung */}
      <section
        aria-label={dict.devOnlyTitle}
        className="rounded-lg border border-amber-500/35 bg-amber-950/20 px-5 py-4 space-y-4"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sl-accent" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-sl-warning-text">
              {dict.devOnlyTitle}
            </h2>
            <p className="text-sm leading-relaxed text-sl-primary/90">{dict.devOnlyBody}</p>
          </div>
        </div>

        {gate && (
          <div className="grid grid-cols-1 gap-3 border-t border-amber-500/20 pt-3.5 sm:grid-cols-3">
            <GateStatusItem
              label={dict.gateAllowDevLabel}
              active={gate.allowDevPlugins}
              readyText={dict.gateReady}
              lockedText={dict.gateLocked}
            />
            <GateStatusItem
              label={dict.gateDevCapabilityLabel}
              active={gate.hasDevGitCapability}
              readyText={dict.gateReady}
              lockedText={dict.gateLocked}
            />
            <GateStatusItem
              label={dict.gateCorePluginsLabel}
              active={gate.hasCorePluginsCapability}
              readyText={dict.gateReady}
              lockedText={dict.gateLocked}
            />
          </div>
        )}
      </section>

      {/* Gesperrt-Hinweis falls eine der beiden Sicherheitsbedingungen fehlt */}
      {gate && !gate.ready && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-500/35 bg-red-950/25 px-5 py-4"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-sl-danger-text" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="font-display text-sm font-semibold text-sl-danger-text">
              {dict.gateLockedBannerTitle}
            </h3>
            <p className="text-sm leading-relaxed text-sl-primary/90">
              {dict.gateLockedBannerBody}
            </p>
          </div>
        </div>
      )}

      {/* Fehler beim Laden */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-red-500/35 bg-red-950/25 px-5 py-4"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-sl-danger-text">{dict.loadErrorTitle}</p>
            <p className="text-xs text-sl-primary/85">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="h-9 rounded-md border border-red-400/40 px-3.5 text-xs font-medium text-sl-danger-text whitespace-nowrap shrink-0 hover:bg-red-950/50"
          >
            {dict.retry}
          </button>
        </div>
      )}

      {/* Ergebnis-Feedback (Erfolg oder Fehler inkl. Build-Log bei frühem Clone-Abbruch) */}
      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-5 py-4 space-y-3 ${
            feedback.kind === 'success'
              ? 'border-emerald-500/35 bg-emerald-950/20'
              : 'border-red-500/35 bg-red-950/25'
          }`}
        >
          <div className="flex items-start gap-2.5 text-sm">
            {feedback.kind === 'success' ? (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-sl-success-text"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-sl-danger-text"
                aria-hidden="true"
              />
            )}
            <p
              className={
                feedback.kind === 'success' ? 'text-sl-success-text' : 'text-sl-danger-text'
              }
            >
              {feedback.message}
            </p>
          </div>

          {feedback.buildLog && (
            <BuildLogViewer
              logText={feedback.buildLog}
              errorMessage={null}
              dict={dict}
            />
          )}
        </div>
      )}

      {/* Formular: Git-Repository-URL + Branch -> „Klonen, bauen & laden“ */}
      <section className="rounded-lg border border-sl-border bg-sl-surface p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-sl-heading">
            {dict.formSectionTitle}
          </h2>
          <p className="text-xs text-sl-muted">{dict.formSectionSubtitle}</p>
        </div>

        <form onSubmit={handleCloneSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-7 space-y-1.5">
              <label
                htmlFor="dev-git-repo-url"
                className="block text-xs font-medium text-sl-primary"
              >
                {dict.repoUrlLabel}
              </label>
              <input
                id="dev-git-repo-url"
                type="url"
                required
                value={repoUrl}
                onChange={(e) => {
                  setRepoUrl(e.target.value);
                  if (formValidationError) setFormValidationError(null);
                }}
                placeholder={dict.repoUrlPlaceholder}
                disabled={!gateReady || cloning}
                className="h-10 w-full rounded-md border border-sl-border bg-sl-canvas px-3.5 font-mono text-sm text-sl-primary placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
              <p className="text-xs text-sl-subtle">{dict.repoUrlHint}</p>
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label
                htmlFor="dev-git-branch"
                className="block text-xs font-medium text-sl-primary"
              >
                {dict.branchLabel}
              </label>
              <div className="relative">
                <GitBranch
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sl-subtle"
                  aria-hidden="true"
                />
                <input
                  id="dev-git-branch"
                  type="text"
                  required
                  value={branch}
                  onChange={(e) => {
                    setBranch(e.target.value);
                    if (formValidationError) setFormValidationError(null);
                  }}
                  placeholder={dict.branchPlaceholder}
                  disabled={!gateReady || cloning}
                  className="h-10 w-full rounded-md border border-sl-border bg-sl-canvas pl-9 pr-3 font-mono text-sm text-sl-primary placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
            </div>

            <div className="md:col-span-3 flex items-end pb-[22px]">
              <button
                type="submit"
                disabled={!gateReady || cloning}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-sl-accent px-4 text-sm font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {cloning ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : !gateReady ? (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <GitBranch className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{cloning ? dict.cloneRunning : dict.cloneSubmit}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-sl-muted">
              <input
                type="checkbox"
                checked={autoEnable}
                onChange={(e) => setAutoEnable(e.target.checked)}
                disabled={!gateReady || cloning}
                className="accent-sl-accent"
              />
              <span>{dict.autoEnableLabel}</span>
            </label>

            {formValidationError && (
              <p role="alert" className="text-xs font-medium text-sl-danger-text">
                {formValidationError}
              </p>
            )}
          </div>
        </form>
      </section>

      {/* Tabelle aller verknüpften Dev-Workspaces */}
      <section className="rounded-lg border border-sl-border bg-sl-surface">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-5 py-4">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-base font-semibold text-sl-heading">
              {dict.workspacesTitle}
            </h2>
            <span className="font-mono text-xs text-sl-muted tabular-nums">
              {dict.workspacesCount(filteredWorkspaces.length)}
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sl-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={dict.workspacesSearchPlaceholder}
              className="h-9 w-full rounded-md border border-sl-border bg-sl-canvas pl-8 pr-3 text-xs text-sl-primary placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-sl-border px-5 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-4">
                <div className="space-y-2">
                  <div className="h-4 w-44 rounded bg-sl-elevated animate-pulse" />
                  <div className="h-3 w-64 rounded bg-sl-elevated/70 animate-pulse" />
                </div>
                <div className="h-9 w-36 rounded bg-sl-elevated animate-pulse" />
              </div>
            ))}
          </div>
        ) : workspaces.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <h3 className="font-display text-sm font-semibold text-sl-heading">
              {dict.emptyTitle}
            </h3>
            <p className="mx-auto max-w-md text-xs leading-relaxed text-sl-muted">
              {dict.emptyBody}
            </p>
          </div>
        ) : filteredWorkspaces.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-sl-heading">
              {dict.emptyFilterTitle}
            </h3>
            <p className="text-xs text-sl-muted">{dict.emptyFilterBody}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="text-xs font-medium text-sl-muted">
                  <th className="py-3 pl-5 pr-4 font-medium">{dict.colPlugin}</th>
                  <th className="py-3 px-4 font-medium">{dict.colBranch}</th>
                  <th className="py-3 px-4 font-medium">{dict.colCommit}</th>
                  <th className="py-3 px-4 font-medium">{dict.colStatus}</th>
                  <th className="py-3 pl-4 pr-5 text-right font-medium">{dict.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {filteredWorkspaces.map((ws) => (
                  <WorkspaceRow
                    key={ws.pluginId}
                    workspace={ws}
                    isRebuilding={Boolean(rebuildingIds[ws.pluginId])}
                    isRemoving={Boolean(removingIds[ws.pluginId])}
                    isExpanded={Boolean(expandedIds[ws.pluginId])}
                    gateReady={gateReady}
                    runs={runsByPlugin[ws.pluginId] ?? []}
                    loadingRuns={Boolean(loadingRunsByPlugin[ws.pluginId])}
                    dict={dict}
                    onToggleExpand={() => handleToggleExpand(ws.pluginId)}
                    onRebuild={() => void handleRebuild(ws)}
                    onRemove={() => void handleRemove(ws.pluginId)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function GateStatusItem({
  label,
  active,
  readyText,
  lockedText,
}: {
  label: string;
  active: boolean;
  readyText: string;
  lockedText: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="font-mono text-sl-primary/90 truncate" title={label}>
        {label}
      </span>
      <span
        className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 ${
          active ? 'text-sl-success-text' : 'text-sl-danger-text'
        }`}
      >
        {active ? (
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{active ? readyText : lockedText}</span>
      </span>
    </div>
  );
}
