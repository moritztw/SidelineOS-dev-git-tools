import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function createMockDb() {
  const workspaces = new Map();
  const buildRuns = [];
  let nextRunId = 1;

  return {
    schemaName: 'plugin_dev_git_tools',
    _workspaces: workspaces,
    _buildRuns: buildRuns,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('SELECT plugin_id, repo_url') && q.includes('WHERE plugin_id = $1')) {
        const row = workspaces.get(String(params[0]));
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }

      if (q.startsWith('SELECT plugin_id, repo_url') && q.includes('FROM workspaces ORDER BY')) {
        const rows = Array.from(workspaces.values()).map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('INSERT INTO workspaces')) {
        const pluginId = String(params[0]);
        const prev = workspaces.get(pluginId);
        const now = new Date().toISOString();
        const row = {
          plugin_id: pluginId,
          repo_url: String(params[1]),
          branch: String(params[2]),
          workspace_dir: String(params[3]),
          last_commit_hash: params[4] ?? null,
          last_commit_subject: params[5] ?? null,
          last_built_version: params[6] ?? prev?.last_built_version ?? null,
          last_status: String(params[7]),
          last_build_log: params[8] ?? null,
          last_error: params[9] ?? null,
          last_duration_ms: params[10] ?? null,
          last_built_at: params[11] ?? prev?.last_built_at ?? null,
          created_by: prev?.created_by ?? String(params[12]),
          created_at: prev?.created_at ?? now,
          updated_at: now,
        };
        workspaces.set(pluginId, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO build_runs')) {
        const row = {
          id: nextRunId++,
          plugin_id: String(params[0]),
          action: String(params[1]),
          branch: String(params[2]),
          commit_hash: params[3] ?? null,
          built_version: params[4] ?? null,
          status: String(params[5]),
          duration_ms: Number(params[6] ?? 0),
          log_output: String(params[7] ?? ''),
          error_message: params[8] ?? null,
          triggered_by: String(params[9]),
          created_at: new Date().toISOString(),
        };
        buildRuns.unshift(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.includes('FROM build_runs WHERE plugin_id = $1')) {
        const limit = Number(params[1] ?? 15);
        const rows = buildRuns
          .filter((r) => r.plugin_id === String(params[0]))
          .slice(0, limit)
          .map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('DELETE FROM workspaces WHERE plugin_id = $1')) {
        const existed = workspaces.delete(String(params[0]));
        return { rows: [], rowCount: existed ? 1 : 0 };
      }

      throw new Error(`Unbehandelte Test-SQL-Abfrage: ${q}`);
    },
  };
}

function unpackTarGz(gzBuffer) {
  const tar = zlib.gunzipSync(gzBuffer);
  const files = {};
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const full = prefix ? `${prefix}/${name}` : name;
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
    const start = offset + 512;
    files[full] = Buffer.from(tar.subarray(start, start + size));
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function createTestContext({
  db,
  isSysadmin = true,
  approvedCapabilities = ['dev:git-install', 'core:plugins-manage'],
  installedArchives = [],
  failInstall = false,
} = {}) {
  const installedPlugins = new Map();
  const approvedSet = new Set(approvedCapabilities);

  return {
    pluginId: 'dev-git-tools',
    manifest: {},
    db,
    user: {
      uuid: 'u-1',
      benutzername: 'sysadmin',
      vollerName: 'Sys Admin',
      email: 'admin@example.org',
      istSysadmin: isSysadmin,
      preferredLocale: 'de',
      metadata: {},
      erstelltAm: new Date().toISOString(),
    },
    locale: 'de',
    activeScope: { type: 'user' },
    space: null,
    spaceBreadcrumbs: [],
    effectiveRole: null,
    isReadOnly: false,
    lockInfo: null,
    userTags: [],
    memberSpaces: [],
    hasPermission: () => true,
    hasApprovedCapability: (cap) => approvedSet.has(cap),
    coreAdmin: approvedSet.has('core:plugins-manage')
      ? {
          plugins: {
            async listInstalled() {
              return Array.from(installedPlugins.values());
            },
            async setEnabledGlobally(pluginId, enabled) {
              const entry = installedPlugins.get(pluginId);
              if (!entry) return false;
              entry.enabledGlobally = enabled;
              return true;
            },
            async setScopeModuleEnabled() {},
            async listScopeModules() {
              return [];
            },
            async installArchiveBuffer(archiveBuffer, sourceLabel) {
              if (failInstall) {
                throw new Error('Core Backend-Live-Reload fehlgeschlagen');
              }
              const files = unpackTarGz(Buffer.from(archiveBuffer));
              const manifest = JSON.parse(files['plugin.json'].toString('utf8'));
              installedArchives.push({ sourceLabel, files, raw: Buffer.from(archiveBuffer) });
              installedPlugins.set(manifest.id, {
                pluginId: manifest.id,
                version: manifest.version,
                enabledGlobally: false,
                approvedCapabilities: [],
                manifest,
                lastError: null,
              });
              return { pluginId: manifest.id, version: manifest.version };
            },
            async installArchiveUrl() {
              throw new Error('not used');
            },
            async uninstall(pluginId) {
              return installedPlugins.delete(pluginId);
            },
          },
        }
      : undefined,
  };
}

test('plugin.json entspricht dem SDK-v3.0-Vertrag für SidelineOS-dev-git-tools', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.id, 'dev-git-tools');
  assert.equal(manifest.version, '0.3.0');
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.equal(manifest.catalogCategory, 'dev');
  assert.equal(manifest.icon, 'git-branch');
  assert.deepEqual(manifest.permissions, [
    'db:plugin-schema',
    'ui:system-panel',
    'dev:git-install',
    'core:plugins-manage',
  ]);
  assert.equal(manifest.navigation.surface, 'system');
  assert.deepEqual(manifest.navigation.scopes, ['global']);
  assert.equal(manifest.navigation.settingsPanels[0].id, 'dev-git');
  assert.equal(manifest.navigation.settingsPanels[0].target, 'system');
  assert.equal(manifest.navigation.settingsPanels[0].routeSegment, 'dev-tools');
});

