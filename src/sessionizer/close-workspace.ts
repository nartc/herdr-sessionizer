import { join } from "node:path";

import type { Pane, Workspace } from "../client/types.ts";
import { Herdr } from "../client/herdr.ts";
import { excludeSelfPane, Panes } from "../ops/panes.ts";
import { Workspaces } from "../ops/workspaces.ts";
import { pick, type PickOptions } from "../ui/fzf.ts";
import { pickWorkspaceId } from "../ui/workspace-picker.ts";

export interface CloseWorkspaceRuntime {
  workspaces: {
    list(): Promise<Workspace[]>;
    focus(workspaceId: string): Promise<void>;
    close(workspaceId: string): Promise<void>;
  };
  listPanes(): Promise<Pane[]>;
  pickRows(
    rows: readonly string[],
    options?: PickOptions
  ): Promise<string[] | null>;
  currentWorkspaceId?: string;
  closeWorkspaceWithHandoff(
    victimWorkspaceId: string,
    destinationWorkspaceId: string
  ): Promise<void>;
  logger: Pick<typeof console, "log" | "error">;
}

export async function runCloseWorkspace(
  runtime: CloseWorkspaceRuntime = createRuntime()
): Promise<void> {
  const [initialWorkspaces, panes] = await Promise.all([
    runtime.workspaces.list(),
    runtime.listPanes(),
  ]);
  if (initialWorkspaces.length === 0) {
    runtime.logger.log("No workspaces are open.");
    return;
  }

  const initialCurrent = currentWorkspaceId(
    initialWorkspaces,
    runtime.currentWorkspaceId,
    true
  );
  const victimSelection = await pickWorkspaceId(
    runtime,
    initialWorkspaces,
    panes,
    {
      currentWorkspaceId: initialCurrent,
      prompt: "Close workspace: ",
      header: "Select a workspace to close",
      withNth: "2,3,8",
      previewWindow: "right:50%",
    }
  );
  if (!victimSelection) return;

  const refreshed = await runtime.workspaces.list();
  const victim = refreshed.find(
    (workspace) => workspace.workspace_id === victimSelection
  );
  if (!victim) {
    runtime.logger.error(`Workspace '${victimSelection}' is no longer open.`);
    return;
  }

  const current = currentWorkspaceId(refreshed, runtime.currentWorkspaceId);
  if (victim.workspace_id !== current) {
    if (!current) {
      runtime.logger.error(
        "Cannot safely close a workspace because the current workspace is unknown."
      );
      return;
    }
    await runtime.closeWorkspaceWithHandoff(victim.workspace_id, current);
    return;
  }

  const destinations = refreshed.filter(
    (workspace) => workspace.workspace_id !== victim.workspace_id
  );
  if (destinations.length === 0) {
    runtime.logger.error(
      "Cannot close the current workspace because no destination workspace is open."
    );
    return;
  }

  const destinationSelection = await pickWorkspaceId(
    runtime,
    destinations,
    panes,
    {
      prompt: "Move to: ",
      header: "Select a destination before closing the current workspace",
      withNth: "2,3,8",
      previewWindow: "right:50%",
    }
  );
  if (!destinationSelection) return;

  const latest = await runtime.workspaces.list();
  const latestVictim = latest.find(
    (workspace) => workspace.workspace_id === victim.workspace_id
  );
  const destination = latest.find(
    (workspace) => workspace.workspace_id === destinationSelection
  );
  if (!latestVictim) {
    runtime.logger.error(
      `Workspace '${victim.workspace_id}' is no longer open.`
    );
    return;
  }
  if (!destination) {
    runtime.logger.error(
      `Destination workspace '${destinationSelection}' is no longer open.`
    );
    return;
  }

  await runtime.closeWorkspaceWithHandoff(
    latestVictim.workspace_id,
    destination.workspace_id
  );
}

function currentWorkspaceId(
  workspaces: readonly Workspace[],
  callerWorkspaceId: string | undefined,
  preferCaller = false
): string | undefined {
  const focused = workspaces.find(
    (workspace) => workspace.focused === true
  )?.workspace_id;
  if (!preferCaller && focused) return focused;
  if (
    callerWorkspaceId &&
    workspaces.some((workspace) => workspace.workspace_id === callerWorkspaceId)
  ) {
    return callerWorkspaceId;
  }
  return focused;
}

export async function spawnCloseCurrentHelper(
  victimWorkspaceId: string,
  destinationWorkspaceId: string
): Promise<void> {
  const helper = join(import.meta.dir, "close-current-helper.ts");
  const subprocess = Bun.spawn(
    [process.execPath, helper, victimWorkspaceId, destinationWorkspaceId],
    {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      detached: true,
    }
  );
  subprocess.unref();
}

function createRuntime(): CloseWorkspaceRuntime {
  const herdr = new Herdr();
  const panes = new Panes(herdr);
  return {
    workspaces: new Workspaces(herdr),
    listPanes: async () => excludeSelfPane(await panes.list()),
    pickRows: pick,
    currentWorkspaceId: process.env.SESSIONIZER_CALLER_WORKSPACE_ID,
    closeWorkspaceWithHandoff: spawnCloseCurrentHelper,
    logger: console,
  };
}

if (import.meta.main) {
  runCloseWorkspace().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
