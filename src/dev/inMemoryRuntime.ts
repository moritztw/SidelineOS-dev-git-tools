import type {
  BuildOperationResult,
  BuildRunDTO,
  DevWorkspaceDTO,
  SecurityGateStatus,
} from '../types/devGit';

interface PreviewRuntimeState {
  allowDevPlugins: boolean;
  hasDevGitCapability: boolean;
  hasCorePluginsCapability: boolean;
  simulateNextBuildFailure: boolean;
  workspaces: Map<string, DevWorkspaceDTO>;
  runsByPlugin: Map<string, BuildRunDTO[]>;
  nextRunId: number;
}

function makeFakeHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const part1 = (h >>> 0).toString(16).padStart(8, '0');
  const part2 = (Math.imul(h, 2654435761) >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}94c2e1f0a7b3d8e5c1f402ab`.slice(0, 40);
}

function derivePluginIdFromRepoUrl(repoUrl: string): string {
  const parsed = new URL(repoUrl);
  const segments = parsed.pathname.split('/').filter(Boolean);
  const rawName = (segments[segments.length - 1] || 'dev-plugin')
    .replace(/\.git$/i, '')
    .replace(/^sidelineos-/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (rawName.length >= 3 && rawName.length <= 50) return rawName;
  return `dev-${rawName || 'plugin'}`;
}

function validatePreviewRepoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Die angegebene Repository-URL ist syntaktisch ungültig.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Aus Sicherheitsgründen sind ausschließlich https://-Git-Repository-URLs erlaubt.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Eingebettete Zugangsdaten in der Repository-URL sind nicht erlaubt.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.')
  ) {
    throw new Error('Lokale oder interne Hosts sind für Git-Klone gesperrt.');
  }
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('Die Repository-URL muss Organisation und Repository enthalten.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function validatePreviewBranch(rawBranch: string): string {
  const trimmed = rawBranch.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.includes('..') ||
    !/^[A-Za-z0-9._/-]{1,128}$/.test(trimmed)
  ) {
    throw new Error(`Ungültiger Branch-Name "${trimmed}".`);
  }
  return trimmed;
}

function buildJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createInitialWorkspaces(): {
  workspaces: Map<string, DevWorkspaceDTO>;
  runsByPlugin: Map<string, BuildRunDTO[]>;
} {
  const now = Date.now();
  const wsPlaybookLog = [
    '[12:41:02] [git-clone] $ git clone --depth 1 --branch dev -- https://github.com/moritztw/SidelineOS-playbook .sidelineos-data/plugins/_dev_workspaces/.staging-4a2b',
    '--- stderr ---',
    "Cloning into '.sidelineos-data/plugins/_dev_workspaces/.staging-4a2b'...",
    '[12:41:04] [manifest-validate] Prüfe plugin.json (SDK v3.0)',
    '[12:41:04] [manifest-validate] Manifest gültig: playbook@0.4.2-dev (SDK 3.0, Kategorie: creation)',
    '[12:41:04] [git-metadata] $ git rev-parse HEAD',
    '--- stdout ---',
    'a94d7c12f8e3b019c5d2a7e4f1903b8c6d12ef01',
    '[12:41:04] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false',
    '--- stdout ---',
    'added 148 packages in 3s',
    '[12:41:08] [npm-build] $ npm run build',
    '--- stdout ---',
    'Plugin-Build abgeschlossen: dist/client.js (42180 Bytes), dist/client.css (8912 Bytes), dist/server.mjs (19402 Bytes)',
    '[12:41:10] [pack-archive] Paketiere deterministisches .tar.gz im Arbeitsspeicher',
    '[12:41:10] [pack-archive] Archiv erstellt (24118 Bytes, sha256=e4a91f7b02c1, Dateien: dist/client.css, dist/client.js, dist/server.mjs, plugin.json)',
    '[12:41:10] [core-install] Übergebe playbook@0.4.2-dev atomar an Core (installArchiveBuffer)',
    '[12:41:11] [core-install] Live-Installation abgeschlossen: playbook@0.4.2-dev',
  ].join('\n');

  const wsAttendanceLog = [
    '[11:18:10] [git-pull] $ git pull --ff-only',
    '--- stdout ---',
    'Updating 7bc21f0..3e819a4',
    'Fast-forward',
    ' src/components/AttendanceBoard.tsx | 28 ++++++++++++++-----',
    ' 1 file changed, 21 insertions(+), 7 deletions(-)',
    '[11:18:11] [manifest-validate] Manifest gültig: attendance@1.1.0-dev (SDK 3.0, Kategorie: organisation)',
    '[11:18:11] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false',
    '--- stdout ---',
    'added 132 packages in 2s',
    '[11:18:14] [npm-build] $ npm run build',
    '--- stdout ---',
    'Plugin-Build abgeschlossen: dist/client.js (31404 Bytes), dist/client.css (6420 Bytes), dist/server.mjs (14880 Bytes)',
    '[11:18:15] [pack-archive] Archiv erstellt (18290 Bytes, sha256=9f03c4d182b7, Dateien: dist/client.css, dist/client.js, dist/server.mjs, migrations/001_attendance.sql, plugin.json)',
    '[11:18:16] [core-install] Hot-Reload abgeschlossen: attendance@1.1.0-dev',
  ].join('\n');

  const playbookWs: DevWorkspaceDTO = {
    pluginId: 'playbook',
    repoUrl: 'https://github.com/moritztw/SidelineOS-playbook',
    branch: 'dev',
    workspaceDir: '.sidelineos-data/plugins/_dev_workspaces/playbook',
    lastCommitHash: 'a94d7c12f8e3b019c5d2a7e4f1903b8c6d12ef01',
    lastCommitSubject: 'feat(canvas): Formation-Snap und SDK-v3.0-Routen aktualisiert',
    lastBuiltVersion: '0.4.2-dev',
    lastStatus: 'SUCCESS',
    lastBuildLog: wsPlaybookLog,
    lastError: null,
    lastDurationMs: 8420,
    lastBuiltAt: new Date(now - 24 * 60_000).toISOString(),
    createdBy: 'sysadmin',
    createdAt: new Date(now - 3 * 3600_000).toISOString(),
    updatedAt: new Date(now - 24 * 60_000).toISOString(),
    corePlugin: {
      installed: true,
      installedVersion: '0.4.2-dev',
      enabledGlobally: true,
      lastError: null,
    },
  };

  const attendanceWs: DevWorkspaceDTO = {
    pluginId: 'attendance',
    repoUrl: 'https://github.com/moritztw/SidelineOS-attendance',
    branch: 'feat/training-checkin',
    workspaceDir: '.sidelineos-data/plugins/_dev_workspaces/attendance',
    lastCommitHash: '3e819a471b0f982c31d4e701a9c2b8f5e0147d9a',
    lastCommitSubject: 'fix(checkin): Tabellen-Sortierung für Trainingsgruppen korrigiert',
    lastBuiltVersion: '1.1.0-dev',
    lastStatus: 'SUCCESS',
    lastBuildLog: wsAttendanceLog,
    lastError: null,
    lastDurationMs: 6150,
    lastBuiltAt: new Date(now - 95 * 60_000).toISOString(),
    createdBy: 'sysadmin',
    createdAt: new Date(now - 8 * 3600_000).toISOString(),
    updatedAt: new Date(now - 95 * 60_000).toISOString(),
    corePlugin: {
      installed: true,
      installedVersion: '1.1.0-dev',
      enabledGlobally: true,
      lastError: null,
    },
  };

  const workspaces = new Map<string, DevWorkspaceDTO>([
    [playbookWs.pluginId, playbookWs],
    [attendanceWs.pluginId, attendanceWs],
  ]);

  const runsByPlugin = new Map<string, BuildRunDTO[]>([
    [
      'playbook',
      [
        {
          id: 2,
          pluginId: 'playbook',
          action: 'CLONE_BUILD',
          branch: 'dev',
          commitHash: playbookWs.lastCommitHash,
          builtVersion: '0.4.2-dev',
          status: 'SUCCESS',
          durationMs: 8420,
          logOutput: wsPlaybookLog,
          errorMessage: null,
          triggeredBy: 'sysadmin',
          createdAt: playbookWs.lastBuiltAt!,
        },
      ],
    ],
    [
      'attendance',
      [
        {
          id: 1,
          pluginId: 'attendance',
          action: 'PULL_REBUILD',
          branch: 'feat/training-checkin',
          commitHash: attendanceWs.lastCommitHash,
          builtVersion: '1.1.0-dev',
          status: 'SUCCESS',
          durationMs: 6150,
          logOutput: wsAttendanceLog,
          errorMessage: null,
          triggeredBy: 'sysadmin',
          createdAt: attendanceWs.lastBuiltAt!,
        },
      ],
    ],
  ]);

  return { workspaces, runsByPlugin };
}

export function createStandaloneDevGitPreviewRuntime() {
  const seeded = createInitialWorkspaces();
  const state: PreviewRuntimeState = {
    allowDevPlugins: true,
    hasDevGitCapability: true,
    hasCorePluginsCapability: true,
    simulateNextBuildFailure: false,
    workspaces: seeded.workspaces,
    runsByPlugin: seeded.runsByPlugin,
    nextRunId: 3,
  };

  const getGate = (): SecurityGateStatus => ({
    allowDevPlugins: state.allowDevPlugins,
    hasDevGitCapability: state.hasDevGitCapability,
    hasCorePluginsCapability: state.hasCorePluginsCapability,
    isSysadmin: true,
    ready:
      state.allowDevPlugins && state.hasDevGitCapability && state.hasCorePluginsCapability,
    workspacesRoot: '.sidelineos-data/plugins/_dev_workspaces',
    allowedHosts: [],
  });

  const assertGate = (): Response | null => {
    if (!state.allowDevPlugins) {
      return buildJsonResponse(403, {
        fehler:
          'Dev-Plugins sind deaktiviert. Setze ALLOW_DEV_PLUGINS=true auf dem Server (nur lokale Entwicklung / Staging).',
        code: 'DEV_PLUGINS_DISABLED',
        step: 'security-gate',
      });
    }
    if (!state.hasDevGitCapability) {
      return buildJsonResponse(403, {
        fehler:
          'Die privilegierte Capability "dev:git-install" ist im Core-Notfall-Admin nicht freigegeben.',
        code: 'DEV_GIT_CAPABILITY_MISSING',
        step: 'security-gate',
      });
    }
    if (!state.hasCorePluginsCapability) {
      return buildJsonResponse(403, {
        fehler:
          'Die privilegierte Capability "core:plugins-manage" ist im Core-Notfall-Admin nicht freigegeben.',
        code: 'CORE_PLUGINS_CAPABILITY_MISSING',
        step: 'security-gate',
      });
    }
    return null;
  };

  const apiFetch = async (subPfad: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method || 'GET').toUpperCase();
    const [rawPath] = subPfad.split('?');
    const path = rawPath.replace(/\/+$/, '') || '/';
    const body =
      typeof init?.body === 'string' && init.body.trim()
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    await new Promise((resolve) => setTimeout(resolve, method === 'POST' ? 420 : 120));

    if (method === 'GET' && path === '/status') {
      return buildJsonResponse(200, { gate: getGate() });
    }

    if (method === 'GET' && (path === '/' || path === '/workspaces')) {
      const list = Array.from(state.workspaces.values()).sort((a, b) =>
        (b.lastBuiltAt ?? b.updatedAt).localeCompare(a.lastBuiltAt ?? a.updatedAt)
      );
      return buildJsonResponse(200, { gate: getGate(), workspaces: list });
    }

    if (method === 'POST' && path === '/workspaces/clone') {
      const blocked = assertGate();
      if (blocked) return blocked;

      let repoUrl: string;
      let branch: string;
      try {
        repoUrl = validatePreviewRepoUrl(String(body.repoUrl ?? ''));
        branch = validatePreviewBranch(String(body.branch ?? 'main'));
      } catch (err) {
        return buildJsonResponse(400, {
          fehler: err instanceof Error ? err.message : 'Ungültige Eingabe.',
          code: 'VALIDATION_ERROR',
          step: 'validate-input',
        });
      }

      const pluginId = derivePluginIdFromRepoUrl(repoUrl);
      const workspaceDir = `.sidelineos-data/plugins/_dev_workspaces/${pluginId}`;
      const commitHash = makeFakeHash(`${repoUrl}:${branch}:${Date.now()}`);
      const ts = new Date().toISOString().slice(11, 19);

      if (state.simulateNextBuildFailure) {
        const failLog = [
          `[${ts}] [git-clone] $ git clone --depth 1 --branch ${branch} -- ${repoUrl} ${workspaceDir}`,
          `[${ts}] [manifest-validate] Manifest gültig: ${pluginId}@1.0.0-dev (SDK 3.0, Kategorie: dev)`,
          `[${ts}] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false`,
          '--- stdout ---',
          'added 114 packages in 2s',
          `[${ts}] [npm-build] $ npm run build`,
          '--- stderr ---',
          'src/server.ts(42,14): error TS2339: Property "unknownScope" does not exist on type "PluginBackendKontext".',
          `[${ts}] [npm-build] FEHLER: npm run build fehlgeschlagen (Exit Code 2). Core-Stand bleibt unverändert.`,
        ].join('\n');

        return buildJsonResponse(422, {
          fehler:
            'npm run build fehlgeschlagen (Exit Code 2) — kein defekter Zwischenstand im Core geladen.',
          code: 'PIPELINE_COMMAND_FAILED',
          step: 'npm-build',
          buildLog: failLog,
        });
      }

      const version = '1.0.0-dev';
      const durationMs = 4680;
      const nowIso = new Date().toISOString();
      const buildLog = [
        `[${ts}] [git-clone] $ git clone --depth 1 --branch ${branch} -- ${repoUrl} ${workspaceDir}`,
        `[${ts}] [manifest-validate] Prüfe plugin.json (SDK v3.0)`,
        `[${ts}] [manifest-validate] Manifest gültig: ${pluginId}@${version} (SDK 3.0, Kategorie: dev)`,
        `[${ts}] [git-metadata] $ git rev-parse HEAD -> ${commitHash.slice(0, 7)}`,
        `[${ts}] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false`,
        '--- stdout ---',
        'added 124 packages in 2s',
        `[${ts}] [npm-build] $ npm run build`,
        '--- stdout ---',
        'Plugin-Build abgeschlossen: dist/client.js (28940 Bytes), dist/client.css (5410 Bytes), dist/server.mjs (14220 Bytes)',
        `[${ts}] [pack-archive] Paketiere deterministisches .tar.gz im Arbeitsspeicher`,
        `[${ts}] [pack-archive] Archiv erstellt (16840 Bytes, sha256=${commitHash.slice(0, 12)}, Dateien: dist/client.css, dist/client.js, dist/server.mjs, plugin.json)`,
        `[${ts}] [core-install] Übergebe ${pluginId}@${version} atomar an Core (installArchiveBuffer)`,
        `[${ts}] [core-install] Live-Installation abgeschlossen: ${pluginId}@${version}`,
      ].join('\n');

      const workspace: DevWorkspaceDTO = {
        pluginId,
        repoUrl,
        branch,
        workspaceDir,
        lastCommitHash: commitHash,
        lastCommitSubject: `chore(dev): Branch "${branch}" erfolgreich gebaut`,
        lastBuiltVersion: version,
        lastStatus: 'SUCCESS',
        lastBuildLog: buildLog,
        lastError: null,
        lastDurationMs: durationMs,
        lastBuiltAt: nowIso,
        createdBy: 'sysadmin',
        createdAt: nowIso,
        updatedAt: nowIso,
        corePlugin: {
          installed: true,
          installedVersion: version,
          enabledGlobally: body.autoEnable === true,
          lastError: null,
        },
      };

      const run: BuildRunDTO = {
        id: state.nextRunId++,
        pluginId,
        action: 'CLONE_BUILD',
        branch,
        commitHash,
        builtVersion: version,
        status: 'SUCCESS',
        durationMs,
        logOutput: buildLog,
        errorMessage: null,
        triggeredBy: 'sysadmin',
        createdAt: nowIso,
      };

      state.workspaces.set(pluginId, workspace);
      state.runsByPlugin.set(pluginId, [run, ...(state.runsByPlugin.get(pluginId) ?? [])]);

      const result: BuildOperationResult = {
        workspace,
        run,
        archiveBytes: 16840,
        archiveSha256: commitHash,
        installedVersion: version,
        step: 'core-install',
      };
      return buildJsonResponse(201, result);
    }

    const rebuildMatch = path.match(/^\/workspaces\/([^/]+)\/rebuild$/);
    if (method === 'POST' && rebuildMatch) {
      const blocked = assertGate();
      if (blocked) return blocked;

      const pluginId = decodeURIComponent(rebuildMatch[1]);
      const existing = state.workspaces.get(pluginId);
      if (!existing) {
        return buildJsonResponse(404, {
          fehler: `Kein Dev-Workspace für Plugin "${pluginId}" gefunden.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }

      const branch =
        typeof body.branch === 'string' && body.branch.trim()
          ? validatePreviewBranch(body.branch)
          : existing.branch;
      const nowIso = new Date().toISOString();
      const ts = nowIso.slice(11, 19);
      const nextHash = makeFakeHash(`${pluginId}:${branch}:${Date.now()}`);

      if (state.simulateNextBuildFailure) {
        const failMsg =
          'Backend-Live-Reload fehlgeschlagen: Export "backendPlugin" wirft Initialisierungsfehler — vorheriger Core-Stand bleibt geschützt.';
        const failLog = [
          `[${ts}] [git-pull] $ git pull --ff-only`,
          '--- stdout ---',
          `Updating ${(existing.lastCommitHash ?? '0000000').slice(0, 7)}..${nextHash.slice(0, 7)}`,
          `[${ts}] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false`,
          `[${ts}] [npm-build] $ npm run build`,
          `[${ts}] [pack-archive] Archiv erstellt (19102 Bytes, sha256=${nextHash.slice(0, 12)})`,
          `[${ts}] [core-install] FEHLER: ${failMsg}`,
        ].join('\n');

        const failedWs: DevWorkspaceDTO = {
          ...existing,
          branch,
          lastCommitHash: nextHash,
          lastStatus: 'FAILED',
          lastBuildLog: failLog,
          lastError: failMsg,
          lastDurationMs: 3910,
          lastBuiltAt: nowIso,
          updatedAt: nowIso,
        };
        const failedRun: BuildRunDTO = {
          id: state.nextRunId++,
          pluginId,
          action: 'PULL_REBUILD',
          branch,
          commitHash: nextHash,
          builtVersion: null,
          status: 'FAILED',
          durationMs: 3910,
          logOutput: failLog,
          errorMessage: failMsg,
          triggeredBy: 'sysadmin',
          createdAt: nowIso,
        };
        state.workspaces.set(pluginId, failedWs);
        state.runsByPlugin.set(pluginId, [failedRun, ...(state.runsByPlugin.get(pluginId) ?? [])]);

        return buildJsonResponse(422, {
          fehler: failMsg,
          code: 'REBUILD_FAILED',
          step: 'core-install',
          buildLog: failLog,
          workspace: failedWs,
        });
      }

      const nextVersion = existing.lastBuiltVersion || '1.0.0-dev';
      const durationMs = 3480;
      const buildLog = [
        `[${ts}] [git-pull] $ git pull --ff-only`,
        '--- stdout ---',
        `Updating ${(existing.lastCommitHash ?? '0000000').slice(0, 7)}..${nextHash.slice(0, 7)}`,
        'Fast-forward',
        `[${ts}] [manifest-validate] Manifest gültig: ${pluginId}@${nextVersion} (SDK 3.0)`,
        `[${ts}] [npm-install] $ npm ci --include=dev --legacy-peer-deps --ignore-scripts=false`,
        `[${ts}] [npm-build] $ npm run build`,
        `[${ts}] [pack-archive] Archiv erstellt (21420 Bytes, sha256=${nextHash.slice(0, 12)}, Dateien: dist/client.css, dist/client.js, dist/server.mjs, plugin.json)`,
        `[${ts}] [core-install] Übergebe ${pluginId}@${nextVersion} atomar an Core (installArchiveBuffer)`,
        `[${ts}] [core-install] Hot-Reload abgeschlossen: ${pluginId}@${nextVersion}`,
      ].join('\n');

      const updated: DevWorkspaceDTO = {
        ...existing,
        branch,
        lastCommitHash: nextHash,
        lastCommitSubject: `refactor(${pluginId}): Fast-Forward Pull & Rebuild erfolgreich`,
        lastBuiltVersion: nextVersion,
        lastStatus: 'SUCCESS',
        lastBuildLog: buildLog,
        lastError: null,
        lastDurationMs: durationMs,
        lastBuiltAt: nowIso,
        updatedAt: nowIso,
      };
      const run: BuildRunDTO = {
        id: state.nextRunId++,
        pluginId,
        action: 'PULL_REBUILD',
        branch,
        commitHash: nextHash,
        builtVersion: nextVersion,
        status: 'SUCCESS',
        durationMs,
        logOutput: buildLog,
        errorMessage: null,
        triggeredBy: 'sysadmin',
        createdAt: nowIso,
      };
      state.workspaces.set(pluginId, updated);
      state.runsByPlugin.set(pluginId, [run, ...(state.runsByPlugin.get(pluginId) ?? [])]);

      return buildJsonResponse(200, {
        workspace: updated,
        run,
        archiveBytes: 21420,
        archiveSha256: nextHash,
        installedVersion: nextVersion,
        step: 'core-install',
      } satisfies BuildOperationResult);
    }

    const runsMatch = path.match(/^\/workspaces\/([^/]+)\/runs$/);
    if (method === 'GET' && runsMatch) {
      const pluginId = decodeURIComponent(runsMatch[1]);
      return buildJsonResponse(200, {
        pluginId,
        runs: state.runsByPlugin.get(pluginId) ?? [],
      });
    }

    const deleteMatch = path.match(/^\/workspaces\/([^/]+)$/);
    if (method === 'DELETE' && deleteMatch) {
      const blocked = assertGate();
      if (blocked) return blocked;
      const pluginId = decodeURIComponent(deleteMatch[1]);
      const removed = state.workspaces.delete(pluginId);
      state.runsByPlugin.delete(pluginId);
      if (!removed) {
        return buildJsonResponse(404, {
          fehler: `Kein Dev-Workspace für Plugin "${pluginId}" gefunden.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      return buildJsonResponse(200, { removed: true, directoryRemoved: true });
    }

    return buildJsonResponse(404, {
      fehler: `Unbekannter Endpunkt: ${method} ${path}`,
      code: 'NOT_FOUND',
    });
  };

  return {
    apiFetch,
    setAllowDevPlugins(enabled: boolean) {
      state.allowDevPlugins = enabled;
    },
    setDevGitCapability(approved: boolean) {
      state.hasDevGitCapability = approved;
    },
    setCorePluginsCapability(approved: boolean) {
      state.hasCorePluginsCapability = approved;
    },
    setSimulateBuildFailure(enabled: boolean) {
      state.simulateNextBuildFailure = enabled;
    },
  };
}
