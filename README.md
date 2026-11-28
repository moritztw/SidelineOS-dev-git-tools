# SidelineOS-dev-git-tools

Offizielles Entwicklungs-Systemplugin (**SDK v2.0**) für [SidelineOS-core](https://github.com/moritztw/SidelineOS-core) (`>= 0.2.0`), umgesetzt nach dem offiziellen Blueprint [`docs/plugins/sidelineos-dev-git-tools.md`](https://github.com/moritztw/SidelineOS-core/blob/dev/docs/plugins/sidelineos-dev-git-tools.md).

> **Nur für lokale Entwicklung / Staging.** Produktive SidelineOS-Instanzen installieren dieses Plugin nicht.

---

## Überblick

- **Plugin-ID:** `dev-git-tools`
- **Ziel-SDK:** `@sidelineos/plugin-sdk` `2.0` (`minCoreVersion: "0.2.0"`)
- **Admin-Panel:** `/admin/system/dev-tools` (System-Navigation → Gruppe *Entwicklung* → *Git-Build & Reload*)
- **Permissions:** `db:plugin-schema`, `ui:system-panel`, `dev:git-install`, `core:plugins-manage`

## Doppelte Sicherheitsabsicherung

Das Plugin führt Build- und Git-Operationen ausschließlich aus, wenn **beide** Bedingungen erfüllt sind (zusätzlich zur Sysadmin-Rolle und `core:plugins-manage`):

1. Auf dem Server ist explizit `ALLOW_DEV_PLUGINS=true` gesetzt (der Core blockiert sonst bereits beim Start und im Plugin-Gateway die Ausführung).
2. Ein Sysadmin hat die privilegierten Capabilities `dev:git-install` und `core:plugins-manage` im Core-Notfall-Admin ausdrücklich freigegeben.

### Weitere Sicherheitsmaßnahmen

- **Kein Shell-Aufruf:** Alle `git`- und `npm`-Befehle laufen über `child_process.execFile(..., { shell: false })` mit explizitem `--`-Trenner.
- **Strikte `https://`-Allowlist & SSRF-Schutz:** Blockiert `http://`, `file://`, `ssh://`, eingebettete Zugangsdaten sowie lokale, interne, Loopback- und Link-Local-Ziele. Optional lässt sich über `DEV_GIT_ALLOWED_HOSTS` (z. B. `github.com,gitlab.com`) weiter einschränken.
- **Isolierte Kindprozess-Umgebung:** Core-Geheimnisse (`DATABASE_URL`, `SESSION_SECRET`, etc.) werden nicht an `git` oder `npm` weitergegeben.
- **Pfad-Einsperrung:** Workspaces liegen strikt innerhalb von `<PLUGIN_INSTALL_DIR>/_dev_workspaces/<pluginId>`.
- **Atomare Übergabe:** Deterministisches USTAR-`.tar.gz` im Arbeitsspeicher + Manifest-v2.0-Validierung vor `ctx.coreAdmin.plugins.installArchiveBuffer(...)`.

---

## Entwicklung, Tests & Release-Paket

```bash
# Abhängigkeiten installieren
npm install

# Typprüfung
npm run lint

# Plugin-Bundles bauen (dist/client.js, dist/client.css, dist/server.mjs)
npm run build:plugin

# Automatisierte Tests ausführen
npm test

# Deterministisches Release-Archiv bauen (build-release/dev-git-tools.tar.gz + .sha256)
npm run pack:plugin

# Lokale Vorschau der Admin-UI (Port 3000)
npm run dev
```

## GitHub-Release (CI)

Beim Pushen eines Tags `v*` (z. B. `git tag v1.0.0 && git push origin v1.0.0`) baut `.github/workflows/release.yml` automatisch das Plugin, führt `lint` und `test` aus und hängt folgende Artefakte an das GitHub-Release an:

- `dev-git-tools.tar.gz`
- `dev-git-tools.tar.gz.sha256`
- `plugin.json`

## Lizenz

AGPL-3.0-only
