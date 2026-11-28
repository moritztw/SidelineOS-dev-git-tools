import { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import type { DevGitDictionary } from '../i18n/woerterbuch';
import type { BuildRunDTO } from '../types/devGit';

interface BuildLogViewerProps {
  logText: string | null;
  errorMessage: string | null;
  workspaceDir?: string;
  durationMs?: number | null;
  runs?: BuildRunDTO[];
  loadingRuns?: boolean;
  dict: DevGitDictionary;
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatRunTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function BuildLogViewer({
  logText,
  errorMessage,
  workspaceDir,
  durationMs,
  runs = [],
  loadingRuns = false,
  dict,
}: BuildLogViewerProps) {
  const [selectedRunId, setSelectedRunId] = useState<number | 'latest'>('latest');
  const [copied, setCopied] = useState(false);

  const selectedRun =
    selectedRunId === 'latest' ? null : runs.find((r) => r.id === selectedRunId) ?? null;

  const activeLog = selectedRun ? selectedRun.logOutput : logText;
  const activeError = selectedRun ? selectedRun.errorMessage : errorMessage;
  const activeDuration = selectedRun ? selectedRun.durationMs : durationMs;

  const handleCopy = async () => {
    if (!activeLog) return;
    try {
      await navigator.clipboard.writeText(activeLog);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API ggf. im eingebetteten Frame blockiert
    }
  };

  return (
    <div className="space-y-3 bg-sl-canvas/80 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sl-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-sl-primary">
            <Terminal className="h-3.5 w-3.5 text-sl-muted" aria-hidden="true" />
            {dict.logTitle}
          </span>
          {workspaceDir && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sl-subtle truncate max-w-[380px]" title={workspaceDir}>
                {workspaceDir}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {dict.logDuration}: {formatDuration(activeDuration)}
          </span>
          {selectedRun && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {dict.logTriggeredBy}: {selectedRun.triggeredBy}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {runs.length > 0 && (
            <div className="flex items-center gap-1.5">
              <label className="sr-only" htmlFor="dev-git-run-select">
                {dict.logRunsHistory}
              </label>
              <select
                id="dev-git-run-select"
                value={selectedRunId === 'latest' ? 'latest' : String(selectedRunId)}
                onChange={(e) =>
                  setSelectedRunId(e.target.value === 'latest' ? 'latest' : Number(e.target.value))
                }
                disabled={loadingRuns}
                className="h-8 rounded-md border border-sl-border bg-sl-surface px-2.5 text-xs font-mono text-sl-primary focus:border-sl-accent focus:outline-none"
              >
                <option value="latest">{dict.logLatestRun}</option>
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    #{run.id} · {run.action === 'CLONE_BUILD' ? dict.actionCloneBuild : dict.actionPullRebuild} ·{' '}
                    {run.status === 'SUCCESS' ? dict.statusSuccess : dict.statusFailed} ·{' '}
                    {formatRunTime(run.createdAt)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopy}
            disabled={!activeLog}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-sl-border bg-sl-surface px-2.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-40"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-sl-success-text" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-sl-muted" aria-hidden="true" />
            )}
            <span>{copied ? dict.logCopied : dict.logCopy}</span>
          </button>
        </div>
      </div>

      {activeError && (
        <div
          role="alert"
          className="rounded-md border border-red-500/35 bg-red-950/30 px-3.5 py-2.5 text-xs text-sl-danger-text"
        >
          {activeError}
        </div>
      )}

      {activeLog ? (
        <pre className="max-h-80 overflow-auto rounded-md border border-sl-border bg-[#080a0d] p-3.5 font-mono text-xs leading-relaxed text-sl-primary whitespace-pre-wrap break-words">
          {activeLog}
        </pre>
      ) : (
        <p className="text-xs text-sl-muted">{dict.logEmpty}</p>
      )}
    </div>
  );
}