test('Doppelte Sicherheitsabsicherung blockiert ohne ALLOW_DEV_PLUGINS=true oder ohne Capabilities', async () => {
  const serverMod = await import(path.join(ROOT_DIR, 'dist/server.mjs'));
  const db = createMockDb();

  // 1) ALLOW_DEV_PLUGINS fehlt/false
  const pluginLockedEnv = serverMod.createDevGitToolsBackendPlugin({
    env: { ALLOW_DEV_PLUGINS: 'false' },
  });
  const ctxAllCaps = createTestContext({ db });
  const resEnv = await pluginLockedEnv.handleRequest(
    {
      method: 'POST',
      path: '/workspaces/clone',
      scope: 'system',
      params: {},
      query: {},
      body: { repoUrl: 'https://github.com/moritztw/SidelineOS-templateplugin', branch: 'main' },
    },
    ctxAllCaps
  );
  assert.equal(resEnv.status, 403);
  assert.equal(resEnv.body.code, 'DEV_PLUGINS_DISABLED');

  // 2) ALLOW_DEV_PLUGINS=true, aber Capability dev:git-install fehlt
  const pluginEnabledEnv = serverMod.createDevGitToolsBackendPlugin({
    env: { ALLOW_DEV_PLUGINS: 'true' },
  });
  const ctxNoDevCap = createTestContext({
    db,
    approvedCapabilities: ['core:plugins-manage'],
  });
  const resCap = await pluginEnabledEnv.handleRequest(
    {
      method: 'POST',
      path: '/workspaces/clone',
      scope: 'system',
      params: {},
      query: {},
      body: { repoUrl: 'https://github.com/moritztw/SidelineOS-templateplugin', branch: 'main' },
    },
    ctxNoDevCap
  );
  assert.equal(resCap.status, 403);
  assert.equal(resCap.body.code, 'DEV_GIT_CAPABILITY_MISSING');

  // 3) Nicht-Sysadmin wird komplett blockiert
  const ctxNoAdmin = createTestContext({ db, isSysadmin: false });
  const resAdmin = await pluginEnabledEnv.handleRequest(
    { method: 'GET', path: '/workspaces', scope: 'system', params: {}, query: {}, body: {} },
    ctxNoAdmin
  );
  assert.equal(resAdmin.status, 403);
  assert.equal(resAdmin.body.code, 'SYSADMIN_REQUIRED');
});

