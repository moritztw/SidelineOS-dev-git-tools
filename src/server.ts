import type {
  PluginBackendAnfrage,
  PluginBackendAntwort,
  PluginBackendKontext,
  SidelineBackendPlugin,
} from '@sidelineos/plugin-sdk';
import sql001 from '../migrations/001_dev_git_tools_schema.sql';
import { manifest } from './manifest';
import {
  cloneBuildAndInstallPlugin,
  evaluateSecurityGate,
  getWorkspacesOverview,
  pullAndRebuildWorkspace,
  removeWorkspace,
  type PipelineDependencies,
} from './services/buildPipeline';
import { DevGitError, validatePluginId } from './services/gitSecurity';
import { listBuildRunsForWorkspace } from './services/workspaceRepository';
import type { DevWorkspaceDTO } from './types/devGit';

function errorResponse(err: unknown): PluginBackendAntwort {
  if (err instanceof DevGitError) {
    const withWorkspace = err as DevGitError & { workspace?: DevWorkspaceDTO };
    return {
      status: err.status,
      body: {
        fehler: err.message,
        code: err.code,
        ...(err.step ? { step: err.step } : {}),
        ...(err.buildLog ? { buildLog: err.buildLog } : {}),
        ...(withWorkspace.workspace ? { workspace: withWorkspace.workspace } : {}),
      },
    };
  }
  return {
    status: 500,
    body: {
      fehler: err instanceof Error ? err.message : 'Unerwarteter Serverfehler in Dev Git-Build-Tools.',
      code: 'INTERNAL_ERROR',
    },
  };
}

function normalizePath(rawPath: string): string {
  const cleaned = rawPath.replace(/\/+$/, '');
  return cleaned || '/';
}

export function createDevGitToolsBackendPlugin(
  deps: PipelineDependencies = {}
): SidelineBackendPlugin {
  const handleRequest = async (
    req: PluginBackendAnfrage,
    ctx: PluginBackendKontext
  ): Promise<PluginBackendAntwort> => {
    try {
      if (!ctx.user?.istSysadmin) {
        return {
          status: 403,
          body: {
            fehler: 'Sysadmin-Berechtigung erforderlich.',
            code: 'SYSADMIN_REQUIRED',
          },
        };
      }

      const method = req.method.toUpperCase();
      const path = normalizePath(req.path);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      // ---- Sicherheitsstatus & Gate-Übersicht ----
      if (method === 'GET' && path === '/status') {
        const gate = evaluateSecurityGate(ctx, deps.env);
        return { status: 200, body: { gate } };
      }

      // ---- Alle verknüpften Dev-Workspaces inkl. Sicherheitsstatus ----
      if (method === 'GET' && (path === '/' || path === '/workspaces')) {
        const overview = await getWorkspacesOverview(ctx, deps);
        return { status: 200, body: overview };
      }

      // ---- Klonen, bauen & atomar laden ----
      if (method === 'POST' && path === '/workspaces/clone') {
        const repoUrl = typeof body.repoUrl === 'string' ? body.repoUrl : '';
        const branch = typeof body.branch === 'string' ? body.branch : 'main';
        const autoEnable = body.autoEnable === true;
        const result = await cloneBuildAndInstallPlugin(
          ctx,
          { repoUrl, branch, autoEnable },
          deps
        );
        return { status: 201, body: result };
      }

      // ---- Git Pull & Rebuild für bestehenden Workspace ----
      const rebuildMatch = path.match(/^\/workspaces\/([^/]+)\/rebuild$/);
      if (method === 'POST' && rebuildMatch) {
        const pluginId = decodeURIComponent(rebuildMatch[1]);
        const branch = typeof body.branch === 'string' && body.branch.trim() ? body.branch : undefined;
        const autoEnable = body.autoEnable === true;
        const result = await pullAndRebuildWorkspace(
          ctx,
          pluginId,
          { branch, autoEnable },
          deps
        );
        return { status: 200, body: result };
      }

      // ---- Build-Verlauf eines Workspaces ----
      const runsMatch = path.match(/^\/workspaces\/([^/]+)\/runs$/);
      if (method === 'GET' && runsMatch) {
        const pluginId = validatePluginId(decodeURIComponent(runsMatch[1]));
        const rawLimit = Number(req.query?.limit);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 15;
        const runs = await listBuildRunsForWorkspace(ctx.db, pluginId, limit);
        return { status: 200, body: { pluginId, runs } };
      }

      // ---- Workspace entfernen ----
      const deleteMatch = path.match(/^\/workspaces\/([^/]+)$/);
      if (method === 'DELETE' && deleteMatch) {
        const pluginId = decodeURIComponent(deleteMatch[1]);
        const deleteDirectory = req.query?.deleteDirectory !== 'false';
        const result = await removeWorkspace(ctx, pluginId, { deleteDirectory }, deps);
        return { status: 200, body: result };
      }

      return {
        status: 404,
        body: { fehler: `Unbekannter Endpunkt: ${method} ${path}`, code: 'NOT_FOUND' },
      };
    } catch (err) {
      return errorResponse(err);
    }
  };

  return {
    manifest,
    migrations: [
      {
        name: '001_dev_git_tools_schema.sql',
        sql: sql001,
      },
    ],
    handleRequest,
  };
}

export const backendPlugin: SidelineBackendPlugin = createDevGitToolsBackendPlugin();
export default backendPlugin;
