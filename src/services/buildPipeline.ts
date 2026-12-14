import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PluginBackendKontext, PluginManifest } from '@sidelineos/plugin-sdk';
import type {
  BuildOperationResult,
  BuildPipelineStep,
  CorePluginLinkInfo,
  DevWorkspaceDTO,
  SecurityGateStatus,
} from '../types/devGit';
import {
  buildIsolatedChildEnv,
  DevGitError,
  isAllowDevPluginsEnabled,
  parseAllowedGitHosts,
  resolveConfinedWorkspaceDir,
  resolveIsolatedRuntimeDirs,
  resolveWorkspacesRoot,
  validateGitBranch,
  validateGitRepoUrl,
  validatePluginId,
} from './gitSecurity';
import { packBuiltWorkspaceInMemory, validateBuiltPluginManifest } from './tarPacker';
import {
  deleteWorkspaceRecord,
  findWorkspaceByPluginId,
  listWorkspaces,
  recordBuildRun,
  upsertWorkspace,
} from './workspaceRepository';

export interface ExecCommandOptions {
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
}

export interface ExecCommandResult {
  stdout: string;
  stderr: string;
}

export type ExecFileRunner = (
  command: string,
  args: string[],
  options: ExecCommandOptions
) => Promise<ExecCommandResult>;

export interface PipelineDependencies {
  execRunner?: ExecFileRunner;
  env?: Record<string, string | undefined>;
}

const MAX_LOG_CHARS = 160_000;
const GIT_TIMEOUT_MS = 120_000;
const NPM_TIMEOUT_MS = 300_000;
const MAX_EXEC_BUFFER_BYTES = 10 * 1024 * 1024;

/** Laufende Builds pro Plugin-ID sperren, um parallele Race-Conditions zu verhindern. */
const activeBuildLocks = new Set<string>();

/**
 * Standard-Prozessausführung über `execFile` ohne Shell (`shell: false`).
 */
export function defaultExecFileRunner(
  command: string,
  args: string[],
  options: ExecCommandOptions
): Promise<ExecCommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeoutMs,
        maxBuffer: MAX_EXEC_BUFFER_BYTES,
        shell: false,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errOut = typeof stderr === 'string' ? stderr : String(stderr ?? '');
        if (error) {
          const wrapped = new Error(
            `${command} ${args.join(' ')} fehlgeschlagen: ${error.message}`
          ) as Error & { stdout?: string; stderr?: string; code?: string | number };
          wrapped.stdout = out;
          wrapped.stderr = errOut;
          wrapped.code = (error as NodeJS.ErrnoException).code;
          reject(wrapped);
          return;
        }
        resolve({ stdout: out, stderr: errOut });
      }
    );
  });
}

class BuildLogBuffer {
  private lines: string[] = [];

  heading(step: BuildPipelineStep, message: string): void {
    const ts = new Date().toISOString().slice(11, 19);
    this.lines.push(`[${ts}] [${step}] ${message}`);
  }

  output(label: string, text: string): void {
    const cleaned = text.replace(/\r\n/g, '\n').trim();
    if (!cleaned) return;
    this.lines.push(`--- ${label} ---`);
    this.lines.push(cleaned);
  }

  toString(): string {
    const joined = this.lines.join('\n');
    if (joined.length <= MAX_LOG_CHARS) return joined;
    return `${joined.slice(0, 8_000)}\n... [Log gekürzt: ${joined.length - MAX_LOG_CHARS} Zeichen ausgelassen] ...\n${joined.slice(-(MAX_LOG_CHARS - 8_200))}`;
  }
}

export function evaluateSecurityGate(
  ctx: PluginBackendKontext,
  env: Record<string, string | undefined> = process.env
): SecurityGateStatus {
  const allowDevPlugins = isAllowDevPluginsEnabled(env);
  const hasDevGitCapability = ctx.hasApprovedCapability('dev:git-install');
  const hasCorePluginsCapability =
    ctx.hasApprovedCapability('core:plugins-manage') && Boolean(ctx.coreAdmin?.plugins);
  const isSysadmin = Boolean(ctx.user?.istSysadmin);

  return {
    allowDevPlugins,
    hasDevGitCapability,
    hasCorePluginsCapability,
    isSysadmin,
    ready: allowDevPlugins && hasDevGitCapability && hasCorePluginsCapability && isSysadmin,
    workspacesRoot: resolveWorkspacesRoot(env),
    allowedHosts: parseAllowedGitHosts(env),
  };
}

