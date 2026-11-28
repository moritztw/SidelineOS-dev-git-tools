import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';

export interface DevGitDictionary {
  pageTitle: string;
  pageSubtitle: string;
  refresh: string;
  devOnlyTitle: string;
  devOnlyBody: string;
  gateAllowDevLabel: string;
  gateDevCapabilityLabel: string;
  gateCorePluginsLabel: string;
  gateReady: string;
  gateLocked: string;
  gateLockedBannerTitle: string;
  gateLockedBannerBody: string;
  formSectionTitle: string;
  formSectionSubtitle: string;
  repoUrlLabel: string;
  repoUrlPlaceholder: string;
  repoUrlHint: string;
  branchLabel: string;
  branchPlaceholder: string;
  autoEnableLabel: string;
  cloneSubmit: string;
  cloneRunning: string;
  workspacesTitle: string;
  workspacesSearchPlaceholder: string;
  workspacesCount: (count: number) => string;
  colPlugin: string;
  colBranch: string;
  colCommit: string;
  colStatus: string;
  colActions: string;
  pullRebuild: string;
  pullRebuilding: string;
  showBuildLog: string;
  hideBuildLog: string;
  removeWorkspace: string;
  confirmRemove: string;
  cancel: string;
  emptyTitle: string;
  emptyBody: string;
  emptyFilterTitle: string;
  emptyFilterBody: string;
  statusSuccess: string;
  statusFailed: string;
  statusBuilding: string;
  statusIdle: string;
  coreActive: string;
  coreInstalledDisabled: string;
  coreNotInstalled: string;
  logTitle: string;
  logEmpty: string;
  logCopy: string;
  logCopied: string;
  logRunsHistory: string;
  logLatestRun: string;
  logWorkspacePath: string;
  logDuration: string;
  logTriggeredBy: string;
  actionCloneBuild: string;
  actionPullRebuild: string;
  buildSuccessNotice: (pluginId: string, version: string, durationSec: string) => string;
  buildFailedNotice: (step: string | undefined, message: string) => string;
  workspaceRemovedNotice: (pluginId: string) => string;
  clientHttpsError: string;
  clientBranchError: string;
  loadErrorTitle: string;
  retry: string;
}

