---
title: "Administration"
description: "Installation, doppelte Sicherheitsabsicherung, Host-Konfiguration, Dateisystem-Isolation und Upgrade-Hinweise für System-Administratoren."
section: administration
order: 30
pluginId: "dev-git-tools"
category: "dev"
audience:
  - admin
---

# Administration – Dev Git-Build-Tools

Dieses Dokument richtet sich an System-Administratoren, die `dev-git-tools` auf einer **lokalen Entwicklungs- oder Staging-Instanz** von SidelineOS betreiben.

> **Sicherheitswarnung:** Aktiviere `ALLOW_DEV_PLUGINS=true` und dieses Plugin **niemals** auf Produktivsystemen. Build-Skripte (`npm install` / `npm run build`) führen Code aus dem geklonten Repository mit den Rechten des Core-Prozesses aus.

## 1. Installation & Aktivierung

1. Installiere `dev-git-tools` (`v0.3.0`) über den offiziellen Katalog oder als Release-Archiv `dev-git-tools.tar.gz` im SidelineOS-Core (`>= 0.3.0`).
2. Aktiviere das Plugin **global** (es existiert kein Space-Scope, da das Plugin ausschließlich unter `navigation.scopes: ["global"]` läuft).
3. Führe die unten beschriebene **doppelte Sicherheitsabsicherung** durch.

## 2. Doppelte Sicherheitsabsicherung (Security Gate)

Alle schreibenden Endpunkte (`POST /workspaces/clone`, `POST /workspaces/:pluginId/rebuild`, `DELETE /workspaces/:pluginId`) sind doppelt abgesichert und schlagen mit HTTP `403` fehl, sobald auch nur eine Bedingung fehlt:

1. **System-Admin-Sitzung:** Der aufrufende Benutzer muss `istSysadmin === true` besitzen (`SYSADMIN_REQUIRED`).
2. **Server-Umgebungsvariable:** In der Core-Konfiguration (`.env` / Container-Env / systemd-Unit) muss explizit gesetzt sein:
   ```env
   ALLOW_DEV_PLUGINS=true
   ```
3. **Explizit freigegebene Core-Capabilities:** Im Core-Notfall-Admin müssen beide privilegierten Berechtigungen für `dev-git-tools` freigegeben sein:
   - `dev:git-install`
   - `core:plugins-manage`

## 3. Erforderliche Permissions

| Permission | Typ | Zweck |
|---|---|---|
| `db:plugin-schema` | Standard | Isoliertes PostgreSQL-Schema `plugin_dev_git_tools` für Workspaces und Build-Historie |
| `ui:system-panel` | Standard | System-Administrationspanel unter `/admin/system/dev-tools` |
| `dev:git-install` | Privilegiert | Erlaubnis zum Klonen und Bauen von Git-Repositories |
| `core:plugins-manage` | Privilegiert | Atomare Übergabe des gebauten `.tar.gz`-Buffers an `ctx.coreAdmin.plugins` |

## 4. Konfigurationsvariablen

| Variable | Pflicht | Standard | Beschreibung |
|---|---|---|---|
| `ALLOW_DEV_PLUGINS` | Ja (für Builds) | `false` | Aktiviert die Build-Pipeline auf dem Host. |
| `PLUGIN_INSTALL_DIR` | Nein | `.sidelineos-data/plugins` | Basisverzeichnis; Workspaces werden unter `<PLUGIN_INSTALL_DIR>/_dev_workspaces/<pluginId>` abgelegt. |
| `DEV_GIT_ALLOWED_HOSTS` | Nein | *(leer = alle öffentlichen HTTPS-Hosts)* | Kommagetrennte Host-Allowlist (z. B. `github.com,gitlab.example.org`). Empfohlen für geteilte Staging-Instanzen. |

## 5. Schutzmechanismen & Laufzeit-Isolation

- **Kein Shell-Aufruf:** Alle `git`- und `npm`-Befehle laufen direkt über `execFile` ohne zwischengeschaltete Shell (`shell: false`), kombiniert mit `--`-Argumenttrennern gegen Flag-Injection.
- **URL- & Netzwerk-Schutz:** Nur `https://`-URLs ohne eingebettete Zugangsdaten sind erlaubt. Lokale, private, Loopback-, Link-Local- und Metadaten-Adressen (`localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`, `*.local`, `*.internal`) werden blockiert.
- **Geheimnis-Isolation:** Kindprozesse erhalten eine minimal bereinigte Umgebung (`PATH`, `NODE_ENV`, `GIT_TERMINAL_PROMPT=0` usw.). Core-Geheimnisse wie `SESSION_SECRET` oder `DATABASE_URL` werden niemals weitergegeben.
- **Read-Only-Host-Kompatibilität (systemd / Container):** Alle Schreibpfade für `HOME`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`, `TMPDIR`, `npm_config_cache` und `npm_config_logs_dir` werden automatisch in `<PLUGIN_INSTALL_DIR>/_dev_workspaces/.runtime/` umgeleitet. Dadurch funktionieren Builds auch bei gehärteten Systemen (`ProtectSystem=strict` / Read-Only `/opt/sidelineos-core`).
- **Strikte SDK-v3.0-Prüfung:** Geklonte Repositories mit `sdkVersion !== "3.0"`, fehlender `catalogCategory` oder veralteten v2-Scopes/Permissions werden noch vor `npm install` abgelehnt.
- **Speicher- & Zeitlimits:** Pro Build-Kommando greifen Timeouts (Clone 2 Min., `npm install`/`build` 5 Min.) sowie ein 50-MiB-Archivlimit und ein 128-KiB-Log-Cap.

## 6. Datenschutz (DSGVO) & Datenspeicherung

- Das Plugin verarbeitet **keine Mitglieder-, Spieler- oder Space-Daten**.
- In den Tabellen `workspaces` und `build_runs` werden ausschließlich technische Repository-Metadaten (URL, Branch, Commit-Hash, Build-Logs) sowie der Benutzername des auslösenden System-Admins (`created_by`, `triggered_by`) gespeichert.
- Beim Löschen eines Workspaces werden sowohl das Verzeichnis auf der Festplatte als auch alle zugehörigen Build-Läufe (`ON DELETE CASCADE`) entfernt.

## 7. Backup & Upgrade-Hinweise

- **Backup:** Da Workspaces jederzeit aus Git neu geklont werden können, ist kein Backup von `_dev_workspaces/` erforderlich. Das DB-Schema `plugin_dev_git_tools` enthält lediglich Komfort-Metadaten und Build-Historien.
- **Upgrade von `0.2.x` auf `0.3.0`:** Das Datenbankschema bleibt vollständig kompatibel — es ist keine neue SQL-Migration notwendig. Nach dem Upgrade auf `SidelineOS-core >= 0.3.0` und `dev-git-tools 0.3.0` akzeptiert die Build-Pipeline ausschließlich SDK-v3.0-Repositories.
