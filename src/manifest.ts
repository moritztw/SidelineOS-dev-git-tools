import type { PluginManifest } from '@sidelineos/plugin-sdk';

export const manifest: PluginManifest = {
  id: 'dev-git-tools',
  name: 'Dev Git-Build-Tools',
  kurzbeschreibung:
    'Klont, baut und aktualisiert Plugins direkt aus Git-Branches (nur Entwicklung).',
  version: '1.0.0',
  sdkVersion: '2.0',
  minCoreVersion: '0.2.0',
  author: 'moritztw',
  repositoryUrl: 'https://github.com/moritztw/SidelineOS-dev-git-tools',
  icon: 'git-branch',
  permissions: [
    'db:plugin-schema',
    'ui:system-panel',
    'dev:git-install',
    'core:plugins-manage',
  ],
  navigation: {
    surface: 'system',
    scopes: ['global'],
    settingsPanels: [
      {
        id: 'dev-git',
        target: 'system',
        group: 'Entwicklung',
        label: 'Git-Build & Reload',
        routeSegment: 'dev-tools',
      },
    ],
  },
};
