import { basename } from "node:path";

import type { Pane, Workspace } from "../client/types.ts";
import type { SessionizerConfig } from "../config/config.ts";
import { resolveLayoutConfig } from "../config/config.ts";
import { sanitizeName } from "../discovery/discovery.ts";
import type { LayoutPanes, LayoutTabs } from "../layouts/project.ts";
import { excludeSelfPane } from "../ops/panes.ts";
import { findWorkspaceByExactPath } from "../ui/workspace-row.ts";

export interface WorkspaceActionRuntime {
  workspaces: {
    list(): Promise<Workspace[]>;
    create(options: {
      cwd: string;
      label: string;
      focus?: boolean;
    }): Promise<Workspace>;
    focus(workspaceId: string): Promise<void>;
  };
  tabs: LayoutTabs;
  panes: LayoutPanes;
  config: SessionizerConfig;
  listPanes(): Promise<Pane[]>;
  promptLabel(defaultLabel: string): Promise<string>;
  createLayout(
    workspace: Workspace,
    cwd: string,
    config: SessionizerConfig,
    tabs: LayoutTabs,
    panes: LayoutPanes
  ): Promise<Workspace>;
  logger: Pick<typeof console, "log" | "error">;
}

export async function openGitProjectWorkspace(
  runtime: WorkspaceActionRuntime,
  project: string
): Promise<void> {
  if (await focusWorkspaceByPath(runtime, project)) return;

  const label = sanitizeName(basename(project));
  const workspace = await runtime.workspaces.create({
    cwd: project,
    label,
    focus: false,
  });

  await runtime.createLayout(
    workspace,
    project,
    resolveLayoutConfig(project, runtime.config),
    runtime.tabs,
    runtime.panes
  );
  await runtime.workspaces.focus(workspace.workspace_id);
  runtime.logger.log(
    `✓ workspace '${label}' created and focused (${workspace.workspace_id})`
  );
}

export async function openDirectoryWorkspace(
  runtime: WorkspaceActionRuntime,
  path: string,
  options: { label?: string; promptForLabel?: boolean } = {}
): Promise<void> {
  if (await focusWorkspaceByPath(runtime, path)) return;

  const defaultLabel = sanitizeName(basename(path)) || "workspace";
  const requestedLabel =
    options.label ??
    (options.promptForLabel === false
      ? defaultLabel
      : await runtime.promptLabel(defaultLabel));
  const label = sanitizeName(requestedLabel) || defaultLabel;
  const workspace = await runtime.workspaces.create({
    cwd: path,
    label,
    focus: false,
  });

  await runtime.createLayout(
    workspace,
    path,
    runtime.config,
    runtime.tabs,
    runtime.panes
  );
  await runtime.workspaces.focus(workspace.workspace_id);
  runtime.logger.log(
    `✓ workspace '${label}' created and focused (${workspace.workspace_id})`
  );
}

async function focusWorkspaceByPath(
  runtime: WorkspaceActionRuntime,
  path: string
): Promise<boolean> {
  const [workspaces, panes] = await Promise.all([
    runtime.workspaces.list(),
    runtime.listPanes(),
  ]);
  const existing = findWorkspaceByExactPath(
    workspaces,
    excludeSelfPane(panes),
    path
  );
  if (!existing) return false;

  await runtime.workspaces.focus(existing.workspace_id);
  runtime.logger.log(`✓ focused existing workspace '${existing.workspace_id}'`);
  return true;
}