const DE: DevGitDictionary = {
  pageTitle: 'Git-Build & Reload',
  pageSubtitle:
    'Klont, baut und paketiert Plugins isoliert aus Git-Branches und übergibt sie atomar per Archiv-Buffer an SidelineOS-Core.',
  refresh: 'Aktualisieren',
  devOnlyTitle: 'Nur für lokale Entwicklung / Staging',
  devOnlyBody:
    'Dieses Plugin führt isolierte git- und npm-Build-Pipelines auf dem Host aus. Produktive SidelineOS-Instanzen installieren dieses Plugin nicht.',
  gateAllowDevLabel: 'Server-Flag ALLOW_DEV_PLUGINS=true',
  gateDevCapabilityLabel: 'Capability dev:git-install',
  gateCorePluginsLabel: 'Capability core:plugins-manage',
  gateReady: 'Freigegeben',
  gateLocked: 'Gesperrt',
  gateLockedBannerTitle: 'Doppelte Sicherheitsabsicherung aktiv',
  gateLockedBannerBody:
    'Klonen, Bauen und Live-Reload sind erst verfügbar, wenn ALLOW_DEV_PLUGINS=true auf dem Server gesetzt ist und ein Sysadmin sowohl dev:git-install als auch core:plugins-manage im Core-Notfall-Admin freigegeben hat.',
  formSectionTitle: 'Plugin aus Git-Branch klonen & bauen',
  formSectionSubtitle:
    'Ausführung ohne Shell (execFile), deterministisches .tar.gz im Arbeitsspeicher und atomare Übergabe an den Core.',
  repoUrlLabel: 'Git-Repository-URL',
  repoUrlPlaceholder: 'https://github.com/moritztw/SidelineOS-templateplugin',
  repoUrlHint: 'Nur https://-URLs ohne Zugangsdaten; lokale/private Netze sind blockiert.',
  branchLabel: 'Branch',
  branchPlaceholder: 'dev',
  autoEnableLabel: 'Plugin nach erfolgreichem Build global aktivieren',
  cloneSubmit: 'Klonen, bauen & laden',
  cloneRunning: 'Klont & baut…',
  workspacesTitle: 'Verknüpfte Dev-Workspaces',
  workspacesSearchPlaceholder: 'Nach Plugin-ID, Branch oder Commit filtern…',
  workspacesCount: (count) => (count === 1 ? '1 Workspace' : `${count} Workspaces`),
  colPlugin: 'Plugin & Repository',
  colBranch: 'Branch',
  colCommit: 'Commit',
  colStatus: 'Letzter Build',
  colActions: 'Aktionen',
  pullRebuild: 'Git Pull & Rebuild',
  pullRebuilding: 'Baut neu…',
  showBuildLog: 'Build-Log',
  hideBuildLog: 'Log schließen',
  removeWorkspace: 'Entfernen',
  confirmRemove: 'Löschen bestätigen',
  cancel: 'Abbrechen',
  emptyTitle: 'Noch keine Dev-Workspaces verknüpft',
  emptyBody:
    'Gib oben eine https://-Git-Repository-URL und einen Branch an, um dein erstes SidelineOS-Plugin zu klonen, zu bauen und live in den Core zu laden.',
  emptyFilterTitle: 'Keine passenden Workspaces',
  emptyFilterBody: 'Passe den Suchbegriff an, um verknüpfte Dev-Workspaces anzuzeigen.',
  statusSuccess: 'Erfolgreich',
  statusFailed: 'Fehlgeschlagen',
  statusBuilding: 'Läuft',
  statusIdle: 'Bereit',
  coreActive: 'Im Core aktiv',
  coreInstalledDisabled: 'Installiert (inaktiv)',
  coreNotInstalled: 'Nicht im Core geladen',
  logTitle: 'Build-Ausgabe',
  logEmpty: 'Für diesen Workspace liegt noch keine Build-Ausgabe vor.',
  logCopy: 'Log kopieren',
  logCopied: 'Kopiert',
  logRunsHistory: 'Letzte Durchläufe',
  logLatestRun: 'Aktuell',
  logWorkspacePath: 'Arbeitsordner',
  logDuration: 'Dauer',
  logTriggeredBy: 'Ausgelöst von',
  actionCloneBuild: 'Clone & Build',
  actionPullRebuild: 'Pull & Rebuild',
  buildSuccessNotice: (pluginId, version, durationSec) =>
    `${pluginId}@${version} erfolgreich gebaut und atomar in den Core geladen (${durationSec} s).`,
  buildFailedNotice: (step, message) =>
    step ? `Build fehlgeschlagen in Schritt „${step}“: ${message}` : `Build fehlgeschlagen: ${message}`,
  workspaceRemovedNotice: (pluginId) => `Dev-Workspace „${pluginId}“ wurde entfernt.`,
  clientHttpsError: 'Bitte eine gültige https://-Repository-URL angeben.',
  clientBranchError: 'Bitte einen gültigen Branch-Namen angeben (ohne Leerzeichen oder führendes „-“).',
  loadErrorTitle: 'Workspaces konnten nicht geladen werden',
  retry: 'Erneut versuchen',
};