test('URL- und Branch-Validierung blockiert SSRF, Nicht-HTTPS und Flag-Injection', async () => {
  const serverMod = await import(path.join(ROOT_DIR, 'dist/server.mjs'));
  const db = createMockDb();
  const plugin = serverMod.createDevGitToolsBackendPlugin({
    env: { ALLOW_DEV_PLUGINS: 'true' },
  });
  const ctx = createTestContext({ db });

  const badUrls = [
    'http://github.com/moritztw/SidelineOS-templateplugin',
    'file:///etc/passwd',
    'ssh://git@github.com/moritztw/SidelineOS-templateplugin',
    'https://localhost/moritztw/repo',
    'https://127.0.0.1/moritztw/repo',
    'https://169.254.169.254/latest/meta-data',
    'https://192.168.1.10/org/repo',
    'https://user:secret@github.com/org/repo',
  ];

  for (const repoUrl of badUrls) {
    const res = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/clone',
        scope: 'system',
        params: {},
        query: {},
        body: { repoUrl, branch: 'main' },
      },
      ctx
    );
    assert.equal(res.status, 400, `Erwartete 400 für unsichere URL: ${repoUrl}`);
  }

  const badBranches = ['--upload-pack=id', 'main..dev', 'feat branch', '../etc', 'dev.lock'];
  for (const branch of badBranches) {
    const res = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/clone',
        scope: 'system',
        params: {},
        query: {},
        body: { repoUrl: 'https://github.com/moritztw/SidelineOS-templateplugin', branch },
      },
      ctx
    );
    assert.equal(res.status, 400, `Erwartete 400 für unsicheren Branch: ${branch}`);
    assert.equal(res.body.code, 'INVALID_BRANCH');
  }
});

