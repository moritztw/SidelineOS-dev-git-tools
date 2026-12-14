import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import type { PluginManifest } from '@sidelineos/plugin-sdk';
import { DevGitError, validatePluginId } from './gitSecurity';

export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024; // 50 MiB (identisch zu SidelineOS-Core)

const CLIENT_ENTRY_CANDIDATES = ['dist/client.js', 'dist/client.mjs'] as const;
const SERVER_ENTRY_CANDIDATES = ['dist/server.mjs', 'dist/server.js'] as const;
const CLIENT_CSS_CANDIDATES = ['dist/client.css', 'dist/style.css'] as const;

export interface PackedArchiveResult {
  buffer: Buffer;
  sha256: string;
  entries: string[];
  manifest: PluginManifest;
}

const VALID_CATALOG_CATEGORIES = new Set([
  'core',
  'dev',
  'tactics',
  'creation',
  'organisation',
  'community',
  'data',
]);

const VALID_NAVIGATION_SECTIONS = new Set([
  'overview',
  'organisation',
  'tactics',
  'creation',
  'members',
  'community',
  'tools',
]);

const VALID_SURFACES = new Set(['app', 'headless', 'system']);
const VALID_SCOPES_V3 = new Set(['user', 'space', 'global']);
const VALID_SETTINGS_TARGETS_V3 = new Set(['account', 'space', 'system']);
const LEGACY_V2_PERMISSIONS: Record<string, string> = {
  'storage:team-rw': 'storage:space-rw',
  'storage:club-rw': 'storage:space-rw',
  'ui:club-panel': 'ui:space-panel',
};

/**
 * Validiert ein gelesenes `plugin.json` strikt gegen die SDK-v3.0-Anforderungen von SidelineOS-Core v0.3.0.
 */
