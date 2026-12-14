<p align="center">
  <img src="docs/assets/sidelineos-logo.svg" alt="SidelineOS Logo" width="140" />
</p>

# SidelineOS – Dev Git-Build-Tools

> Teil des **[SidelineOS-Ökosystems](https://github.com/moritztw/SidelineOS)** · Kategorie: **`dev`** · SDK: **`v3.0`**

Optionales System-Entwicklerplugin für lokale und Staging-Instanzen von SidelineOS, mit dem Plugins direkt aus öffentlichen `https://`-Git-Repositories geklont, strikt gegen SDK v3.0 validiert, auf dem Host gebaut und per atomarem Live-Reload im Core geladen werden. Es beschleunigt die Plugin-Entwicklung ohne manuelles Release-Packaging und bleibt durch ein doppeltes Sicherheits-Gate vollständig vom Produktivbetrieb getrennt.

---

## Zielgruppen

- **Trainer & Spieler:** Nicht direkt relevant (reines System-Entwicklerwerkzeug für Test- und Staging-Instanzen; kein App-Tab im regulären Workspace).
- **Space- & Vereins-Admins:** Profitieren indirekt von schnelleren Tests neuer Vereins- und Team-Plugins in isolierten Staging-Umgebungen.
- **System-Admins / Entwickler:** Klonen, bauen, prüfen und aktualisieren SidelineOS-Plugins per 1-Klick-Workflow (`Pull & Rebuild`) inklusive vollständiger Build-Logs und automatischer SDK-v3.0-Validierung.

## Abhängigkeiten & Schnittstellen

### Abhängigkeiten
| Abhängigkeit | Version / Typ | Pflicht | Beschreibung |
|---|---|---|---|
| `SidelineOS-core` | `>= 0.3.0` | Ja | Basis-Laufzeit, Unified Space Model & System-Plugin-Host |
| `@sidelineos/plugin-sdk` | `^3.0.0` | Ja | SDK-v3.0-Vertrag (Manifest-, UI- & Backend-Typen) |
| Host-Werkzeuge (`git`, `npm`) | Node.js `>= 20` | Ja | Ausgeführt über isoliertes `execFile` ohne Shell |

### Bereitgestellte Endpunkte & Erweiterungspunkte (Ausgehend)
| Typ | Pfad / Slot / URI | Beschreibung |
|---|---|---|
| API (`system`) | `/api/v3/plugins/dev-git-tools/system/status` | Status des Security-Gates (`ALLOW_DEV_PLUGINS` & Capabilities) |
| API (`system`) | `/api/v3/plugins/dev-git-tools/system/workspaces` | Liste aller verwalteten Dev-Workspaces inkl. Live-Core-Status |
| API (`system`) | `/api/v3/plugins/dev-git-tools/system/workspaces/clone` | Klonen, SDK-v3.0-Validierung, Build, In-Memory-`.tar.gz` & Core-Install |
| API (`system`) | `/api/v3/plugins/dev-git-tools/system/workspaces/:pluginId/rebuild` | Fast-Forward-Pull, Rebuild & atomarer Live-Hot-Reload |
| API (`system`) | `/api/v3/plugins/dev-git-tools/system/workspaces/:pluginId/runs` | Abruf der letzten Build-Durchläufe und Logs |
| Settings-Panel | `/admin/system/dev-tools` (`dev-git`) | System-Admin-Oberfläche unter *Entwicklung → Git-Plugin & Reload* |

### Genutzte Core- & Plugin-Schnittstellen (Eingehend)
| Capability / Hook | Pflicht | Zweck |
|---|---|---|
| `db:plugin-schema` | Ja | Isoliertes Schema `plugin_dev_git_tools` (`workspaces`, `build_runs`) |
| `ui:system-panel` | Ja | Einbindung als System-Einstellungspanel im Core |
| `dev:git-install` | Ja (Privilegiert) | Explizite Core-Freigabe zum Klonen und Bauen aus Git-Repositories |
| `core:plugins-manage` | Ja (Privilegiert) | Atomare Übergabe gebauter Archive via `ctx.coreAdmin.plugins.installArchiveBuffer(...)` |

## Schnellstart

```bash
npm install
npm run lint
npm test
npm run build
```

## Dokumentation

Die vollständige Dokumentation liegt direkt in diesem Repository unter [`docs/`](docs/):

1. [01 – Überblick](docs/01-ueberblick.md)
2. [02 – Nutzer Dokumentation](docs/02-nutzer-dokumentation.md)
3. [03 – Administration](docs/03-administration.md)
4. [04 – Entwicklung](docs/04-entwicklung.md)

## Transparenzhinweis zur Entwicklung

Dieses Repository wurde maßgeblich mit Unterstützung von KI-Werkzeugen entworfen und entwickelt. Der Quellcode wurde bisher nicht vollständig manuell Zeile für Zeile durch Menschen auditiert. Bitte prüfe sicherheitskritische Konfigurationen vor dem produktiven Einsatz und melde Fehler oder Sicherheitslücken gerne als GitHub Issue.

## Lizenz

Veröffentlicht unter der **GNU Affero General Public License v3.0 (AGPL-3.0)** – siehe [`LICENSE`](LICENSE).