test('Vollständige Clone -> Build -> deterministisches .tar.gz -> Core-Install -> Pull & Rebuild Pipeline', async () => {
  const serverMod = await import(path.join(ROOT_DIR, 'dist/server.mjs'));
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'sl-dev-git-test-'));
  const db = createMockDb();
  const installedArchives = [];
  const executedCommands = [];

  try {
    let buildCounter = 0;

    const fakeExecRunner = async (command, args, options) => {
      executedCommands.push({ command, args, cwd: options.cwd, env: options.env });
      // Sicherstellen, dass keine Core-Geheimnisse in die Child-Env gelangen
      assert.equal(options.env.SESSION_SECRET, undefined);
      assert.equal(options.env.DATABASE_URL, undefined);
      assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');

      if (command === 'git' && args[0] === 'clone') {
        const targetDir = args[args.length - 1];
        await fs.mkdir(path.join(targetDir, 'migrations'), { recursive: true });
        await fs.writeFile(
          path.join(targetDir, 'plugin.json'),
          JSON.stringify({
            id: 'demo-playbook',
            name: 'Demo Playbook',
            kurzbeschreibung: 'Test-Plugin',
            version: '0.3.1',
            sdkVersion: '3.0',
            minCoreVersion: '0.3.0',
            catalogCategory: 'creation',
            icon: 'book-open',
            permissions: ['db:plugin-schema', 'storage:space-rw'],
            navigation: { surface: 'app', scopes: ['space'], section: 'creation' },
          }),
          'utf8'
        );
        await fs.writeFile(path.join(targetDir, 'package-lock.json'), '{}', 'utf8');
        await fs.writeFile(
          path.join(targetDir, 'migrations/001_init.sql'),
          'CREATE TABLE IF NOT EXISTS demo (id TEXT PRIMARY KEY);',
          'utf8'
        );
        return { stdout: '', stderr: 'Cloning into staging...' };
      }

      if (command === 'git' && args[0] === 'pull') {
        assert.deepEqual(args, ['pull', '--ff-only']);
        return { stdout: 'Fast-forward', stderr: '' };
      }

      if (command === 'git' && args[0] === 'rev-parse') {
        buildCounter += 1;
        return {
          stdout:
            buildCounter === 1
              ? '1111111222222233333334444444555555566666\n'
              : 'aaaaaaa222222233333334444444555555566666\n',
          stderr: '',
        };
      }

      if (command === 'git' && args[0] === 'log') {
        return { stdout: 'feat: initial sdk v3 build\n', stderr: '' };
      }

      if (command === 'npm' && args[0] === 'ci') {
        assert.deepEqual(args, [
          'ci',
          '--include=dev',
          '--legacy-peer-deps',
          '--ignore-scripts=false',
        ]);
        return { stdout: 'added 42 packages', stderr: '' };
      }

      if (command === 'npm' && args[0] === 'run' && args[1] === 'build') {
        await fs.mkdir(path.join(options.cwd, 'dist'), { recursive: true });
        await fs.writeFile(path.join(options.cwd, 'dist/client.js'), 'export default {};', 'utf8');
        await fs.writeFile(path.join(options.cwd, 'dist/server.mjs'), 'export const backendPlugin = {};', 'utf8');
        await fs.writeFile(path.join(options.cwd, 'dist/client.css'), '.demo{color:red}', 'utf8');
        return { stdout: 'Build OK', stderr: '' };
      }

      throw new Error(`Unerwarteter Befehl: ${command} ${args.join(' ')}`);
    };

    const plugin = serverMod.createDevGitToolsBackendPlugin({
      env: {
        ALLOW_DEV_PLUGINS: 'true',
        PLUGIN_INSTALL_DIR: tmpBase,
        SESSION_SECRET: 'must-never-leak',
        DATABASE_URL: 'postgres://must-never-leak',
      },
      execRunner: fakeExecRunner,
    });

    const ctx = createTestContext({ db, installedArchives });

    // 1. Clone, Build & Load
    const cloneRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/clone',
        scope: 'system',
        params: {},
        query: {},
        body: {
          repoUrl: 'https://github.com/moritztw/SidelineOS-playbook',
          branch: 'dev',
          autoEnable: true,
        },
      },
      ctx
    );

    assert.equal(cloneRes.status, 201);
    assert.equal(cloneRes.body.workspace.pluginId, 'demo-playbook');
    assert.equal(cloneRes.body.workspace.lastStatus, 'SUCCESS');
    assert.equal(cloneRes.body.workspace.lastCommitHash, '1111111222222233333334444444555555566666');
    assert.equal(cloneRes.body.workspace.corePlugin.enabledGlobally, true);
    assert.equal(installedArchives.length, 1);
    assert.equal(installedArchives[0].sourceLabel, 'dev-git-tools');
    assert.deepEqual(Object.keys(installedArchives[0].files).sort(), [
      'dist/client.css',
      'dist/client.js',
      'dist/server.mjs',
      'migrations/001_init.sql',
      'plugin.json',
    ]);

    // 2. Git Pull & Rebuild
    const rebuildRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/demo-playbook/rebuild',
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      ctx
    );

    assert.equal(rebuildRes.status, 200);
    assert.equal(rebuildRes.body.workspace.lastCommitHash, 'aaaaaaa222222233333334444444555555566666');
    assert.equal(installedArchives.length, 2);
    // Deterministisches .tar.gz bei identischen Dateiinhalten prüfen
    assert.equal(
      Buffer.compare(installedArchives[0].raw, installedArchives[1].raw),
      0,
      'Erzeugte .tar.gz-Archive müssen byte-identisch (deterministisch) sein'
    );

    // 3. Build-Historie abrufen
    const runsRes = await plugin.handleRequest(
      {
        method: 'GET',
        path: '/workspaces/demo-playbook/runs',
        scope: 'system',
        params: {},
        query: { limit: '10' },
        body: {},
      },
      ctx
    );
    assert.equal(runsRes.status, 200);
    assert.equal(runsRes.body.runs.length, 2);
    assert.equal(runsRes.body.runs[0].action, 'PULL_REBUILD');
    assert.equal(runsRes.body.runs[1].action, 'CLONE_BUILD');

    // 4. Fehler beim Core-Live-Reload meldet vollständige Build-Ausgabe und markiert FAILED
    const failingCtx = createTestContext({ db, failInstall: true });
    const failRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/demo-playbook/rebuild',
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      failingCtx
    );
    assert.equal(failRes.status, 422);
    assert.match(failRes.body.fehler, /Live-Reload fehlgeschlagen/);
    assert.match(failRes.body.buildLog, /pack-archive/);
    assert.equal(failRes.body.workspace.lastStatus, 'FAILED');

    // 5. Workspace sauber entfernen
    const delRes = await plugin.handleRequest(
      {
        method: 'DELETE',
        path: '/workspaces/demo-playbook',
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      ctx
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.removed, true);
    assert.equal(delRes.body.directoryRemoved, true);
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

test('Issue #1 Regression: Read-Only Host-HOME wird nach _dev_workspaces/.runtime umgeleitet & npm install nutzt --legacy-peer-deps', async () => {
  const serverMod = await import(path.join(ROOT_DIR, 'dist/server.mjs'));
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'sl-dev-git-rofs-'));
  const db = createMockDb();
  const installedArchives = [];
  const workspacesRoot = path.resolve(tmpBase, '_dev_workspaces');
  const expectedRuntimeRoot = path.join(workspacesRoot, '.runtime');

  try {
    let sawNpmInstall = false;

    const fakeExecRunner = async (command, args, options) => {
      // Host-HOME (/opt/sidelineos-core) darf NICHT unverändert an Kindprozesse durchgereicht werden
      assert.notEqual(options.env.HOME, '/opt/sidelineos-core');
      assert.equal(options.env.HOME, path.join(expectedRuntimeRoot, 'home'));
      assert.equal(options.env.npm_config_cache, path.join(expectedRuntimeRoot, 'npm-cache'));
      assert.equal(options.env.npm_config_logs_dir, path.join(expectedRuntimeRoot, 'npm-logs'));
      assert.equal(options.env.XDG_CACHE_HOME, path.join(expectedRuntimeRoot, 'xdg-cache'));
      assert.equal(options.env.TMPDIR, path.join(expectedRuntimeRoot, 'tmp'));
      assert.equal(options.env.npm_config_legacy_peer_deps, 'true');

      // Sicherstellen, dass alle umgeleiteten Verzeichnisse tatsächlich angelegt wurden
      for (const dirPath of [
        options.env.HOME,
        options.env.npm_config_cache,
        options.env.npm_config_logs_dir,
        options.env.TMPDIR,
      ]) {
        const stat = await fs.stat(dirPath);
        assert.equal(stat.isDirectory(), true);
      }

      if (command === 'git' && args[0] === 'clone') {
        const targetDir = args[args.length - 1];
        await fs.mkdir(targetDir, { recursive: true });
        await fs.writeFile(
          path.join(targetDir, 'plugin.json'),
          JSON.stringify({
            id: 'org-admin',
            name: 'Org Admin',
            kurzbeschreibung: 'Space- und Organisationsverwaltung',
            version: '1.0.0',
            sdkVersion: '3.0',
            minCoreVersion: '0.3.0',
            catalogCategory: 'core',
            icon: 'users',
            permissions: ['db:plugin-schema', 'ui:system-panel', 'core:org-manage'],
            navigation: { surface: 'system', scopes: ['global'] },
          }),
          'utf8'
        );
        // Bewusst KEINE package-lock.json (wie bei SidelineOS-org-admin)
        return { stdout: '', stderr: 'Cloning into staging...' };
      }

      if (command === 'git' && args[0] === 'rev-parse') {
        return { stdout: '0cdc36e3a07fc024a6c3dbb26f199a7e4a9e4d66\n', stderr: '' };
      }

      if (command === 'git' && args[0] === 'log') {
        return { stdout: 'feat: initialize SidelineOS admin plugin project\n', stderr: '' };
      }

      if (command === 'npm' && args[0] === 'install') {
        sawNpmInstall = true;
        assert.deepEqual(args, [
          'install',
          '--include=dev',
          '--legacy-peer-deps',
          '--no-audit',
          '--no-fund',
          '--ignore-scripts=false',
        ]);
        return { stdout: 'added 210 packages', stderr: '' };
      }

      if (command === 'npm' && args[0] === 'run' && args[1] === 'build') {
        await fs.mkdir(path.join(options.cwd, 'dist'), { recursive: true });
        await fs.writeFile(path.join(options.cwd, 'dist/client.js'), 'export default {};', 'utf8');
        await fs.writeFile(path.join(options.cwd, 'dist/server.js'), 'export const backendPlugin = {};', 'utf8');
        return { stdout: 'Build OK', stderr: '' };
      }

      throw new Error(`Unerwarteter Befehl: ${command} ${args.join(' ')}`);
    };

    const plugin = serverMod.createDevGitToolsBackendPlugin({
      env: {
        ALLOW_DEV_PLUGINS: 'true',
        PLUGIN_INSTALL_DIR: tmpBase,
        HOME: '/opt/sidelineos-core',
      },
      execRunner: fakeExecRunner,
    });

    const ctx = createTestContext({ db, installedArchives });
    const res = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/workspaces/clone',
        scope: 'system',
        params: {},
        query: {},
        body: {
          repoUrl: 'https://github.com/moritztw/SidelineOS-org-admin',
          branch: 'main',
          autoEnable: true,
        },
      },
      ctx
    );

    assert.equal(res.status, 201);
    assert.equal(sawNpmInstall, true);
    assert.equal(res.body.workspace.pluginId, 'org-admin');
    assert.equal(installedArchives.length, 1);
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

