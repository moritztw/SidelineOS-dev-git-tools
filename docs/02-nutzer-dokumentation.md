---
title: "Nutzer Dokumentation"
description: "Schritt-für-Schritt-Anleitung für das Klonen, Bauen, Aktualisieren und Prüfen von Entwickler-Plugins über die SidelineOS-Oberfläche."
section: nutzer
order: 20
pluginId: "dev-git-tools"
category: "dev"
audience:
  - admin
  - developer
---

# Nutzer Dokumentation – Git-Plugin & Reload

Diese Anleitung beschreibt die tägliche Arbeit mit den **Dev Git-Build-Tools** in der SidelineOS-Oberfläche. Sie richtet sich an System-Administratoren und Plugin-Entwickler auf lokalen oder Staging-Instanzen.

## 1. Bereich öffnen

1. Melde dich mit einem **System-Admin-Konto** in SidelineOS an.
2. Öffne die **System-Administration** und wähle im Bereich **Entwicklung** den Eintrag **Git-Plugin & Reload** (direkte URL: `/admin/system/dev-tools`).
3. Prüfe oben im Statusbereich, ob die Sicherheitsfreigaben aktiv sind:
   - Server-Flag `ALLOW_DEV_PLUGINS=true`
   - Freigegebene Berechtigungen `dev:git-install` und `core:plugins-manage`

> Sind eine oder mehrere Freigaben nicht aktiv, zeigt die Oberfläche einen deutlichen Hinweis. Neue Builds sind in diesem Zustand gesperrt, bis ein Administrator die Freigabe aktiviert (siehe [03 – Administration](03-administration.md)).

## 2. Neues Plugin aus Git klonen und bauen

1. Gib im Formular **Aus Git klonen & bauen** die **`https://`-Repository-URL** des Plugins ein (z. B. `https://github.com/moritztw/SidelineOS-playbook`).
2. Trage den gewünschten **Branch-Namen** ein (Standard: `main`, häufig `dev` oder ein Feature-Branch).
3. Optional: Aktiviere **Nach Build global aktivieren**, wenn das Plugin direkt im Core eingeschaltet werden soll.
4. Klicke auf **Klonen, bauen & laden**.

Während des Vorgangs durchläuft das Plugin automatisch sechs Schritte:
1. Repository flach klonen (`--depth 1`)
2. `plugin.json` strikt auf **SDK v3.0** prüfen
3. Abhängigkeiten installieren (`npm ci` oder `npm install`)
4. Plugin-Bundle bauen (`npm run build`)
5. Fertiges `.tar.gz`-Archiv im Arbeitsspeicher paketieren
6. Atomar im Core installieren und neu laden

Sobald der Durchlauf abgeschlossen ist, erscheint das Plugin in der Workspace-Liste mit Commit-Hash, gebauter Version und aktuellem Core-Status.

## 3. Änderungen nachziehen (Pull & Rebuild)

Nachdem du neue Commits auf deinen Git-Branch gepusht hast:

1. Suche das Plugin in der Liste der verwalteten **Dev-Workspaces**.
2. Klicke auf **Pull & Rebuild** (optional kannst du vorher auf einen anderen Branch wechseln).
3. Das Plugin holt die neuesten Commits per Fast-Forward-Pull, baut neu und lädt Frontend sowie Backend im Core live neu.

**Schutz bei Build-Fehlern:** Bricht der Typ-Check, der Build oder das Laden im Core ab, bleibt die zuvor erfolgreich laufende Version im Core unverändert aktiv. Der Workspace zeigt den Status **Fehlgeschlagen** und öffnet die vollständige Fehlerausgabe.

## 4. Build-Logs prüfen und kopieren

- Wähle einen Workspace aus oder öffne den **Log-Bereich**, um die vollständige Konsolenausgabe (`stdout` und `stderr`) mit Zeitstempeln zu lesen.
- Über die **Build-Historie** kannst du frühere Durchläufe (Klonen oder Rebuild) desselben Plugins vergleichen.
- Mit **Log kopieren** übernimmst du die Ausgabe direkt in die Zwischenablage (z. B. für Fehlerberichte oder GitHub Issues).

## 5. Workspace entfernen

Klicke bei einem nicht mehr benötigten Eintrag auf **Workspace entfernen**, um das geklonte Arbeitsverzeichnis auf dem Server und den zugehörigen Eintrag in der Dev-Liste sauber zu löschen. Eine bereits im Core installierte Plugin-Version wird dabei nicht automatisch deinstalliert und kann bei Bedarf regulär in der Plugin-Verwaltung entfernt werden.

## Häufige Fragen (FAQ)

### Warum lehnt ein Build mein Plugin schon vor `npm install` ab?
Ab Version `0.3.0` prüft `dev-git-tools` jedes geklonte Repository strikt gegen **SDK v3.0**. Häufige Ursachen sind:
- `sdkVersion` steht noch auf `"2.0"` statt `"3.0"`.
- Das Pflichtfeld `catalogCategory` fehlt in `plugin.json`.
- Veraltete Scopes (`club`, `team`) oder Permissions (`storage:team-rw`, `storage:club-rw`, `ui:club-panel`) werden noch verwendet.
- Ein App-Plugin (`surface: "app"`) hat keine `navigation.section` definiert.

### Warum funktioniert `git pull` nicht, wenn ich einen Force-Push gemacht habe?
Aus Sicherheitsgründen nutzt das Plugin ausschließlich `git pull --ff-only`. Entferne bei umgeschriebener Git-Historie kurz den Workspace und klone den Branch sauber neu.

### Kann ich dieses Plugin auf unserem produktiven Vereinsserver installieren?
Davon wird ausdrücklich abgeraten. Das Plugin führt beliebigen Build-Code aus geklonten Repositories aus. Nutze im Produktivbetrieb ausschließlich den **Plugin-Store** mit geprüften Release-Archiven.
