import net from 'node:net';
import path from 'node:path';
import type { BuildPipelineStep } from '../types/devGit';

export class DevGitError extends Error {
  readonly status: number;
  readonly code: string;
  readonly step?: BuildPipelineStep;
  readonly buildLog?: string;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      step?: BuildPipelineStep;
      buildLog?: string;
    } = {}
  ) {
    super(message);
    this.name = 'DevGitError';
    this.status = options.status ?? 400;
    this.code = options.code ?? 'DEV_GIT_ERROR';
    this.step = options.step;
    this.buildLog = options.buildLog;
  }
}

export const PLUGIN_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const BRANCH_ALLOWED_REGEX = /^[A-Za-z0-9._/-]{1,128}$/;

/**
 * Parst `ALLOW_DEV_PLUGINS` streng (nur explizites `true` oder `1` schaltet frei).
 */
export function isAllowDevPluginsEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = env.ALLOW_DEV_PLUGINS?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

/**
 * Optionale kommagetrennte Host-Allowlist (`DEV_GIT_ALLOWED_HOSTS=github.com,gitlab.com`).
 */
export function parseAllowedGitHosts(
  env: Record<string, string | undefined> = process.env
): string[] {
  const raw = env.DEV_GIT_ALLOWED_HOSTS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Löst das isolierte Dev-Workspace-Basisverzeichnis unter
 * `PLUGIN_INSTALL_DIR/_dev_workspaces` (Fallback `PLUGIN_DATA_DIR` / `.sidelineos-data/plugins`) auf.
 */
export function resolveWorkspacesRoot(
  env: Record<string, string | undefined> = process.env
): string {
  const baseDir =
    env.PLUGIN_INSTALL_DIR?.trim() ||
    env.PLUGIN_DATA_DIR?.trim() ||
    '.sidelineos-data/plugins';
  return path.resolve(baseDir, '_dev_workspaces');
}

/**
 * Validiert eine Plugin-ID strikt nach SDK-v2.0-Regeln.
 */
export function validatePluginId(rawPluginId: string): string {
  const trimmed = rawPluginId.trim();
  if (!PLUGIN_ID_REGEX.test(trimmed)) {
    throw new DevGitError(
      `Ungültige Plugin-ID "${trimmed}". Erlaubt sind nur Kleinbuchstaben, Ziffern und Bindestriche (3–50 Zeichen).`,
      { status: 400, code: 'INVALID_PLUGIN_ID', step: 'validate-input' }
    );
  }
  return trimmed;
}

/**
 * Löst einen Workspace-Pfad auf und stellt sicher, dass er strikt innerhalb von `workspacesRoot` bleibt.
 */
export function resolveConfinedWorkspaceDir(workspacesRoot: string, segment: string): string {
  const normalizedRoot = path.resolve(workspacesRoot);
  if (
    !segment ||
    segment.includes('..') ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw new DevGitError(`Ungültiges Workspace-Verzeichnis-Segment: ${segment}`, {
      status: 400,
      code: 'PATH_TRAVERSAL_BLOCKED',
      step: 'validate-input',
    });
  }
  const resolved = path.resolve(normalizedRoot, segment);
  if (!resolved.startsWith(normalizedRoot + path.sep)) {
    throw new DevGitError('Pfad außerhalb des zulässigen Dev-Workspace-Verzeichnisses blockiert.', {
      status: 400,
      code: 'PATH_TRAVERSAL_BLOCKED',
      step: 'validate-input',
    });
  }
  return resolved;
}

/**
 * Prüft eine Git-Repository-URL strikt gegen Protokoll- und SSRF-Regeln:
 * - Ausschließlich `https://`
 * - Keine eingebetteten Zugangsdaten (`user:pass@host`)
 * - Keine lokalen, internen, Link-Local- oder privaten IP-Ziele
 * - Optionale Prüfung gegen `DEV_GIT_ALLOWED_HOSTS`
 */
export function validateGitRepoUrl(
  rawUrl: string,
  allowedHosts: readonly string[] = []
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    throw new DevGitError('Bitte eine gültige https://-Git-Repository-URL angeben.', {
      status: 400,
      code: 'INVALID_REPO_URL',
      step: 'validate-input',
    });
  }

  if (/[\s\0]/.test(trimmed)) {
    throw new DevGitError('Die Repository-URL darf keine Leer- oder Steuerzeichen enthalten.', {
      status: 400,
      code: 'INVALID_REPO_URL',
      step: 'validate-input',
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new DevGitError('Die angegebene Repository-URL ist syntaktisch ungültig.', {
      status: 400,
      code: 'INVALID_REPO_URL',
      step: 'validate-input',
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new DevGitError(
      'Aus Sicherheitsgründen sind ausschließlich https://-Git-Repository-URLs erlaubt.',
      { status: 400, code: 'HTTPS_REQUIRED', step: 'validate-input' }
    );
  }

  if (parsed.username || parsed.password) {
    throw new DevGitError(
      'Eingebettete Zugangsdaten in der Repository-URL sind nicht erlaubt.',
      { status: 400, code: 'CREDENTIALS_IN_URL_BLOCKED', step: 'validate-input' }
    );
  }

  if (parsed.search || parsed.hash) {
    throw new DevGitError(
      'Query-Parameter und Fragmente sind in Git-Repository-URLs nicht erlaubt.',
      { status: 400, code: 'INVALID_REPO_URL', step: 'validate-input' }
    );
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;

  if (
    !bareHost ||
    bareHost === 'localhost' ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal') ||
    bareHost === 'metadata.google.internal' ||
    bareHost === 'metadata'
  ) {
    throw new DevGitError('Lokale oder interne Hosts sind für Git-Klone gesperrt.', {
      status: 400,
      code: 'SSRF_HOST_BLOCKED',
      step: 'validate-input',
    });
  }

  const ipVersion = net.isIP(bareHost);
  if (ipVersion === 4) {
    const [a, b] = bareHost.split('.').map(Number);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      throw new DevGitError('Private, Loopback- oder Link-Local-IPv4-Adressen sind gesperrt.', {
        status: 400,
        code: 'SSRF_IP_BLOCKED',
        step: 'validate-input',
      });
    }
  } else if (ipVersion === 6) {
    const norm = bareHost.toLowerCase();
    if (
      norm === '::1' ||
      norm === '::' ||
      norm.startsWith('fc') ||
      norm.startsWith('fd') ||
      norm.startsWith('fe80') ||
      norm.startsWith('::ffff:127.') ||
      norm.startsWith('::ffff:10.') ||
      norm.startsWith('::ffff:192.168.') ||
      norm.startsWith('::ffff:169.254.')
    ) {
      throw new DevGitError('Private oder Loopback-IPv6-Adressen sind gesperrt.', {
        status: 400,
        code: 'SSRF_IP_BLOCKED',
        step: 'validate-input',
      });
    }
  }

  if (allowedHosts.length > 0 && !allowedHosts.includes(bareHost)) {
    throw new DevGitError(
      `Host "${bareHost}" steht nicht in DEV_GIT_ALLOWED_HOSTS (${allowedHosts.join(', ')}).`,
      { status: 403, code: 'HOST_NOT_ALLOWLISTED', step: 'validate-input' }
    );
  }

  const pathSegments = parsed.pathname.split('/').filter(Boolean);
  if (pathSegments.length < 2) {
    throw new DevGitError(
      'Die Repository-URL muss mindestens Organisation und Repository enthalten (z. B. https://github.com/org/repo).',
      { status: 400, code: 'INVALID_REPO_URL', step: 'validate-input' }
    );
  }

  if (pathSegments.some((seg) => seg === '.' || seg === '..')) {
    throw new DevGitError('Ungültige Pfadsegmente in der Repository-URL.', {
      status: 400,
      code: 'INVALID_REPO_URL',
      step: 'validate-input',
    });
  }

  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Validiert einen Git-Branch-Namen strikt gegen Argument-Injection und ungültige Ref-Zeichen.
 */
export function validateGitBranch(rawBranch: string): string {
  const trimmed = rawBranch.trim();
  if (!trimmed) {
    throw new DevGitError('Bitte einen Git-Branch angeben (z. B. main oder dev).', {
      status: 400,
      code: 'INVALID_BRANCH',
      step: 'validate-input',
    });
  }

  if (
    !BRANCH_ALLOWED_REGEX.test(trimmed) ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.startsWith('.') ||
    trimmed.endsWith('.') ||
    trimmed.endsWith('.lock') ||
    trimmed.includes('..') ||
    trimmed.includes('//') ||
    trimmed.includes('@{')
  ) {
    throw new DevGitError(
      `Ungültiger Branch-Name "${trimmed}". Erlaubt sind Buchstaben, Ziffern, Punkt, Unterstrich, Bindestrich und "/".`,
      { status: 400, code: 'INVALID_BRANCH', step: 'validate-input' }
    );
  }

  return trimmed;
}

export interface IsolatedRuntimeDirs {
  runtimeRoot: string;
  homeDir: string;
  npmCacheDir: string;
  npmLogsDir: string;
  xdgCacheDir: string;
  xdgConfigDir: string;
  tmpDir: string;
}

/**
 * Löst beschreibbare Laufzeit-Unterverzeichnisse strikt innerhalb von `workspacesRoot/.runtime` auf,
 * damit `npm` und `git` auch bei schreibgeschütztem Host-HOME (z. B. systemd `ProtectSystem=strict`
 * unter `/opt/sidelineos-core`) kein `EROFS` auslösen.
 */
export function resolveIsolatedRuntimeDirs(workspacesRoot: string): IsolatedRuntimeDirs {
  const runtimeRoot = resolveConfinedWorkspaceDir(workspacesRoot, '.runtime');
  return {
    runtimeRoot,
    homeDir: path.join(runtimeRoot, 'home'),
    npmCacheDir: path.join(runtimeRoot, 'npm-cache'),
    npmLogsDir: path.join(runtimeRoot, 'npm-logs'),
    xdgCacheDir: path.join(runtimeRoot, 'xdg-cache'),
    xdgConfigDir: path.join(runtimeRoot, 'xdg-config'),
    tmpDir: path.join(runtimeRoot, 'tmp'),
  };
}

/**
 * Erzeugt eine minimierte Umgebung für isolierte Kindprozesse (`git`, `npm`),
 * damit keine Core-Geheimnisse (z. B. `DATABASE_URL`, `SESSION_SECRET`) in Build-Skripte gelangen
 * und Cache-/Log-/Temp-Verzeichnisse stets im beschreibbaren Workspace-Root liegen.
 */
export function buildIsolatedChildEnv(
  sourceEnv: Record<string, string | undefined> = process.env,
  workspacesRoot?: string
): Record<string, string> {
  const allowedKeys = [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'LC_ALL',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'no_proxy',
    'NODE_EXTRA_CA_CERTS',
    'SSL_CERT_FILE',
  ];

  const env: Record<string, string> = {
    CI: 'true',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: 'echo',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
    npm_config_legacy_peer_deps: 'true',
  };

  for (const key of allowedKeys) {
    const value = sourceEnv[key];
    if (typeof value === 'string' && value.length > 0) {
      env[key] = value;
    }
  }

  if (workspacesRoot) {
    const dirs = resolveIsolatedRuntimeDirs(workspacesRoot);
    env.HOME = dirs.homeDir;
    env.XDG_CACHE_HOME = dirs.xdgCacheDir;
    env.XDG_CONFIG_HOME = dirs.xdgConfigDir;
    env.TMPDIR = dirs.tmpDir;
    env.TEMP = dirs.tmpDir;
    env.TMP = dirs.tmpDir;
    env.npm_config_cache = dirs.npmCacheDir;
    env.npm_config_logs_dir = dirs.npmLogsDir;
  }

  return env;
}
