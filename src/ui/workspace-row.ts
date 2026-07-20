import { basename } from "node:path";

import type { Pane, Workspace } from "../client/types.ts";
import { canonicalPath } from "../discovery/discovery.ts";

export const WORKSPACE_ROW_DELIMITER = "\t";

export function workspaceRow(
  workspace: Workspace,
  panes: readonly Pane[] = [],
  currentWorkspaceId?: string
): string {
  const label = rowField(workspace.label || workspaceName(workspace, panes));
  const summary = rowField(workspaceSummary(workspace, panes));
  const cwd = rowField(workspaceDisplayPath(workspace, panes));
  const branch = rowField(workspace.worktree?.branch);
  const tabCount = String(workspace.tab_count ?? 0);
  const paneCount = String(workspace.pane_count ?? 0);
  const current =
    currentWorkspaceId !== undefined
      ? workspace.workspace_id === currentWorkspaceId
        ? "current"
        : ""
      : workspace.focused === true
        ? "current"
        : "";

  return [
    workspace.workspace_id,
    label,
    summary,
    cwd,
    branch,
    tabCount,
    paneCount,
    current,
  ].join(WORKSPACE_ROW_DELIMITER);
}

export function workspaceIdFromRow(row: string): string {
  return row.split(WORKSPACE_ROW_DELIMITER)[0] ?? row;
}

export function findWorkspaceByExactPath(
  workspaces: readonly Workspace[],
  panes: readonly Pane[],
  path: string
): Workspace | undefined {
  const selected = canonicalPath(path);
  return workspaces.find((workspace) =>
    workspaceExactPaths(workspace, panes).some(
      (candidate) =>
        candidate !== undefined && canonicalPath(candidate) === selected
    )
  );
}

export function workspaceDisplayPath(
  workspace: Workspace,
  panes: readonly Pane[] = []
): string | undefined {
  return (
    workspace.cwd ??
    workspace.worktree?.checkout_path ??
    workspace.worktree?.repo_root ??
    workspace.worktree?.path ??
    panes.find((pane) => pane.workspace_id === workspace.workspace_id)?.cwd ??
    panes.find((pane) => pane.workspace_id === workspace.workspace_id)
      ?.foreground_cwd
  );
}

export function rowField(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\p{Cc}+/gu, " ").trim();
}

function workspaceExactPaths(
  workspace: Workspace,
  panes: readonly Pane[]
): Array<string | undefined> {
  return [
    workspace.cwd,
    workspace.worktree?.checkout_path,
    workspace.worktree?.path,
    ...panes
      .filter((pane) => pane.workspace_id === workspace.workspace_id)
      .map((pane) => pane.cwd ?? pane.foreground_cwd),
  ];
}

function workspaceName(workspace: Workspace, panes: readonly Pane[]): string {
  const path = workspaceDisplayPath(workspace, panes);
  return path ? basename(path) : workspace.workspace_id;
}

function workspaceSummary(
  workspace: Workspace,
  panes: readonly Pane[]
): string {
  const path = workspaceDisplayPath(workspace, panes);
  const location = path ? basename(path) : workspace.worktree?.repo_name;
  const branch = workspace.worktree?.branch;
  if (branch) return location ? `${branch} · ${location}` : branch;
  if (location) return location;

  const tabs = workspace.tab_count ?? 0;
  const paneCount = workspace.pane_count ?? 0;
  return `${tabs} tabs · ${paneCount} panes`;
}