test('Strikte SDK-v3.0-Validierung lehnt veraltete oder unvollständige geklonte Manifeste vor dem Build ab', async () => {
  const serverMod = await import(path.join(ROOT_DIR, 'dist/server.mjs'));
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'sl-dev-git-v3val-'));

  const baseValidManifest = {
    id: 'strict-check',
    name: 'Strict Check',
    kurzbeschreibung: 'Validierungstest',
    version: '0.3.0',
    sdkVersion: '3.0',
    minCoreVersion: '0.3.0',
    catalogCategory: 'tools',
    icon: 'puzzle',
    permissions: ['db:plugin-schema'],
    navigation: {
      surface: 'app',
      scopes: ['space'],
      section: 'tools',
    },
  };

  const invalidCases = [
    {
      label: 'sdkVersion 2.0',
      manifest: { ...baseValidManifest, sdkVersion: '2.0', catalogCategory: 'dev' },
      expectedCode: 'INCOMPATIBLE_SDK',
      expectedPattern: /sdkVersion "3\.0"/,
    },
    {
      label: 'ungültige catalogCategory',
      manifest: { ...baseValidManifest, catalogCategory: 'unknown-cat' },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /catalogCategory/,
    },
    {
      label: 'Legacy-Scope team',
      manifest: {
        ...baseValidManifest,
        catalogCategory: 'dev',
        navigation: { surface: 'app', scopes: ['team'], section: 'tools' },
      },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /user \| space \| global/,
    },
    {
      label: 'App-Surface ohne navigation.section',
      manifest: {
        ...baseValidManifest,
        catalogCategory: 'dev',
        navigation: { surface: 'app', scopes: ['space'] },
      },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /navigation\.section/,
    },
    {
      label: 'Legacy-v2-Permission storage:team-rw',
      manifest: {
        ...baseValidManifest,
        catalogCategory: 'dev',
        permissions: ['db:plugin-schema', 'storage:team-rw'],
      },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /storage:space-rw/,
    },
    {
      label: 'Legacy-v2-Settings-Target club',
      manifest: {
        ...baseValidManifest,
        catalogCategory: 'dev',
        navigation: {
          surface: 'app',
          scopes: ['space'],
          section: 'tools',
          settingsPanels: [
            { id: 'cfg', target: 'club', group: 'Allgemein', label: 'Konfig', routeSegment: 'cfg' },
          ],
        },
      },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /account \| space \| system/,
    },
    {
      label: 'Mehr als 3 sidebarGroups',
      manifest: {
        ...baseValidManifest,
        catalogCategory: 'dev',
        navigation: {
          surface: 'app',
          scopes: ['space'],
          section: 'tools',
          sidebarGroups: [
            { id: 'g1', label: 'G1', items: [] },
            { id: 'g2', label: 'G2', items: [] },
            { id: 'g3', label: 'G3', items: [] },
            { id: 'g4', label: 'G4', items: [] },
          ],
        },
      },
      expectedCode: 'INVALID_MANIFEST',
      expectedPattern: /Maximal 3 Sidebar-Gruppen/,
    },
  ];

  try {
    for (const tc of invalidCases) {
      const db = createMockDb();
      let npmRan = false;
      const plugin = serverMod.createDevGitToolsBackendPlugin({
        env: { ALLOW_DEV_PLUGINS: 'true', PLUGIN_INSTALL_DIR: tmpBase },
        execRunner: async (command, args) => {
          if (command === 'git' && args[0] === 'clone') {
            const targetDir = args[args.length - 1];
            await fs.mkdir(targetDir, { recursive: true });
            await fs.writeFile(
              path.join(targetDir, 'plugin.json'),
              JSON.stringify(tc.manifest),
              'utf8'
            );
            return { stdout: '', stderr: '' };
          }
          if (command === 'npm') {
            npmRan = true;
          }
          throw new Error(`Unerwarteter Aufruf nach Manifest-Fehler: ${command}`);
        },
      });

      const ctx = createTestContext({ db });
      const res = await plugin.handleRequest(
        {
          method: 'POST',
          path: '/workspaces/clone',
          scope: 'system',
          params: {},
          query: {},
          body: {
            repoUrl: 'https://github.com/moritztw/SidelineOS-strict-check',
            branch: 'main',
          },
        },
        ctx
      );

      assert.equal(res.status, 422, `Fall "${tc.label}" muss mit 422 abbrechen`);
      assert.equal(res.body.code, tc.expectedCode, `Fall "${tc.label}" falscher Code`);
      assert.match(res.body.fehler, tc.expectedPattern, `Fall "${tc.label}" falsche Meldung`);
      assert.equal(npmRan, false, `Fall "${tc.label}" darf kein npm starten`);
    }
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