export function assertDoubleSecurityGate(
  ctx: PluginBackendKontext,
  env: Record<string, string | undefined> = process.env
): SecurityGateStatus {
  const gate = evaluateSecurityGate(ctx, env);
  if (!gate.isSysadmin) {
    throw new DevGitError('Nur Sysadmins dürfen Dev Git-Build-Tools verwenden.', {
      status: 403,
      code: 'SYSADMIN_REQUIRED',
      step: 'security-gate',
    });
  }
  if (!gate.allowDevPlugins) {
    throw new DevGitError(
      'Dev-Plugins sind deaktiviert. Setze ALLOW_DEV_PLUGINS=true auf dem Server (nur lokale Entwicklung / Staging).',
      { status: 403, code: 'DEV_PLUGINS_DISABLED', step: 'security-gate' }
    );
  }
  if (!gate.hasDevGitCapability) {
    throw new DevGitError(
      'Die privilegierte Capability "dev:git-install" ist im Core-Notfall-Admin nicht freigegeben.',
      { status: 403, code: 'DEV_GIT_CAPABILITY_MISSING', step: 'security-gate' }
    );
  }
  if (!gate.hasCorePluginsCapability) {
    throw new DevGitError(
      'Die privilegierte Capability "core:plugins-manage" ist im Core-Notfall-Admin nicht freigegeben.',
      { status: 403, code: 'CORE_PLUGINS_CAPABILITY_MISSING', step: 'security-gate' }
    );
  }
  return gate;
}

export async function buildCorePluginsMap(
  ctx: PluginBackendKontext
): Promise<Map<string, CorePluginLinkInfo>> {
  const map = new Map<string, CorePluginLinkInfo>();
  if (!ctx.coreAdmin?.plugins) return map;
  try {
    const installed = await ctx.coreAdmin.plugins.listInstalled();
    for (const entry of installed) {
      map.set(entry.pluginId, {
        installed: true,
        installedVersion: entry.version,
        enabledGlobally: entry.enabledGlobally,
        lastError: entry.lastError ?? null,
      });
    }
  } catch {
    // Falls Core-Abfrage fehlschlägt, leere Map liefern
  }
  return map;
}

async function runStepCommand(
  runner: ExecFileRunner,
  log: BuildLogBuffer,
  step: BuildPipelineStep,
  command: string,
  args: string[],
  cwd: string,
  childEnv: Record<string, string>,
  timeoutMs: number
): Promise<ExecCommandResult> {
  log.heading(step, `$ ${command} ${args.join(' ')}`);
  try {
    const res = await runner(command, args, { cwd, env: childEnv, timeoutMs });
    log.output('stdout', res.stdout);
    log.output('stderr', res.stderr);
    return res;
  } catch (err) {
    const e = err as Error & { stdout?: string; stderr?: string };
    if (e.stdout) log.output('stdout', e.stdout);
    if (e.stderr) log.output('stderr', e.stderr);
    log.heading(step, `FEHLER: ${e.message}`);
    throw new DevGitError(e.message, {
      status: 422,
      code: 'PIPELINE_COMMAND_FAILED',
      step,
      buildLog: log.toString(),
    });
  }
}

