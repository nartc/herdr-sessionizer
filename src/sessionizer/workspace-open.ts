import type { Pane, Workspace } from "../client/types.ts";
import { Herdr } from "../client/herdr.ts";
import { excludeSelfPane, Panes } from "../ops/panes.ts";
import { Workspaces } from "../ops/workspaces.ts";
import { pick, type PickOptions } from "../ui/fzf.ts";
import { pickWorkspaceId } from "../ui/workspace-picker.ts";

export interface WorkspaceOpenRuntime {
  workspaces: {
    list(): Promise<Workspace[]>;
    focus(workspaceId: string): Promise<void>;
  };
  listPanes(): Promise<Pane[]>;
  pickRows(
    rows: readonly string[],
    options?: PickOptions
  ): Promise<string[] | null>;
  logger: Pick<typeof console, "log">;
}

export async function runWorkspaceOpen(
  runtime: WorkspaceOpenRuntime = createRuntime()
): Promise<void> {
  const [workspaces, panes] = await Promise.all([
    runtime.workspaces.list(),
    runtime.listPanes(),
  ]);
  if (workspaces.length === 0) {
    runtime.logger.log("No workspaces are open.");
    return;
  }

  const currentWorkspaceId = workspaces.find(
    (workspace) => workspace.focused === true
  )?.workspace_id;
  const selected = await pickWorkspaceId(runtime, workspaces, panes, {
    currentWorkspaceId,
    prompt: "Workspace: ",
    header: "Enter focus | Ctrl-/ preview | Esc cancel",
    withNth: "4,2,3,8",
    scheme: "path",
    wrap: "char",
    bind: "ctrl-/:toggle-preview",
    previewWindow: "down,40%,hidden",
  });
  if (!selected) return;

  await runtime.workspaces.focus(selected);
}

function createRuntime(): WorkspaceOpenRuntime {
  const herdr = new Herdr();
  const panes = new Panes(herdr);
  return {
    workspaces: new Workspaces(herdr),
    listPanes: async () => excludeSelfPane(await panes.list()),
    pickRows: pick,
    logger: console,
  };
}

if (import.meta.main) {
  runWorkspaceOpen().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
