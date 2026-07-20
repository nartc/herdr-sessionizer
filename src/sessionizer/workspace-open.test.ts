import { describe, expect, it, mock } from "bun:test";

import type { Pane, Workspace } from "../client/types.ts";
import {
  runWorkspaceOpen,
  type WorkspaceOpenRuntime,
} from "./workspace-open.ts";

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
  overrides: Partial<WorkspaceOpenRuntime> = {}
): WorkspaceOpenRuntime {
  return {
    workspaces: {
      list: mock(async () => workspaces),
      focus: mock(async () => {}),
    },
    listPanes: mock(async () => []),
    pickRows: mock(async (rows) => [rows[0]!]),
    logger: { log: mock(() => {}) },
    ...overrides,
  };
}

function selectWorkspace(workspaceId: string) {
  return mock(async (rows: readonly string[]) => {
    const row = rows.find((candidate) =>
      candidate.startsWith(`${workspaceId}\t`)
    );
    if (!row) throw new Error(`missing workspace row '${workspaceId}'`);
    return [row];
  });
}

describe("runWorkspaceOpen", () => {
  it("lists only open workspaces and focuses the selected workspace", async () => {
    const workspaces = [
      workspace("ws1", { label: "current", focused: true }),
      workspace("ws2", { label: "docs" }),
    ];
    const panes: Pane[] = [
      {
        pane_id: "ws2:p1",
        terminal_id: "term",
        workspace_id: "ws2",
        tab_id: "ws2:t1",
        foreground_cwd: "/projects/docs",
      },
    ];
    const focus = mock(async () => {});
    const pickRows = selectWorkspace("ws2");

    await runWorkspaceOpen(
      runtime(workspaces, {
        workspaces: { list: mock(async () => workspaces), focus },
        listPanes: mock(async () => panes),
        pickRows,
      })
    );

    expect(pickRows).toHaveBeenCalledWith(
      [
        expect.stringMatching(/^ws1\tcurrent\t.*\tcurrent$/),
        expect.stringContaining("ws2\tdocs\tdocs\t/projects/docs"),
      ],
      expect.objectContaining({
        prompt: "Workspace: ",
        header: "Enter focus | Ctrl-/ preview | Esc cancel",
        delimiter: "\t",
        withNth: "4,2,3,8",
        scheme: "path",
        wrap: "char",
        bind: "ctrl-/:toggle-preview",
        previewWindow: "down,40%,hidden",
      })
    );
    expect(focus).toHaveBeenCalledWith("ws2");
  });

  it("does not focus a workspace when selection is cancelled", async () => {
    const focus = mock(async () => {});

    await runWorkspaceOpen(
      runtime([workspace("ws1")], {
        workspaces: {
          list: mock(async () => [workspace("ws1")]),
          focus,
        },
        pickRows: mock(async () => null),
      })
    );

    expect(focus).not.toHaveBeenCalled();
  });

  it("reports an empty workspace list without opening the picker", async () => {
    const pickRows = mock(async () => null);
    const log = mock(() => {});

    await runWorkspaceOpen(
      runtime([], {
        pickRows,
        logger: { log },
      })
    );

    expect(log).toHaveBeenCalledWith("No workspaces are open.");
    expect(pickRows).not.toHaveBeenCalled();
  });
});