async function readManifestFromDir(
  dir: string,
  log: BuildLogBuffer
): Promise<PluginManifest> {
  log.heading('manifest-validate', 'Prüfe plugin.json (SDK v3.0)');
  const manifestPath = path.join(dir, 'plugin.json');
  let rawText: string;
  try {
    rawText = await fs.readFile(manifestPath, 'utf8');
  } catch {
    throw new DevGitError(
      'Das geklonte Repository enthält keine plugin.json im Wurzelverzeichnis.',
      { status: 422, code: 'MANIFEST_MISSING', step: 'manifest-validate', buildLog: log.toString() }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new DevGitError('plugin.json ist kein gültiges JSON.', {
      status: 422,
      code: 'INVALID_MANIFEST_JSON',
      step: 'manifest-validate',
      buildLog: log.toString(),
    });
  }

  try {
    const manifest = validateBuiltPluginManifest(parsed);
    log.heading(
      'manifest-validate',
      `Manifest gültig: ${manifest.id}@${manifest.version} (SDK ${manifest.sdkVersion}, Kategorie: ${manifest.catalogCategory})`
    );
    return manifest;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = err instanceof DevGitError ? err.code : 'INVALID_MANIFEST';
    log.heading('manifest-validate', `FEHLER: ${msg}`);
    throw new DevGitError(msg, {
      status: 422,
      code,
      step: 'manifest-validate',
      buildLog: log.toString(),
    });
  }
}

async function readGitMetadata(
  runner: ExecFileRunner,
  log: BuildLogBuffer,
  dir: string,
  childEnv: Record<string, string>
): Promise<{ commitHash: string; commitSubject: string }> {
  const hashRes = await runStepCommand(
    runner,
    log,
    'git-metadata',
    'git',
    ['rev-parse', 'HEAD'],
    dir,
    childEnv,
    30_000
  );
  const subjectRes = await runStepCommand(
    runner,
    log,
    'git-metadata',
    'git',
    ['log', '-1', '--pretty=%s'],
    dir,
    childEnv,
    30_000
  );
  return {
    commitHash: hashRes.stdout.trim(),
    commitSubject: subjectRes.stdout.trim().slice(0, 240),
  };
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    return (await fs.stat(targetPath)).isFile();
  } catch {
    return false;
  }
}

async function ensureIsolatedRuntimeDirs(workspacesRoot: string): Promise<void> {
  const dirs = resolveIsolatedRuntimeDirs(workspacesRoot);
  await Promise.all([
    fs.mkdir(dirs.homeDir, { recursive: true }),
    fs.mkdir(dirs.npmCacheDir, { recursive: true }),
    fs.mkdir(dirs.npmLogsDir, { recursive: true }),
    fs.mkdir(dirs.xdgCacheDir, { recursive: true }),
    fs.mkdir(dirs.xdgConfigDir, { recursive: true }),
    fs.mkdir(dirs.tmpDir, { recursive: true }),
  ]);
}

async function runNpmInstallAndBuild(
  runner: ExecFileRunner,
  log: BuildLogBuffer,
  workspaceDir: string,
  childEnv: Record<string, string>
): Promise<void> {
  const hasLockfile = await fileExists(path.join(workspaceDir, 'package-lock.json'));
  const installArgs = hasLockfile
    ? ['ci', '--include=dev', '--legacy-peer-deps', '--ignore-scripts=false']
    : [
        'install',
        '--include=dev',
        '--legacy-peer-deps',
        '--no-audit',
        '--no-fund',
        '--ignore-scripts=false',
      ];

  await runStepCommand(
    runner,
    log,
    'npm-install',
    'npm',
    installArgs,
    workspaceDir,
    childEnv,
    NPM_TIMEOUT_MS
  );

  await runStepCommand(
    runner,
    log,
    'npm-build',
    'npm',
    ['run', 'build'],
    workspaceDir,
    childEnv,
    NPM_TIMEOUT_MS
  );
}

/**
 * Klont ein Git-Repository (strict https://), baut es isoliert, paketiert ein deterministisches
 * `.tar.gz` im Speicher und übergibt es atomar an `ctx.coreAdmin.plugins.installArchiveBuffer`.
 */