export function validateBuiltPluginManifest(raw: unknown): PluginManifest {
  if (!raw || typeof raw !== 'object') {
    throw new DevGitError('plugin.json fehlt oder enthält kein gültiges JSON-Objekt.', {
      status: 422,
      code: 'INVALID_MANIFEST',
      step: 'manifest-validate',
    });
  }

  const m = raw as Partial<PluginManifest>;
  validatePluginId(String(m.id ?? ''));

  if (!m.name?.trim() || !m.version?.trim()) {
    throw new DevGitError('Manifest benötigt die Felder "name" und "version".', {
      status: 422,
      code: 'INVALID_MANIFEST',
      step: 'manifest-validate',
    });
  }

  if (m.sdkVersion !== '3.0') {
    throw new DevGitError(
      `Inkompatible SDK-Version "${String(m.sdkVersion ?? '')}". SidelineOS-Core v0.3.0 erfordert sdkVersion "3.0".`,
      { status: 422, code: 'INCOMPATIBLE_SDK', step: 'manifest-validate' }
    );
  }

  if (!m.catalogCategory || !VALID_CATALOG_CATEGORIES.has(String(m.catalogCategory))) {
    throw new DevGitError(
      `Manifest benötigt ein gültiges "catalogCategory" (${Array.from(VALID_CATALOG_CATEGORIES).join(' | ')}).`,
      { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
    );
  }

  if (!Array.isArray(m.permissions)) {
    throw new DevGitError('Manifest benötigt "permissions" als Array.', {
      status: 422,
      code: 'INVALID_MANIFEST',
      step: 'manifest-validate',
    });
  }

  for (const perm of m.permissions) {
    const key = String(perm);
    if (key in LEGACY_V2_PERMISSIONS) {
      throw new DevGitError(
        `Veraltete SDK-v2.0-Permission "${key}" im Manifest gefunden. Bitte auf "${LEGACY_V2_PERMISSIONS[key]}" (SDK v3.0) umstellen.`,
        { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
      );
    }
  }

  const nav = m.navigation;
  if (
    !nav ||
    !VALID_SURFACES.has(String(nav.surface)) ||
    !Array.isArray(nav.scopes) ||
    nav.scopes.length === 0
  ) {
    throw new DevGitError(
      'Manifest benötigt "navigation" mit gültigem "surface" (app|headless|system) und "scopes" (user|space|global).',
      { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
    );
  }

  for (const scope of nav.scopes) {
    const scopeVal = String(scope);
    if (!VALID_SCOPES_V3.has(scopeVal)) {
      throw new DevGitError(
        `Ungültiger Scope "${scopeVal}" in navigation.scopes. SDK v3.0 erlaubt ausschließlich user | space | global.`,
        { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
      );
    }
  }

  if (nav.surface === 'app') {
    if (!nav.section || !VALID_NAVIGATION_SECTIONS.has(String(nav.section))) {
      throw new DevGitError(
        `App-Plugins (surface: "app") benötigen eine gültige navigation.section (${Array.from(VALID_NAVIGATION_SECTIONS).join(' | ')}).`,
        { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
      );
    }
  } else if (nav.section !== undefined && !VALID_NAVIGATION_SECTIONS.has(String(nav.section))) {
    throw new DevGitError(
      `Ungültige navigation.section "${String(nav.section)}". Erlaubt: ${Array.from(VALID_NAVIGATION_SECTIONS).join(' | ')}.`,
      { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
    );
  }

  if (nav.sidebarGroups && nav.sidebarGroups.length > 3) {
    throw new DevGitError(
      'Navigations-Vertrag verletzt: Maximal 3 Sidebar-Gruppen pro Plugin erlaubt.',
      { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
    );
  }

  if (Array.isArray(nav.settingsPanels)) {
    for (const panel of nav.settingsPanels) {
      if (!VALID_SETTINGS_TARGETS_V3.has(String(panel.target))) {
        throw new DevGitError(
          `Ungültiges Settings-Panel-Ziel "${String(panel.target)}". SDK v3.0 erlaubt ausschließlich account | space | system.`,
          { status: 422, code: 'INVALID_MANIFEST', step: 'manifest-validate' }
        );
      }
    }
  }

  return m as PluginManifest;
}

/**
 * Erzeugt einen deterministischen USTAR-.tar.gz-Buffer im Arbeitsspeicher.
 * Sortiert Dateipfade lexikografisch und fixiert mtime/uid/gid/OS-Header.
 */
export function createDeterministicTarGzBuffer(
  files: Record<string, Buffer | string>
): Buffer {
  const sortedPaths = Object.keys(files).sort((a, b) => a.localeCompare(b));
  const blocks: Buffer[] = [];

  for (const relPath of sortedPaths) {
    const cleanPath = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!cleanPath || cleanPath.startsWith('/') || cleanPath.includes('..')) {
      throw new DevGitError(`Ungültiger Archivpfad blockiert: ${relPath}`, {
        status: 400,
        code: 'INVALID_ARCHIVE_PATH',
        step: 'pack-archive',
      });
    }

    const rawContent = files[relPath];
    const content = typeof rawContent === 'string' ? Buffer.from(rawContent, 'utf8') : rawContent;

    const header = Buffer.alloc(512, 0);
    const nameBytes = Buffer.from(cleanPath, 'utf8');
    if (nameBytes.length <= 100) {
      nameBytes.copy(header, 0);
    } else {
      const slashIndex = cleanPath.lastIndexOf('/');
      const prefix = slashIndex > 0 ? cleanPath.slice(0, slashIndex) : '';
      const base = slashIndex > 0 ? cleanPath.slice(slashIndex + 1) : cleanPath;
      const prefixBytes = Buffer.from(prefix, 'utf8');
      const baseBytes = Buffer.from(base, 'utf8');
      if (baseBytes.length > 100 || prefixBytes.length > 155) {
        throw new DevGitError(`TAR-Pfad überschreitet das USTAR-Limit: ${cleanPath}`, {
          status: 400,
          code: 'TAR_PATH_TOO_LONG',
          step: 'pack-archive',
        });
      }
      baseBytes.copy(header, 0);
      prefixBytes.copy(header, 345);
    }

    Buffer.from('0000644\0', 'ascii').copy(header, 100);
    Buffer.from('0000000\0', 'ascii').copy(header, 108);
    Buffer.from('0000000\0', 'ascii').copy(header, 116);
    Buffer.from(content.length.toString(8).padStart(11, '0') + '\0', 'ascii').copy(header, 124);
    Buffer.from('00000000000\0', 'ascii').copy(header, 136);
    Buffer.from('        ', 'ascii').copy(header, 148);
    header[156] = '0'.charCodeAt(0);
    Buffer.from('ustar\0', 'ascii').copy(header, 257);
    Buffer.from('00', 'ascii').copy(header, 263);

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) {
      checksum += header[i];
    }
    Buffer.from(checksum.toString(8).padStart(6, '0') + '\0 ', 'ascii').copy(header, 148);

    blocks.push(header);
    if (content.length > 0) {
      blocks.push(content);
      const remainder = content.length % 512;
      if (remainder !== 0) {
        blocks.push(Buffer.alloc(512 - remainder, 0));
      }
    }
  }

  blocks.push(Buffer.alloc(1024, 0));
  const gz = zlib.gzipSync(Buffer.concat(blocks), { level: 9 });
  if (gz.length >= 10) {
    gz[4] = 0;
    gz[5] = 0;
    gz[6] = 0;
    gz[7] = 0;
    gz[9] = 3;
  }

  if (gz.byteLength > MAX_ARCHIVE_BYTES) {
    throw new DevGitError(
      `Erzeugtes Plugin-Archiv überschreitet das 50-MiB-Limit (${gz.byteLength} Bytes).`,
      { status: 422, code: 'ARCHIVE_TOO_LARGE', step: 'pack-archive' }
    );
  }

  return gz;
}

async function readRegularFileIfExists(
  workspaceDir: string,
  relPath: string
): Promise<Buffer | null> {
  const root = path.resolve(workspaceDir);
  const fullPath = path.resolve(root, relPath);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new DevGitError(`Pfad außerhalb des Workspace blockiert: ${relPath}`, {
      status: 400,
      code: 'PATH_TRAVERSAL_BLOCKED',
      step: 'pack-archive',
    });
  }
  try {
    const stat = await fs.lstat(fullPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return null;
    }
    return await fs.readFile(fullPath);
  } catch {
    return null;
  }
}

async function collectSqlMigrations(
  workspaceDir: string,
  files: Record<string, Buffer>
): Promise<void> {
  const migrationsRoot = path.resolve(workspaceDir, 'migrations');
  if (!migrationsRoot.startsWith(path.resolve(workspaceDir) + path.sep)) {
    return;
  }
  let dirEntries;
  try {
    const stat = await fs.lstat(migrationsRoot);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return;
    dirEntries = await fs.readdir(migrationsRoot, { withFileTypes: true });
  } catch {
    return;
  }

  dirEntries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of dirEntries) {
    if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.sql')) {
      continue;
    }
    const rel = `migrations/${entry.name}`;
    const data = await readRegularFileIfExists(workspaceDir, rel);
    if (data) {
      files[rel] = data;
    }
  }
}

/**
 * Paketiert das gebaute Plugin-Verzeichnis (`plugin.json`, `dist/client.js`,
 * `dist/server.mjs`/`dist/server.js`, optional `dist/client.css` & `migrations/*.sql`)
 * als deterministisches `.tar.gz` im Arbeitsspeicher.
 */
export async function packBuiltWorkspaceInMemory(
  workspaceDir: string
): Promise<PackedArchiveResult> {
  const manifestBuf = await readRegularFileIfExists(workspaceDir, 'plugin.json');
  if (!manifestBuf) {
    throw new DevGitError('Gebautes Repository enthält keine gültige plugin.json im Wurzelverzeichnis.', {
      status: 422,
      code: 'MANIFEST_MISSING',
      step: 'manifest-validate',
    });
  }

  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(manifestBuf.toString('utf8'));
  } catch {
    throw new DevGitError('plugin.json enthält ungültiges JSON.', {
      status: 422,
      code: 'INVALID_MANIFEST_JSON',
      step: 'manifest-validate',
    });
  }

  const manifest = validateBuiltPluginManifest(parsedManifest);
  const files: Record<string, Buffer> = {
    'plugin.json': manifestBuf,
  };

  let hasClient = false;
  for (const candidate of CLIENT_ENTRY_CANDIDATES) {
    const buf = await readRegularFileIfExists(workspaceDir, candidate);
    if (buf) {
      files[candidate] = buf;
      hasClient = true;
      break;
    }
  }

  let hasServer = false;
  for (const candidate of SERVER_ENTRY_CANDIDATES) {
    const buf = await readRegularFileIfExists(workspaceDir, candidate);
    if (buf) {
      files[candidate] = buf;
      hasServer = true;
      break;
    }
  }

  for (const candidate of CLIENT_CSS_CANDIDATES) {
    const buf = await readRegularFileIfExists(workspaceDir, candidate);
    if (buf) {
      files[candidate] = buf;
      break;
    }
  }

  await collectSqlMigrations(workspaceDir, files);

  if (!hasClient && !hasServer) {
    throw new DevGitError(
      'Build erzeugte weder ein Frontend-Bundle (dist/client.js) noch ein Backend-Bundle (dist/server.mjs oder dist/server.js).',
      { status: 422, code: 'BUILD_ARTIFACTS_MISSING', step: 'pack-archive' }
    );
  }

  const buffer = createDeterministicTarGzBuffer(files);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    buffer,
    sha256,
    entries: Object.keys(files).sort((a, b) => a.localeCompare(b)),
    manifest,
  };
}
