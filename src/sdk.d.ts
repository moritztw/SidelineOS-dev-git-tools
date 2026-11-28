declare module '*.sql' {
  const sqlContent: string;
  export default sqlContent;
}

declare module '@sidelineos/plugin-sdk' {
  import type { ComponentType } from 'react';

  export type UnterstuetzteSprache = 'de' | 'en';
  export type PluginId = string;
  export type ScopeTyp = 'club' | 'team';
  export type ClubRolle = 'CLUB_ADMIN' | 'CLUB_MEMBER';
  export type TeamRolle = 'TEAM_ADMIN' | 'COACH' | 'PLAYER' | 'VIEWER';
  export type TeamStatus = 'ACTIVE' | 'ARCHIVED';

  export interface BenutzerKonto {
    uuid: string;
    benutzername: string;
    vollerName: string;
    email: string;
    istSysadmin: boolean;
    preferredLocale: UnterstuetzteSprache;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface ClubKontext {
    id: string;
    slug: string;
    name: string;
    metadata?: Record<string, unknown>;
  }

  export interface TeamKontext {
    id: string;
    clubId: string;
    slug: string;
    name: string;
    status: TeamStatus;
    akzentFarbe?: string;
    metadata?: Record<string, unknown>;
  }

  export const SIDELINE_SDK_VERSION: '2.0';
  export type PluginSdkVersion = '2.0';

  export type PluginIconName =
    | 'film'
    | 'book-open'
    | 'clipboard-check'
    | 'layers'
    | 'puzzle'
    | 'users'
    | 'hard-drive'
    | 'mail'
    | 'store'
    | 'git-branch'
    | 'shield';

  export type StandardPluginPermission =
    | 'db:plugin-schema'
    | 'storage:team-rw'
    | 'storage:club-rw'
    | 'notifications:send'
    | 'notifications:channel'
    | 'share:public-links'
    | 'theme:presets'
    | 'ui:account-panel'
    | 'ui:club-panel'
    | 'ui:system-panel';

  export type PrivilegiertePluginPermission =
    | 'storage:provider'
    | 'core:org-manage'
    | 'core:users-manage'
    | 'core:plugins-manage'
    | 'core:storage-quota-manage'
    | 'core:storage-nodes-manage'
    | 'dev:git-install';

  export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

  export type PluginSurfaceTyp = 'app' | 'headless' | 'system';
  export type PluginScopeEbene = 'club' | 'team' | 'global';
  export type SettingsPanelZiel = 'account' | 'club' | 'system';

  export interface PluginSidebarItem {
    id: string;
    label: string;
    routeSegment: string;
    requiredClubRoles?: ClubRolle[];
    requiredTeamRoles?: TeamRolle[];
    badgeKey?: string;
  }

  export interface PluginSidebarGroup {
    id: string;
    label: string;
    items: PluginSidebarItem[];
  }

  export interface PluginSettingsPanelDef {
    id: string;
    target: SettingsPanelZiel;
    group: string;
    label: string;
    routeSegment: string;
    requiredClubRoles?: ClubRolle[];
    requiredTeamRoles?: TeamRolle[];
  }

  export interface PluginNavigationManifest {
    surface: PluginSurfaceTyp;
    scopes: PluginScopeEbene[];
    sidebarGroups?: PluginSidebarGroup[];
    settingsPanels?: PluginSettingsPanelDef[];
  }

  export interface PluginThemePreset {
    id: string;
    name: string;
    beschreibung?: string;
    tokens: Record<string, string>;
  }

  export interface PluginManifest {
    id: PluginId;
    name: string;
    kurzbeschreibung: string;
    version: string;
    sdkVersion: PluginSdkVersion;
    minCoreVersion: string;
    icon: PluginIconName;
    permissions: PluginPermission[];
    navigation: PluginNavigationManifest;
    storagePrefix?: string;
    repositoryUrl?: string;
    author?: string;
    themes?: PluginThemePreset[];
  }

  export interface InstalledPluginEntry {
    pluginId: PluginId;
    version: string;
    enabledGlobally: boolean;
    approvedCapabilities: PrivilegiertePluginPermission[];
    manifest: PluginManifest;
    lastError?: string | null;
  }

  export interface PluginCorePluginsScope {
    listInstalled(): Promise<InstalledPluginEntry[]>;
    setEnabledGlobally(pluginId: PluginId, enabled: boolean): Promise<boolean>;
    setScopeModuleEnabled(
      scopeTyp: ScopeTyp,
      scopeId: string,
      pluginId: PluginId,
      enabled: boolean
    ): Promise<void>;
    listScopeModules(scopeTyp: ScopeTyp, scopeId: string): Promise<PluginId[]>;
    installArchiveBuffer(
      archiveBuffer: Uint8Array,
      sourceLabel?: string
    ): Promise<{ pluginId: PluginId; version: string }>;
    installArchiveUrl(archiveUrl: string): Promise<{ pluginId: PluginId; version: string }>;
    uninstall(pluginId: PluginId): Promise<boolean>;
  }

  export interface PluginCoreAdminScope {
    plugins?: PluginCorePluginsScope;
  }

  export interface PluginLaufzeitKontext {
    pluginId: PluginId;
    club: ClubKontext | null;
    team: TeamKontext | null;
    isReadOnly: boolean;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    user: BenutzerKonto;
    userGroups: string[];
    activeView: string;
    navigateToView: (routeSegment: string) => void;
    locale: UnterstuetzteSprache;
    apiBaseUrl: string;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginAnsichtProps {
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginSettingsPanelProps {
    panelId: string;
    target: SettingsPanelZiel;
    club: ClubKontext | null;
    team: TeamKontext | null;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
    onContextRefresh: () => Promise<void>;
  }

  export interface SidelinePlugin {
    manifest: PluginManifest;
    HauptAnsicht?: ComponentType<PluginAnsichtProps>;
    OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
    SettingsPanel?: ComponentType<PluginSettingsPanelProps>;
  }

  export interface PluginSqlMigration {
    name: string;
    sql: string;
  }

  export interface PluginDbScope {
    readonly schemaName: string;
    query<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number }>;
  }

  export interface PluginBackendAnfrage {
    method: string;
    path: string;
    scope: 'team' | 'club' | 'system';
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
  }

  export interface PluginBackendAntwort {
    status: number;
    body: unknown;
  }

  export interface PluginBackendKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    coreAdmin?: PluginCoreAdminScope;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    club: ClubKontext | null;
    team: TeamKontext | null;
    isReadOnly: boolean;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    userGroups: string[];
    hasPermission(permission: PluginPermission): boolean;
    hasApprovedCapability(capability: PrivilegiertePluginPermission): boolean;
  }

  export interface SidelineBackendPlugin {
    manifest: PluginManifest;
    migrations?: PluginSqlMigration[];
    handleRequest?: (
      req: PluginBackendAnfrage,
      ctx: PluginBackendKontext
    ) => Promise<PluginBackendAntwort>;
  }

  export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin;
  export function definiereBackendPlugin(plugin: SidelineBackendPlugin): SidelineBackendPlugin;
}
