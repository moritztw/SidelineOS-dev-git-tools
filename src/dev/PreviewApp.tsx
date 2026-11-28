import { useCallback, useMemo, useState } from 'react';
import type { BenutzerKonto, UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import { GitBranch, Shield } from 'lucide-react';
import plugin from '../client';
import { createStandaloneDevGitPreviewRuntime } from './inMemoryRuntime';

const PREVIEW_USER: BenutzerKonto = {
  uuid: 'sysadmin-preview-1',
  benutzername: 'sysadmin',
  vollerName: 'SidelineOS Systemadmin',
  email: 'admin@sidelineos.local',
  istSysadmin: true,
  preferredLocale: 'de',
  metadata: {},
  erstelltAm: '2026-01-01T00:00:00.000Z',
};

export function PreviewApp() {
  const runtime = useMemo(() => createStandaloneDevGitPreviewRuntime(), []);
  const [locale, setLocale] = useState<UnterstuetzteSprache>('de');
  const [allowDevPlugins, setAllowDevPlugins] = useState(true);
  const [hasDevGitCapability, setHasDevGitCapability] = useState(true);
  const [hasCorePluginsCapability, setHasCorePluginsCapability] = useState(true);
  const [simulateBuildFailure, setSimulateBuildFailure] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const handleContextRefresh = useCallback(async () => {
    setRefreshTick((n) => n + 1);
  }, []);

  const SettingsPanel = plugin.SettingsPanel!;

  return (
    <div className="min-h-screen bg-sl-canvas text-sl-primary flex flex-col">
      {/* 3-Zonen TopBar nach SidelineOS-Vertrag */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-sl-border bg-sl-topbar px-6">
        <span className="font-display text-base font-bold tracking-tight text-sl-heading whitespace-nowrap shrink-0">
          SidelineOS
        </span>

        <nav
          aria-label="System-Administration"
          className="flex items-center gap-6 text-sm font-medium"
        >
          <span className="border-b-2 border-sl-accent pb-0.5 text-sl-heading whitespace-nowrap shrink-0">
            {locale === 'en' ? 'Git Build & Reload' : 'Git-Build & Reload'}
          </span>
          <span className="font-mono text-xs text-sl-muted whitespace-nowrap shrink-0 hidden sm:inline">
            /admin/system/dev-tools
          </span>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setLocale((prev) => (prev === 'de' ? 'en' : 'de'))}
            className="h-9 rounded-md border border-sl-border bg-sl-surface px-3.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
          >
            {locale === 'de' ? 'Deutsch (DE)' : 'English (EN)'}
          </button>
        </div>
      </header>

      {/* Workspace Canvas: Sidebar + Main Viewport */}
      <div className="flex flex-1 min-h-0">
        <aside className="hidden w-64 shrink-0 border-r border-sl-border bg-sl-surface p-5 md:flex md:flex-col md:justify-between">
          <div className="space-y-6">
            <div className="space-y-1">
              <p className="px-2.5 text-xs font-medium text-sl-subtle">
                {locale === 'en' ? 'Development' : 'Entwicklung'}
              </p>
              <nav className="space-y-1" aria-label="Entwicklung Navigation">
                <div className="flex h-10 w-full items-center gap-2.5 rounded-md bg-sl-elevated px-2.5 text-left text-sm font-medium text-sl-heading">
                  <GitBranch className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
                  <span className="truncate">
                    {locale === 'en' ? 'Git Build & Reload' : 'Git-Build & Reload'}
                  </span>
                </div>
              </nav>
            </div>
          </div>

          {/* Core-Vorschau: Doppelte Sicherheitsabsicherung & Fehlerpfad testen */}
          <div className="border-t border-sl-border pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-sl-muted">
              <Shield className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
              <span>{locale === 'en' ? 'Core Sandbox' : 'Core-Vorschau'}</span>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-sl-muted">
              <input
                type="checkbox"
                checked={allowDevPlugins}
                onChange={(e) => {
                  const next = e.target.checked;
                  runtime.setAllowDevPlugins(next);
                  setAllowDevPlugins(next);
                  setRefreshTick((n) => n + 1);
                }}
                className="mt-0.5 accent-sl-accent"
              />
              <span>
                <span className="font-mono text-sl-primary">ALLOW_DEV_PLUGINS=true</span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-sl-muted">
              <input
                type="checkbox"
                checked={hasDevGitCapability}
                onChange={(e) => {
                  const next = e.target.checked;
                  runtime.setDevGitCapability(next);
                  setHasDevGitCapability(next);
                  setRefreshTick((n) => n + 1);
                }}
                className="mt-0.5 accent-sl-accent"
              />
              <span>
                <span className="font-mono text-sl-primary">dev:git-install</span>{' '}
                {locale === 'en' ? 'approved' : 'freigegeben'}
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-sl-muted">
              <input
                type="checkbox"
                checked={hasCorePluginsCapability}
                onChange={(e) => {
                  const next = e.target.checked;
                  runtime.setCorePluginsCapability(next);
                  setHasCorePluginsCapability(next);
                  setRefreshTick((n) => n + 1);
                }}
                className="mt-0.5 accent-sl-accent"
              />
              <span>
                <span className="font-mono text-sl-primary">core:plugins-manage</span>{' '}
                {locale === 'en' ? 'approved' : 'freigegeben'}
              </span>
            </label>

            <div className="border-t border-sl-border pt-3">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-sl-muted">
                <input
                  type="checkbox"
                  checked={simulateBuildFailure}
                  onChange={(e) => {
                    const next = e.target.checked;
                    runtime.setSimulateBuildFailure(next);
                    setSimulateBuildFailure(next);
                  }}
                  className="mt-0.5 accent-sl-accent"
                />
                <span>
                  {locale === 'en'
                    ? 'Simulate build error on next run'
                    : 'Build-Fehler im nächsten Lauf testen'}
                </span>
              </label>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-y-auto px-6 py-7 lg:px-10">
          <SettingsPanel
            key={`${refreshTick}-${allowDevPlugins}-${hasDevGitCapability}-${hasCorePluginsCapability}`}
            panelId="dev-git"
            target="system"
            club={null}
            team={null}
            user={PREVIEW_USER}
            locale={locale}
            apiFetch={runtime.apiFetch}
            onContextRefresh={handleContextRefresh}
          />
        </main>
      </div>
    </div>
  );
}
