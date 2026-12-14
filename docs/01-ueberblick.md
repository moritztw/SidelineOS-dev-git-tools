---
title: "Überblick"
description: "System-Entwicklerplugin zum Klonen, Bauen, Validieren und Live-Nachladen von SidelineOS-Plugins direkt aus Git-Repositories."
section: ueberblick
order: 10
pluginId: "dev-git-tools"
category: "dev"
audience:
  - admin
  - developer
---

# Überblick – Dev Git-Build-Tools (`dev-git-tools`)

> **Wichtiger Betriebshinweis:** Dieses Plugin führt `git` und `npm`-Build-Skripte auf dem Host aus und ist ausschließlich für **lokale Entwicklungs- und Staging-Instanzen** gedacht — niemals für produktive Vereins- oder Verbands-Server.

**Dev Git-Build-Tools** ist ein optionales SidelineOS-Systemplugin (`surface: "system"`), das Plugin-Entwicklerinnen, Entwicklern und System-Administratoren einen schnellen Entwicklungszyklus direkt aus Git-Branches ermöglicht — ohne manuelles Erstellen von GitHub-Releases oder händisches Hochladen von `.tar.gz`-Archiven.

## Kernfunktionen

- **Git-Klon & Erstbau:** Klont ein öffentliches `https://`-Git-Repository (beliebiger Branch) in einen isolierten Workspace unter `<PLUGIN_INSTALL_DIR>/_dev_workspaces/<pluginId>`.
- **Strikte SDK-v3.0-Validierung:** Prüft `plugin.json` noch **vor** `npm install` und `npm run build` strikt gegen den SDK-v3.0-Vertrag (`sdkVersion: "3.0"`, gültige `catalogCategory`, `user | space | global`-Scopes, Pflicht-`navigation.section` für App-Plugins, keine veralteten v2-Permissions).
- **Deterministische In-Memory-Paketierung:** Erzeugt nach erfolgreichem Build ein deterministisches USTAR-`.tar.gz`-Archiv im Arbeitsspeicher und übergibt es atomar an `ctx.coreAdmin.plugins.installArchiveBuffer(...)`.
- **1-Klick Pull & Rebuild:** Aktualisiert bestehende Workspaces per `git pull --ff-only`, baut neu und führt im Core einen Live-Hot-Reload aus. Schlägt ein Schritt fehl, bleibt der laufende Core-Stand unberührt.
- **Nachvollziehbare Build-Historie:** Speichert die letzten Build-Läufe inklusive vollständiger Log-Ausgabe, Commit-Hash, Dauer und Status im eigenen PostgreSQL-Schema `plugin_dev_git_tools`.

## Abgrenzung zu anderen Systemplugins

| Plugin | Einsatzbereich | Quelle | Produktionsgeeignet |
|---|---|---|---|
| **Plugin-Store (`plugin-store`)** | Reguläre Installation & Updates | Signierte Releases aus dem offiziellen Katalog oder `.tar.gz`-Dateien | Ja |
| **Dev Git-Build-Tools (`dev-git-tools`)** | Aktive Plugin-Entwicklung & Staging-Tests | Beliebige `https://`-Git-Branches mit Live-Build auf dem Server | **Nein** |

## Unterstützte Scopes & Einbindung

- **Surface:** `system` (kein App-Tab im regulären Space-Workspace)
- **Scopes:** `global` (ausschließlich System-Administration)
- **Route im Core:** `/admin/system/dev-tools` unter **System-Administration → Entwicklung → Git-Plugin & Reload**
- **Berechtigte Personen:** Ausschließlich System-Administratoren (`istSysadmin === true`)

## Voraussetzungen

- `SidelineOS-core` in Version **`>= 0.3.0`** (SDK **`v3.0`**)
- Server-Umgebungsvariable **`ALLOW_DEV_PLUGINS=true`**
- Im Core-Notfall-Admin explizit freigegebene privilegierte Capabilities:
  - `dev:git-install`
  - `core:plugins-manage`
- Installiertes `git` und `npm` (Node.js `>= 20`) im `PATH` des Core-Hosts