export async function cloneBuildAndInstallPlugin(
  ctx: PluginBackendKontext,
  input: { repoUrl: string; branch: string; autoEnable?: boolean },
  deps: PipelineDependencies = {}
): Promise<BuildOperationResult> {
  const env = deps.env ?? process.env;
  const runner = deps.execRunner ?? defaultExecFileRunner;
  const gate = assertDoubleSecurityGate(ctx, env);

  const repoUrl = validateGitRepoUrl(input.repoUrl, gate.allowedHosts);
  const branch = validateGitBranch(input.branch || 'main');
  const childEnv = buildIsolatedChildEnv(env, gate.workspacesRoot);
  const startedAt = Date.now();
  const log = new BuildLogBuffer();

  await fs.mkdir(gate.workspacesRoot, { recursive: true });
  await ensureIsolatedRuntimeDirs(gate.workspacesRoot);
  const stagingName = `.staging-${crypto.randomUUID()}`;
  const stagingDir = resolveConfinedWorkspaceDir(gate.workspacesRoot, stagingName);
  let lockedPluginId: string | null = null;
  let workspaceDir: string | null = null;
  let commitHash: string | null = null;
  let commitSubject: string | null = null;
  let currentStep: BuildPipelineStep = 'git-clone';

  try {
    await runStepCommand(
      runner,
      log,
      'git-clone',
      'git',
      ['clone', '--depth', '1', '--branch', branch, '--', repoUrl, stagingDir],
      gate.workspacesRoot,
      childEnv,
      GIT_TIMEOUT_MS
    );

    currentStep = 'manifest-validate';
    const initialManifest = await readManifestFromDir(stagingDir, log);
    const pluginId = validatePluginId(initialManifest.id);

    if (activeBuildLocks.has(pluginId)) {
      throw new DevGitError(
        `Für Plugin "${pluginId}" läuft bereits ein Build. Bitte warte bis dieser abgeschlossen ist.`,
        { status: 409, code: 'BUILD_IN_PROGRESS', step: 'validate-input', buildLog: log.toString() }
      );
    }
    activeBuildLocks.add(pluginId);
    lockedPluginId = pluginId;

    const targetDir = resolveConfinedWorkspaceDir(gate.workspacesRoot, pluginId);
    await fs.rm(targetDir, { recursive: true, force: true });
    await fs.rename(stagingDir, targetDir);
    workspaceDir = targetDir;

    currentStep = 'git-metadata';
    const meta = await readGitMetadata(runner, log, workspaceDir, childEnv);
    commitHash = meta.commitHash;
    commitSubject = meta.commitSubject;

    currentStep = 'npm-install';
    await runNpmInstallAndBuild(runner, log, workspaceDir, childEnv);

    currentStep = 'pack-archive';
    log.heading('pack-archive', 'Paketiere deterministisches .tar.gz im Arbeitsspeicher');
    const packed = await packBuiltWorkspaceInMemory(workspaceDir);
    log.heading(
      'pack-archive',
      `Archiv erstellt (${packed.buffer.byteLength} Bytes, sha256=${packed.sha256.slice(0, 12)}, Dateien: ${packed.entries.join(', ')})`
    );

    currentStep = 'core-install';
    log.heading(
      'core-install',
      `Übergebe ${packed.manifest.id}@${packed.manifest.version} atomar an Core (installArchiveBuffer)`
    );
    const installed = await ctx.coreAdmin!.plugins!.installArchiveBuffer(
      new Uint8Array(packed.buffer),
      'dev-git-tools'
    );

    if (input.autoEnable) {
      await ctx.coreAdmin!.plugins!.setEnabledGlobally(installed.pluginId, true);
      log.heading('core-install', `Plugin "${installed.pluginId}" global aktiviert.`);
    }

    log.heading(
      'core-install',
      `Live-Installation abgeschlossen: ${installed.pluginId}@${installed.version}`
    );

    const durationMs = Date.now() - startedAt;
    const nowIso = new Date().toISOString();
    const fullLog = log.toString();
    const coreMap = await buildCorePluginsMap(ctx);

    const workspace = await upsertWorkspace(
      ctx.db,
      {
        pluginId: installed.pluginId,
        repoUrl,
        branch,
        workspaceDir,
        lastCommitHash: commitHash,
        lastCommitSubject: commitSubject,
        lastBuiltVersion: installed.version,
        lastStatus: 'SUCCESS',
        lastBuildLog: fullLog,
        lastError: null,
        lastDurationMs: durationMs,
        lastBuiltAt: nowIso,
        actor: ctx.user.benutzername,
      },
      coreMap
    );

    const run = await recordBuildRun(ctx.db, {
      pluginId: installed.pluginId,
      action: 'CLONE_BUILD',
      branch,
      commitHash,
      builtVersion: installed.version,
      status: 'SUCCESS',
      durationMs,
      logOutput: fullLog,
      errorMessage: null,
      triggeredBy: ctx.user.benutzername,
    });

    return {
      workspace,
      run,
      archiveBytes: packed.buffer.byteLength,
      archiveSha256: packed.sha256,
      installedVersion: installed.version,
      step: 'core-install',
    };
  } catch (err) {
    // Staging-Ordner bei frühem Abbruch rückstandslos aufräumen
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);

    const durationMs = Date.now() - startedAt;
    const errorMessage = err instanceof Error ? err.message : String(err);
    const step = err instanceof DevGitError && err.step ? err.step : currentStep;
    const fullLog = err instanceof DevGitError && err.buildLog ? err.buildLog : log.toString();

    if (lockedPluginId && workspaceDir) {
      try {
        const coreMap = await buildCorePluginsMap(ctx);
        await upsertWorkspace(
          ctx.db,
          {
            pluginId: lockedPluginId,
            repoUrl,
            branch,
            workspaceDir,
            lastCommitHash: commitHash,
            lastCommitSubject: commitSubject,
            lastBuiltVersion: null,
            lastStatus: 'FAILED',
            lastBuildLog: fullLog,
            lastError: errorMessage,
            lastDurationMs: durationMs,
            lastBuiltAt: new Date().toISOString(),
            actor: ctx.user.benutzername,
          },
          coreMap
        );
        await recordBuildRun(ctx.db, {
          pluginId: lockedPluginId,
          action: 'CLONE_BUILD',
          branch,
          commitHash,
          builtVersion: null,
          status: 'FAILED',
          durationMs,
          logOutput: fullLog,
          errorMessage,
          triggeredBy: ctx.user.benutzername,
        });
      } catch {
        // Persistenzfehler im Fehlerpfad nicht überlagern
      }
    }

    if (err instanceof DevGitError) {
      throw new DevGitError(errorMessage, {
        status: err.status,
        code: err.code,
        step,
        buildLog: fullLog,
      });
    }

    throw new DevGitError(errorMessage, {
      status: 422,
      code: 'CLONE_BUILD_FAILED',
      step,
      buildLog: fullLog,
    });
  } finally {
    if (lockedPluginId) {
      activeBuildLocks.delete(lockedPluginId);
    }
  }
}

