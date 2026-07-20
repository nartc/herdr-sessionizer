import { describe, expect, it, mock } from "bun:test";

import type { Workspace } from "../client/types.ts";
import { WORKSPACE_PREVIEW } from "../ui/previews.ts";
import {
  runCloseWorkspace,
  type CloseWorkspaceRuntime,
} from "./close-workspace.ts";

function workspace(
  workspaceId: string,
  overrides: Partial<Workspace> = {}
): Workspace {
  return {
    workspace_id: workspaceId,
    label: workspaceId,
    tab_count: 1,
    pane_count: 1,
    ...overrides,
  };
}

function runtime(
  workspaces: Workspace[],
  overrides: Partial<CloseWorkspaceRuntime> = {}
): CloseWorkspaceRuntime {
  return {
    workspaces: {
      list: mock(async () => workspaces),
      focus: mock(async () => {}),
      close: mock(async () => {}),
    },
    listPanes: mock(async () => []),
    pickRows: mock(async (rows) => [rows[0]!]),
    currentWorkspaceId: "ws1",
    closeWorkspaceWithHandoff: mock(async () => {}),
    logger: { log: mock(() => {}), error: mock(() => {}) },
    ...overrides,
  };
}

function selectWorkspace(workspaceId: string) {
  return (rows: readonly string[]) => {
    const row = rows.find((candidate) =>
      candidate.startsWith(`${workspaceId}\t`)
    );
    if (!row) throw new Error(`missing workspace row '${workspaceId}'`);
    return row;
  };
}

