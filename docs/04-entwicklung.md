---
title: "Entwicklung"
description: "Lokales Setup, Architektur, Datenbankschema, System-API-Endpunkte, strikte SDK-v3.0-Validierung sowie Build- und Release-Prozess."
section: entwicklung
order: 40
pluginId: "dev-git-tools"
category: "dev"
audience:
  - developer
---

# Entwicklung – Dev Git-Build-Tools

Diese Dokumentation beschreibt die technische Architektur, die lokale Entwicklungsumgebung, das Datenmodell, die System-API sowie den Build- und Release-Workflow von `SidelineOS-dev-git-tools`.

## 1. Lokales Setup

Voraussetzungen: **Node.js `>= 20`**, **`npm`** und **`git`**.

```bash
npm install
npm run dev      # Interaktive Standalone-Vorschau (Core-Sandbox unter Port 3000)
npm run lint     # TypeScript-Typprüfung (tsc --noEmit)
npm test         # Baut dist/* und führt die Node-Test-Suite aus
npm run build    # Erzeugt dist/client.js, dist/client.css und dist/server.mjs
npm run pack:plugin # Erzeugt release-fertiges build-release/dev-git-tools.tar.gz
```

Die Standalone-Vorschau (`src/dev/PreviewApp.tsx` + `src/dev/inMemoryRuntime.ts`) simuliert die Core-System-Administration inklusive schaltbarem Security-Gate (`ALLOW_DEV_PLUGINS`, `dev:git-install`, `core:plugins-manage`) und simuliertem Build-Fehlerpfad.

## 2. Architektur & Verzeichnisstruktur

```text
├── plugin.json                        # SDK-v3.0-Plugin-Manifest (Single Source of Truth)
├── migrations/
│   └── 001_dev_git_tools_schema.sql   # PostgreSQL-Schema plugin_dev_git_tools
├── scripts/
│   ├── build.mjs                      # Dual-Build (Vite Frontend + esbuild Standalone-Server)
│   └── pack.mjs                       # Deterministischer USTAR-.tar.gz-Release-Packer
├── src/
│   ├── manifest.ts                    # Typisierte Manifest-Definition (SDK 3.0)
│   ├── client.tsx                     # Frontend-Einstiegspunkt (SettingsPanel)
│   ├── server.ts                      # Backend-Einstiegspunkt (ohne Runtime-SDK-Import!)
│   ├── components/
│   │   ├── DevGitToolsPanel.tsx       # System-Admin-UI unter /admin/system/dev-tools
│   │   └── BuildLogViewer.tsx         # Monospace-Log-Viewer mit Historie & Copy-Funktion
│   ├── services/
│   │   ├── gitSecurity.ts             # Security-Gate, SSRF-/URL-/Branch-Prüfung, Env-Isolation
│   │   ├── buildPipeline.ts           # Clone/Pull/Install/Build/Pack/Core-Reload-Pipeline
│   │   ├── tarPacker.ts               # Strikte SDK-v3.0-Validierung & In-Memory-USTAR-Packer
│   │   └── workspaceStore.ts          # PostgreSQL-Zugriffe für workspaces & build_runs
│   ├── dev/                           # Standalone-Sandbox & SDK-Shim für lokale Vorschau
│   └── types/devGit.ts                # Geteilte DTOs und Status-Typen
└── tests/
    └── plugin.test.mjs                # Integrations- & Sicherheits-Tests gegen dist/server.mjs
```

### Besonderheit des Server-Bundles (`dist/server.mjs`)

`SidelineOS-core` lädt `dist/server.mjs` dynamisch aus dem isolierten `PLUGIN_DATA_DIR` ohne Zugriff auf das Plugin-eigene `node_modules/`. Deshalb darf `src/server.ts` **keine Runtime-Imports** aus `@sidelineos/plugin-sdk` enthalten — ausschließlich `import type`. Alle Node-Builtins bleiben extern (`node:*`), der restliche Plugin-Code wird mit `esbuild` zu einer autarken ESM-Datei gebündelt.

## 3. Datenbankschema (`plugin_dev_git_tools`)

Definiert in `migrations/001_dev_git_tools_schema.sql` (unverändert kompatibel zwischen `0.2.x` und `0.3.0`):