/**
 * Führt für einen bestehenden Dev-Workspace `git pull --ff-only`, `npm ci`, `npm run build`,
 * deterministische `.tar.gz`-Paketierung und atomaren Core-Hot-Reload aus.
 */
export async function pullAndRebuildWorkspace(
  ctx: PluginBackendKontext,
  rawPluginId: string,
  input: { branch?: string; autoEnable?: boolean } = {},
  deps: PipelineDependencies = {}
): Promise<BuildOperationResult> {
  const env = deps.env ?? process.env;
  const runner = deps.execRunner ?? defaultExecFileRunner;
  const gate = assertDoubleSecurityGate(ctx, env);

  const pluginId = validatePluginId(rawPluginId);
  const existing = await findWorkspaceByPluginId(ctx.db, pluginId);
  if (!existing) {
    throw new DevGitError(`Kein Dev-Workspace für Plugin "${pluginId}" gefunden.`, {
      status: 404,
      code: 'WORKSPACE_NOT_FOUND',
      step: 'validate-input',
    });
  }

  if (activeBuildLocks.has(pluginId)) {
    throw new DevGitError(
      `Für Plugin "${pluginId}" läuft bereits ein Build. Bitte warte bis dieser abgeschlossen ist.`,
      { status: 409, code: 'BUILD_IN_PROGRESS', step: 'validate-input' }
    );
  }

  const targetBranch = input.branch ? validateGitBranch(input.branch) : validateGitBranch(existing.branch);
  const repoUrl = validateGitRepoUrl(existing.repoUrl, gate.allowedHosts);
  const workspaceDir = resolveConfinedWorkspaceDir(gate.workspacesRoot, pluginId);
  const childEnv = buildIsolatedChildEnv(env, gate.workspacesRoot);
  const startedAt = Date.now();
  const log = new BuildLogBuffer();

  activeBuildLocks.add(pluginId);
  let commitHash: string | null = existing.lastCommitHash;
  let commitSubject: string | null = existing.lastCommitSubject;
  let currentStep: BuildPipelineStep = 'git-pull';

  try {
    await fs.mkdir(gate.workspacesRoot, { recursive: true });
    await ensureIsolatedRuntimeDirs(gate.workspacesRoot);
    let dirExists = false;
    try {
      dirExists = (await fs.stat(workspaceDir)).isDirectory();
    } catch {
      dirExists = false;
    }

    if (!dirExists) {
      currentStep = 'git-clone';
      log.heading('git-clone', 'Lokaler Workspace-Ordner fehlt – klone neu vom Remote');
      await runStepCommand(
        runner,
        log,
        'git-clone',
        'git',
        ['clone', '--depth', '1', '--branch', targetBranch, '--', repoUrl, workspaceDir],
        gate.workspacesRoot,
        childEnv,
        GIT_TIMEOUT_MS
      );
    } else if (targetBranch !== existing.branch) {
      log.heading('git-pull', `Wechsle Branch von "${existing.branch}" auf "${targetBranch}"`);
      await runStepCommand(
        runner,
        log,
        'git-pull',
        'git',
        ['fetch', '--depth', '1', 'origin', '--', targetBranch],
        workspaceDir,
        childEnv,
        GIT_TIMEOUT_MS
      );
      await runStepCommand(
        runner,
        log,
        'git-pull',
        'git',
        ['checkout', '-B', targetBranch, 'FETCH_HEAD'],
        workspaceDir,
        childEnv,
        GIT_TIMEOUT_MS
      );
    } else {
      await runStepCommand(
        runner,
        log,
        'git-pull',
        'git',
        ['pull', '--ff-only'],
        workspaceDir,
        childEnv,
        GIT_TIMEOUT_MS
      );
    }

    currentStep = 'git-metadata';
    const meta = await readGitMetadata(runner, log, workspaceDir, childEnv);
    commitHash = meta.commitHash;
    commitSubject = meta.commitSubject;

    currentStep = 'manifest-validate';
    const manifestBeforeBuild = await readManifestFromDir(workspaceDir, log);
    if (manifestBeforeBuild.id !== pluginId) {
      throw new DevGitError(
        `Manifest-ID "${manifestBeforeBuild.id}" stimmt nicht mit dem verknüpften Workspace "${pluginId}" überein.`,
        { status: 422, code: 'MANIFEST_ID_MISMATCH', step: 'manifest-validate', buildLog: log.toString() }
      );
    }

    currentStep = 'npm-install';
    await runNpmInstallAndBuild(runner, log, workspaceDir, childEnv);

    currentStep = 'pack-archive';
    log.heading('pack-archive', 'Paketiere deterministisches .tar.gz im Arbeitsspeicher');
    const packed = await packBuiltWorkspaceInMemory(workspaceDir);
    log.heading(
      'pack-archive',
      `Archiv erstellt (${packed.buffer.byteLength} Bytes, sha256=${packed.sha256.slice(0, 12)}, Dateien: ${packed.entries.join(', ')})`
    );

    currentStep = 'core-install';
    log.heading(
      'core-install',
      `Übergebe ${packed.manifest.id}@${packed.manifest.version} atomar an Core (installArchiveBuffer)`
    );
    const installed = await ctx.coreAdmin!.plugins!.installArchiveBuffer(
      new Uint8Array(packed.buffer),
      'dev-git-tools'
    );

    if (input.autoEnable) {
      await ctx.coreAdmin!.plugins!.setEnabledGlobally(installed.pluginId, true);
    }

    log.heading(
      'core-install',
      `Hot-Reload abgeschlossen: ${installed.pluginId}@${installed.version}`
    );

    const durationMs = Date.now() - startedAt;
    const nowIso = new Date().toISOString();
    const fullLog = log.toString();
    const coreMap = await buildCorePluginsMap(ctx);

    const workspace = await upsertWorkspace(
      ctx.db,
      {
        pluginId,
        repoUrl,
        branch: targetBranch,
        workspaceDir,
        lastCommitHash: commitHash,
        lastCommitSubject: commitSubject,
        lastBuiltVersion: installed.version,
        lastStatus: 'SUCCESS',
        lastBuildLog: fullLog,
        lastError: null,
        lastDurationMs: durationMs,
        lastBuiltAt: nowIso,
        actor: ctx.user.benutzername,
      },
      coreMap
    );

    const run = await recordBuildRun(ctx.db, {
      pluginId,
      action: 'PULL_REBUILD',
      branch: targetBranch,
      commitHash,
      builtVersion: installed.version,
      status: 'SUCCESS',
      durationMs,
      logOutput: fullLog,
      errorMessage: null,
      triggeredBy: ctx.user.benutzername,
    });

    return {
      workspace,
      run,
      archiveBytes: packed.buffer.byteLength,
      archiveSha256: packed.sha256,
      installedVersion: installed.version,
      step: 'core-install',
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const errorMessage = err instanceof Error ? err.message : String(err);
    const step = err instanceof DevGitError && err.step ? err.step : currentStep;
    const fullLog = err instanceof DevGitError && err.buildLog ? err.buildLog : log.toString();

    const coreMap = await buildCorePluginsMap(ctx);
    const failedWorkspace = await upsertWorkspace(
      ctx.db,
      {
        pluginId,
        repoUrl,
        branch: targetBranch,
        workspaceDir,
        lastCommitHash: commitHash,
        lastCommitSubject: commitSubject,
        lastBuiltVersion: existing.lastBuiltVersion,
        lastStatus: 'FAILED',
        lastBuildLog: fullLog,
        lastError: errorMessage,
        lastDurationMs: durationMs,
        lastBuiltAt: new Date().toISOString(),
        actor: ctx.user.benutzername,
      },
      coreMap
    );

    await recordBuildRun(ctx.db, {
      pluginId,
      action: 'PULL_REBUILD',
      branch: targetBranch,
      commitHash,
      builtVersion: null,
      status: 'FAILED',
      durationMs,
      logOutput: fullLog,
      errorMessage,
      triggeredBy: ctx.user.benutzername,
    });

    const enriched = new DevGitError(errorMessage, {
      status: err instanceof DevGitError ? err.status : 422,
      code: err instanceof DevGitError ? err.code : 'REBUILD_FAILED',
      step,
      buildLog: fullLog,
    }) as DevGitError & { workspace?: DevWorkspaceDTO };
    enriched.workspace = failedWorkspace;
    throw enriched;
  } finally {
    activeBuildLocks.delete(pluginId);
  }
}

export async function removeWorkspace(
  ctx: PluginBackendKontext,
  rawPluginId: string,
  options: { deleteDirectory?: boolean } = {},
  deps: PipelineDependencies = {}
): Promise<{ removed: boolean; directoryRemoved: boolean }> {
  const env = deps.env ?? process.env;
  const gate = assertDoubleSecurityGate(ctx, env);
  const pluginId = validatePluginId(rawPluginId);

  if (activeBuildLocks.has(pluginId)) {
    throw new DevGitError(
      `Workspace "${pluginId}" wird aktuell gebaut und kann nicht gelöscht werden.`,
      { status: 409, code: 'BUILD_IN_PROGRESS' }
    );
  }

  const removed = await deleteWorkspaceRecord(ctx.db, pluginId);
  if (!removed) {
    throw new DevGitError(`Kein Dev-Workspace für Plugin "${pluginId}" gefunden.`, {
      status: 404,
      code: 'WORKSPACE_NOT_FOUND',
    });
  }

  let directoryRemoved = false;
  if (options.deleteDirectory !== false) {
    const workspaceDir = resolveConfinedWorkspaceDir(gate.workspacesRoot, pluginId);
    await fs.rm(workspaceDir, { recursive: true, force: true });
    directoryRemoved = true;
  }

  return { removed: true, directoryRemoved };
}

export async function getWorkspacesOverview(
  ctx: PluginBackendKontext,
  deps: PipelineDependencies = {}
): Promise<{ gate: SecurityGateStatus; workspaces: DevWorkspaceDTO[] }> {
  const env = deps.env ?? process.env;
  const gate = evaluateSecurityGate(ctx, env);
  if (!gate.isSysadmin) {
    throw new DevGitError('Sysadmin-Berechtigung erforderlich.', {
      status: 403,
      code: 'SYSADMIN_REQUIRED',
      step: 'security-gate',
    });
  }
  const coreMap = await buildCorePluginsMap(ctx);
  const workspaces = await listWorkspaces(ctx.db, coreMap);
  return { gate, workspaces };
}
