import type { Pane, Workspace } from "../client/types.ts";
import type { PickOptions } from "./fzf.ts";
import { WORKSPACE_PREVIEW } from "./previews.ts";
import {
  WORKSPACE_ROW_DELIMITER,
  workspaceIdFromRow,
  workspaceRow,
} from "./workspace-row.ts";

export interface WorkspacePickerRuntime {
  pickRows(
    rows: readonly string[],
    options?: PickOptions
  ): Promise<string[] | null>;
}

export interface WorkspacePickerOptions extends PickOptions {
  currentWorkspaceId?: string;
}

export async function pickWorkspaceId(
  runtime: WorkspacePickerRuntime,
  workspaces: readonly Workspace[],
  panes: readonly Pane[],
  options: WorkspacePickerOptions = {}
): Promise<string | undefined> {
  const { currentWorkspaceId, ...pickOptions } = options;
  const selected = await runtime.pickRows(
    workspaces.map((workspace) =>
      workspaceRow(workspace, panes, currentWorkspaceId)
    ),
    {
      delimiter: WORKSPACE_ROW_DELIMITER,
      preview: WORKSPACE_PREVIEW,
      ...pickOptions,
    }
  );
  return selected?.[0] ? workspaceIdFromRow(selected[0]) : undefined;
}
