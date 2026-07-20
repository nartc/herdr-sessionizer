import { afterEach, describe, expect, it, mock } from "bun:test";

import type { Herdr } from "../client/herdr.ts";
import type { Pane } from "../client/types.ts";
import { excludeSelfPane, Panes } from "./panes.ts";

function pane(overrides: Partial<Pane> = {}): Pane {
  return {
    pane_id: "w1:p1",
    terminal_id: "term",
    workspace_id: "w1",
    tab_id: "w1:t1",
    ...overrides,
  };
}

const originalSelfPaneId = process.env.HERDR_PANE_ID;

afterEach(() => {
  if (originalSelfPaneId === undefined) delete process.env.HERDR_PANE_ID;
  else process.env.HERDR_PANE_ID = originalSelfPaneId;
});

describe("excludeSelfPane", () => {
  it("drops the pane matching the explicit self pane id", () => {
    const panes = [
      pane(),
      pane({ pane_id: "w1:pK", cwd: "/plugins/sessionizer" }),
    ];

    expect(excludeSelfPane(panes, "w1:pK")).toEqual([panes[0]!]);
  });

  it("defaults the self pane id to HERDR_PANE_ID", () => {
    process.env.HERDR_PANE_ID = "w1:pK";
    const panes = [
      pane(),
      pane({ pane_id: "w1:pK", cwd: "/plugins/sessionizer" }),
    ];

    expect(excludeSelfPane(panes)).toEqual([panes[0]!]);
  });

  it("keeps every pane when no self pane id is known", () => {
    delete process.env.HERDR_PANE_ID;
    const panes = [pane(), pane({ pane_id: "w1:p2" })];

    expect(excludeSelfPane(panes)).toEqual(panes);
  });
});

describe("Panes", () => {
  it("passes --ratio to herdr when a split ratio is provided", async () => {
    const herdr = {
      json: mock(async (args: readonly string[]) => ({
        result: {
          pane: {
            pane_id: "ws1-2",
            terminal_id: "term-2",
            workspace_id: "ws1",
            tab_id: "ws1:t1",
          },
        },
      })),
    } as unknown as Herdr;

    const panes = new Panes(herdr);

    await panes.split("ws1-1", {
      direction: "right",
      ratio: 0.3,
      cwd: "/tmp/project",
      focus: true,
    });

    expect(herdr.json).toHaveBeenCalledWith([
      "pane",
      "split",
      "ws1-1",
      "--direction",
      "right",
      "--ratio",
      "0.3",
      "--cwd",
      "/tmp/project",
      "--focus",
    ]);
  });

  it("omits --ratio when a split ratio is not provided", async () => {
    const herdr = {
      json: mock(async (_args: readonly string[]) => ({
        result: {
          pane: {
            pane_id: "ws1-2",
            terminal_id: "term-2",
            workspace_id: "ws1",
            tab_id: "ws1:t1",
          },
        },
      })),
    } as unknown as Herdr;

    const panes = new Panes(herdr);

    await panes.split("ws1-1", {
      direction: "down",
      cwd: "/tmp/project",
      focus: false,
    });

    expect(herdr.json).toHaveBeenCalledWith([
      "pane",
      "split",
      "ws1-1",
      "--direction",
      "down",
      "--cwd",
      "/tmp/project",
      "--no-focus",
    ]);
  });
});
