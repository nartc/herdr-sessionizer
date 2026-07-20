import { describe, expect, it, mock } from "bun:test";

import type { Pane, Workspace } from "../client/types.ts";
import { WORKSPACE_PREVIEW } from "./previews.ts";
import { pickWorkspaceId } from "./workspace-picker.ts";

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

function pane(workspaceId: string, cwd: string): Pane {
  return {
    pane_id: `${workspaceId}:p1`,
    terminal_id: "term",
    workspace_id: workspaceId,
    tab_id: `${workspaceId}:t1`,
    cwd,
  };
}

describe("pickWorkspaceId", () => {
  it("serializes workspace rows and returns the selected opaque ID", async () => {
    const workspaces = [
      workspace("ws1", { label: "one", focused: true }),
      workspace("ws2", { label: "two" }),
    ];
    const panes = [pane("ws2", "/projects/two")];
    const pickRows = mock(async (rows: readonly string[]) => [
      rows.find((row) => row.startsWith("ws2\t"))!,
    ]);

    const selected = await pickWorkspaceId({ pickRows }, workspaces, panes, {
      currentWorkspaceId: "ws1",
      prompt: "Workspace: ",
      header: "Select one",
      withNth: "4,2,8",
      scheme: "path",
    });

    expect(selected).toBe("ws2");
    expect(pickRows).toHaveBeenCalledWith(
      [
        expect.stringMatching(/^ws1\tone\t.*\tcurrent$/),
        expect.stringContaining("ws2\ttwo\ttwo\t/projects/two"),
      ],
      {
        prompt: "Workspace: ",
        header: "Select one",
        delimiter: "\t",
        withNth: "4,2,8",
        scheme: "path",
        preview: WORKSPACE_PREVIEW,
      }
    );
  });

  it("returns undefined when selection is cancelled", async () => {
    const selected = await pickWorkspaceId(
      { pickRows: mock(async () => null) },
      [workspace("ws1")],
      [],
      { prompt: "Workspace: " }
    );

    expect(selected).toBeUndefined();
  });
});