- **`workspaces`**
  - `plugin_id TEXT PRIMARY KEY`
  - `repo_url`, `branch`, `workspace_dir`
  - `last_commit_hash`, `last_commit_subject`, `last_built_version`
  - `last_status` (`IDLE | RUNNING | SUCCESS | FAILED`), `last_build_log`, `last_error`, `last_duration_ms`, `last_built_at`
  - `created_by`, `created_at`, `updated_at`
- **`build_runs`**
  - `id BIGSERIAL PRIMARY KEY`
  - `plugin_id TEXT NOT NULL REFERENCES workspaces(plugin_id) ON DELETE CASCADE`
  - `action` (`CLONE_BUILD | PULL_REBUILD`), `branch`, `commit_hash`, `built_version`, `status`, `duration_ms`, `log_output`, `error_message`, `triggered_by`, `created_at`
  - Index `idx_dev_git_build_runs_plugin_created` auf `(plugin_id, created_at DESC)`

## 4. System-API-Endpunkte

Alle Endpunkte werden vom Core unter dem System-Scope-Präfix `/api/v3/plugins/dev-git-tools/system` bereitgestellt und über `handleRequest(req, ctx)` verarbeitet:

| Methode | Pfad | Zweck | Sicherheitsanforderung |
|---|---|---|---|
| `GET` | `/status` | Liefert aktuellen Security-Gate-Status (`allowDevPlugins`, Capabilities, `workspacesRoot`, `allowedHosts`). | Sysadmin |
| `GET` | `/workspaces` | Listet alle Dev-Workspaces inkl. angereichertem Live-Status aus `ctx.coreAdmin.plugins.listInstalled()`. | Sysadmin |
| `POST` | `/workspaces/clone` | Klont Repository (`repoUrl`, `branch`, optional `autoEnable`), validiert Manifest, baut, paketiert und installiert im Core. | Sysadmin + Security-Gate |
| `POST` | `/workspaces/:pluginId/rebuild` | Führt `git pull --ff-only` (optional neuer `branch`), Rebuild und atomaren Core-Hot-Reload aus. | Sysadmin + Security-Gate |
| `GET` | `/workspaces/:pluginId/runs` | Lädt die letzten Build-Läufe (`?limit=1..50`, Standard `15`). | Sysadmin |
| `DELETE` | `/workspaces/:pluginId` | Löscht Workspace-Verzeichnis auf dem Host sowie den DB-Eintrag samt Build-Historie. | Sysadmin + Security-Gate |

## 5. Strikte SDK-v3.0-Manifest-Validierung

`validateBuiltPluginManifest()` in `src/services/tarPacker.ts` prüft jedes geklonte `plugin.json` noch **vor** `npm install` sowie erneut vor der Archivierung:

- `id` gültige Plugin-ID (`^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$`)
- `name` und `version` nicht leer
- `sdkVersion === "3.0"` (sonst Abbruch mit `INCOMPATIBLE_SDK`)
- `catalogCategory` aus `core | dev | tactics | creation | organisation | community | data`
- `permissions` als Array ohne veraltete v2-Permissions (`storage:team-rw`, `storage:club-rw`, `ui:club-panel` werden mit Migrationshinweis abgewiesen)
- `navigation.surface` aus `app | headless | system`
- `navigation.scopes` ausschließlich aus `user | space | global` (kein `club` oder `team`)
- `navigation.section` verpflichtend für `surface: "app"` (`overview | organisation | tactics | creation | members | community | tools`)
- Maximal 3 `navigation.sidebarGroups`
- `navigation.settingsPanels[].target` ausschließlich aus `account | space | system`

## 6. Build-, Release- & Doku-Sync-Workflows

- **Release-Workflow (`.github/workflows/release.yml`):** Baut bei Tag-Push (`v*`) das deterministische Release-Archiv `dev-git-tools.tar.gz` inklusive SHA-256-Prüfsumme.
- **Docs-as-Code-Sync (`.github/workflows/sync-docs.yml`):** Spiegelt bei Änderungen an `docs/**`, `README.md`, `plugin.json` oder `package.json` auf `main` oder `dev` (sowie manuell via `workflow_dispatch`) die Dokumentation plus automatisch generierter `meta.json` per `rsync -a --delete` in `moritztw/SidelineOS` unter `content/dev-git-tools/`. Erfordert das Repository-Secret `DOCS_SYNC_TOKEN` mit `Contents: Read and write` auf `moritztw/SidelineOS`.