describe("runCloseWorkspace", () => {
  it("closes a selected non-current workspace through the safe handoff helper", async () => {
    const close = mock(async () => {});
    const focus = mock(async () => {});
    const closeWorkspaceWithHandoff = mock(async () => {});
    const workspaces = [workspace("ws1", { focused: true }), workspace("ws2")];

    await runCloseWorkspace(
      runtime(workspaces, {
        workspaces: {
          list: mock(async () => workspaces),
          focus,
          close,
        },
        closeWorkspaceWithHandoff,
        pickRows: mock(async (rows) => [selectWorkspace("ws2")(rows)]),
      })
    );

    expect(closeWorkspaceWithHandoff).toHaveBeenCalledWith("ws2", "ws1");
    expect(close).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it("hands the current workspace to the detached close-and-refocus helper", async () => {
    const close = mock(async () => {});
    const focus = mock(async () => {});
    const closeWorkspaceWithHandoff = mock(async () => {});
    const workspaces = [workspace("ws1", { focused: true }), workspace("ws2")];
    let pickCount = 0;

    await runCloseWorkspace(
      runtime(workspaces, {
        workspaces: {
          list: mock(async () => workspaces),
          focus,
          close,
        },
        closeWorkspaceWithHandoff,
        pickRows: mock(async (rows) => {
          pickCount += 1;
          const id = pickCount === 1 ? "ws1" : "ws2";
          return [selectWorkspace(id)(rows)];
        }),
      })
    );

    expect(closeWorkspaceWithHandoff).toHaveBeenCalledWith("ws1", "ws2");
    expect(close).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    expect(pickCount).toBe(2);
  });

  it("does nothing when destination selection is cancelled", async () => {
    const close = mock(async () => {});
    const focus = mock(async () => {});
    const workspaces = [workspace("ws1", { focused: true }), workspace("ws2")];
    let pickCount = 0;

    await runCloseWorkspace(
      runtime(workspaces, {
        workspaces: {
          list: mock(async () => workspaces),
          focus,
          close,
        },
        pickRows: mock(async (rows) => {
          pickCount += 1;
          return pickCount === 1 ? [selectWorkspace("ws1")(rows)] : null;
        }),
      })
    );

    expect(focus).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("refuses to close the only current workspace", async () => {
    const close = mock(async () => {});
    const error = mock(() => {});
    const workspaces = [workspace("ws1", { focused: true })];

    await runCloseWorkspace(
      runtime(workspaces, {
        workspaces: {
          list: mock(async () => workspaces),
          focus: mock(async () => {}),
          close,
        },
        logger: { log: mock(() => {}), error },
      })
    );

    expect(error).toHaveBeenCalledWith(
      "Cannot close the current workspace because no destination workspace is open."
    );
    expect(close).not.toHaveBeenCalled();
  });

  it("uses refreshed focused state when no caller workspace ID is available", async () => {
    const initial = [workspace("ws1"), workspace("ws2", { focused: true })];
    const refreshed = [workspace("ws1", { focused: true }), workspace("ws2")];
    const closeWorkspaceWithHandoff = mock(async () => {});
    let listCount = 0;

    await runCloseWorkspace(
      runtime(initial, {
        currentWorkspaceId: undefined,
        workspaces: {
          list: mock(async () => {
            listCount += 1;
            return listCount === 1 ? initial : refreshed;
          }),
          focus: mock(async () => {}),
          close: mock(async () => {}),
        },
        closeWorkspaceWithHandoff,
        pickRows: mock(async (rows) => [selectWorkspace("ws2")(rows)]),
      })
    );

    expect(closeWorkspaceWithHandoff).toHaveBeenCalledWith("ws2", "ws1");
  });

  it("prefers refreshed focused state over a stale caller workspace ID", async () => {
    const initial = [workspace("ws1", { focused: true }), workspace("ws2")];
    const refreshed = [workspace("ws1"), workspace("ws2", { focused: true })];
    const closeWorkspaceWithHandoff = mock(async () => {});
    let listCount = 0;
    let pickCount = 0;

    await runCloseWorkspace(
      runtime(initial, {
        currentWorkspaceId: "ws1",
        workspaces: {
          list: mock(async () => {
            listCount += 1;
            return listCount === 1 ? initial : refreshed;
          }),
          focus: mock(async () => {}),
          close: mock(async () => {}),
        },
        closeWorkspaceWithHandoff,
        pickRows: mock(async (rows) => {
          pickCount += 1;
          const id = pickCount === 1 ? "ws2" : "ws1";
          return [selectWorkspace(id)(rows)];
        }),
      })
    );

    expect(closeWorkspaceWithHandoff).toHaveBeenCalledWith("ws2", "ws1");
  });

  it("preserves the close picker presentation through the shared helper", async () => {
    const workspaces = [workspace("ws1", { focused: true }), workspace("ws2")];
    const pickRows = mock(async (rows: readonly string[]) => [
      selectWorkspace("ws2")(rows),
    ]);

    await runCloseWorkspace(
      runtime(workspaces, {
        pickRows,
      })
    );

    expect(pickRows).toHaveBeenCalledWith(expect.any(Array), {
      prompt: "Close workspace: ",
      header: "Select a workspace to close",
      delimiter: "\t",
      withNth: "2,3,8",
      preview: WORKSPACE_PREVIEW,
      previewWindow: "right:50%",
    });
  });

  it("closes worktree-backed workspaces without removing their checkout", async () => {
    const closeWorkspaceWithHandoff = mock(async () => {});
    const workspaces = [
      workspace("ws1", { focused: true }),
      workspace("ws-worktree", {
        worktree: { checkout_path: "/repo/.worktrees/feature" },
      }),
    ];

    await runCloseWorkspace(
      runtime(workspaces, {
        workspaces: {
          list: mock(async () => workspaces),
          focus: mock(async () => {}),
          close: mock(async () => {}),
        },
        closeWorkspaceWithHandoff,
        pickRows: mock(async (rows) => [selectWorkspace("ws-worktree")(rows)]),
      })
    );

    expect(closeWorkspaceWithHandoff).toHaveBeenCalledWith(
      "ws-worktree",
      "ws1"
    );
  });
});