const EN: DevGitDictionary = {
  pageTitle: 'Git Build & Reload',
  pageSubtitle:
    'Clones, builds, and packages plugins in isolation from Git branches and hands them atomically to SidelineOS Core.',
  refresh: 'Refresh',
  devOnlyTitle: 'Local Development / Staging Only',
  devOnlyBody:
    'This plugin executes isolated git and npm build pipelines on the host. Production SidelineOS instances must not install this plugin.',
  gateAllowDevLabel: 'Server flag ALLOW_DEV_PLUGINS=true',
  gateDevCapabilityLabel: 'Capability dev:git-install',
  gateCorePluginsLabel: 'Capability core:plugins-manage',
  gateReady: 'Approved',
  gateLocked: 'Locked',
  gateLockedBannerTitle: 'Double Security Gate Active',
  gateLockedBannerBody:
    'Cloning, building, and live reload remain blocked until ALLOW_DEV_PLUGINS=true is enabled on the server and a sysadmin approves both dev:git-install and core:plugins-manage in Core Emergency Admin.',
  formSectionTitle: 'Clone & Build Plugin from Git Branch',
  formSectionSubtitle:
    'Shell-free execution (execFile), deterministic in-memory .tar.gz archive, and atomic Core handoff.',
  repoUrlLabel: 'Git Repository URL',
  repoUrlPlaceholder: 'https://github.com/moritztw/SidelineOS-templateplugin',
  repoUrlHint: 'Strict https:// allowlist without embedded credentials; local/private hosts blocked.',
  branchLabel: 'Branch',
  branchPlaceholder: 'dev',
  autoEnableLabel: 'Enable plugin globally after successful build',
  cloneSubmit: 'Clone, Build & Load',
  cloneRunning: 'Cloning & building…',
  workspacesTitle: 'Linked Dev Workspaces',
  workspacesSearchPlaceholder: 'Filter by plugin ID, branch, or commit…',
  workspacesCount: (count) => (count === 1 ? '1 workspace' : `${count} workspaces`),
  colPlugin: 'Plugin & Repository',
  colBranch: 'Branch',
  colCommit: 'Commit',
  colStatus: 'Last Build',
  colActions: 'Actions',
  pullRebuild: 'Git Pull & Rebuild',
  pullRebuilding: 'Rebuilding…',
  showBuildLog: 'Build Log',
  hideBuildLog: 'Hide Log',
  removeWorkspace: 'Remove',
  confirmRemove: 'Confirm delete',
  cancel: 'Cancel',
  emptyTitle: 'No dev workspaces linked yet',
  emptyBody:
    'Enter an https:// Git repository URL and branch above to clone, build, and hot-reload your first SidelineOS plugin.',
  emptyFilterTitle: 'No matching workspaces',
  emptyFilterBody: 'Adjust your search query to see linked dev workspaces.',
  statusSuccess: 'Succeeded',
  statusFailed: 'Failed',
  statusBuilding: 'Building',
  statusIdle: 'Idle',
  coreActive: 'Active in Core',
  coreInstalledDisabled: 'Installed (disabled)',
  coreNotInstalled: 'Not loaded in Core',
  logTitle: 'Build Output',
  logEmpty: 'No build output recorded for this workspace yet.',
  logCopy: 'Copy log',
  logCopied: 'Copied',
  logRunsHistory: 'Recent runs',
  logLatestRun: 'Latest',
  logWorkspacePath: 'Workspace directory',
  logDuration: 'Duration',
  logTriggeredBy: 'Triggered by',
  actionCloneBuild: 'Clone & Build',
  actionPullRebuild: 'Pull & Rebuild',
  buildSuccessNotice: (pluginId, version, durationSec) =>
    `${pluginId}@${version} built and atomically loaded into Core (${durationSec}s).`,
  buildFailedNotice: (step, message) =>
    step ? `Build failed at step "${step}": ${message}` : `Build failed: ${message}`,
  workspaceRemovedNotice: (pluginId) => `Dev workspace "${pluginId}" removed.`,
  clientHttpsError: 'Please provide a valid https:// repository URL.',
  clientBranchError: 'Please enter a valid branch name (no spaces or leading "-").',
  loadErrorTitle: 'Could not load workspaces',
  retry: 'Retry',
};

export function getDevGitDictionary(locale: UnterstuetzteSprache): DevGitDictionary {
  return locale === 'en' ? EN : DE;
}
