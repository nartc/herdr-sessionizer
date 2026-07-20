import { describe, expect, it, mock } from "bun:test";

import type { Workspace } from "../client/types.ts";
import type { SessionizerConfig } from "../config/config.ts";
import type { LayoutPanes, LayoutTabs } from "../layouts/project.ts";
import { runSessionizer, type SessionizerRuntime } from "./sessionizer.ts";

function groupedConfig(): SessionizerConfig {
  return {
    sources: [
      {
        id: "git",
        label: "Git projects",
        kind: "git",
        roots: ["/projects"],
        depth: 3,
        include_roots: false,
      },
      {
        id: "directories",
        label: "Directories",
        kind: "directory",
        roots: ["/directories"],
        depth: 3,
        include_roots: true,
      },
    ],
    layout: { placement: "overlay", focus: "shell" },
    tabs: [],
  };
}

function legacyConfig(): SessionizerConfig {
  return {
    projects: { roots: ["/projects"], git_only: false, depth: 1 },
    layout: { placement: "overlay", focus: "shell" },
    tabs: [],
  };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    workspace_id: "ws1",
    label: "workspace",
    tab_count: 1,
    pane_count: 1,
    ...overrides,
  };
}

function tabs(): LayoutTabs {
  return {
    create: mock(async () => ({ tab_id: "ws:t1", workspace_id: "ws" })),
    rename: mock(async () => {}),
    focus: mock(async () => {}),
  };
}

function panes(): LayoutPanes {
  return {
    split: mock(async () => ({
      pane_id: "ws:p1",
      terminal_id: "term",
      workspace_id: "ws",
      tab_id: "ws:t1",
    })),
    run: mock(async () => {}),
    rename: mock(async () => {}),
  };
}

function runtime(
  overrides: Partial<SessionizerRuntime> = {}
): SessionizerRuntime {
  return {
    workspaces: {
      list: mock(async () => []),
      create: mock(async () => workspace({ workspace_id: "ws-new" })),
      focus: mock(async () => {}),
    },
    tabs: tabs(),
    panes: panes(),
    config: groupedConfig(),
    pickRows: mock(async () => null),
    listProjects: mock(() => []),
    listSourceEntries: mock((source) =>
      source.kind === "git" ? ["/projects/repo"] : ["/directories/docs"]
    ),
    listPanes: mock(async () => []),
    promptLabel: mock(async (defaultLabel) => defaultLabel),
    openWorktreeFlow: mock(async () => {}),
    createLayout: mock(async (created) => created),
    logger: { log: mock(() => {}), error: mock(() => {}) },
    exit: (code) => {
      throw new Error(`unexpected exit ${code}`);
    },
    ...overrides,
  };
}

function selectRowContaining(text: string) {
  return mock(async (rows: readonly string[]) => {
    const row = rows.find((candidate) => candidate.includes(text));
    if (!row) throw new Error(`missing picker row containing '${text}'`);
    return [row];
  });
}

describe("runSessionizer", () => {
  it("opens one annotated picker and creates the selected Git project", async () => {
    const create = mock(async () =>
      workspace({ workspace_id: "ws-git", cwd: "/projects/repo" })
    );
    const focus = mock(async () => {});
    const createLayout = mock(async (created: Workspace) => created);
    const pickRows = selectRowContaining("[git]");

    await runSessionizer(
      runtime({
        pickRows,
        workspaces: { list: mock(async () => []), create, focus },
        createLayout,
      })
    );

    expect(pickRows).toHaveBeenCalledTimes(1);
    expect(pickRows).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.stringContaining("[git]\tGit projects\t/projects/repo"),
        expect.stringContaining("[dir]\tDirectories\t/directories/docs"),
        expect.stringContaining("[wt]\tGit sources"),
      ]),
      expect.objectContaining({
        header: "Enter open | Ctrl-/ preview | Esc cancel",
        withNth: "4,2",
        scheme: "path",
        wrap: "char",
        bind: "ctrl-/:toggle-preview",
        previewWindow: "down,40%,hidden",
      })
    );
    expect(create).toHaveBeenCalledWith({
      cwd: "/projects/repo",
      label: "repo",
      focus: false,
    });
    expect(createLayout).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith("ws-git");
  });

  it("hides a redundant source label when grouped config has one source", async () => {
    const config = groupedConfig();
    config.sources = config.sources?.filter(
      (source) => source.kind === "directory"
    );
    const pickRows = selectRowContaining("[dir]");

    await runSessionizer(
      runtime({
        config,
        pickRows,
        listSourceEntries: mock(() => ["/directories/docs"]),
        workspaces: {
          list: mock(async () => [
            workspace({ workspace_id: "ws-docs", cwd: "/directories/docs" }),
          ]),
          create: mock(async () => workspace()),
          focus: mock(async () => {}),
        },
      })
    );

    expect(pickRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ withNth: "4,2" })
    );
  });

  it("focuses an exact directory workspace without creating a duplicate", async () => {
    const create = mock(async () => workspace());
    const focus = mock(async () => {});

    await runSessionizer(
      runtime({
        pickRows: selectRowContaining("[dir]"),
        workspaces: {
          list: mock(async () => [
            workspace({ workspace_id: "ws-docs", cwd: "/directories/docs" }),
          ]),
          create,
          focus,
        },
      })
    );

    expect(focus).toHaveBeenCalledWith("ws-docs");
    expect(create).not.toHaveBeenCalled();
  });

  it("delegates the annotated worktree entry to the existing worktree flow", async () => {
    const openWorktreeFlow = mock(async () => {});

    await runSessionizer(
      runtime({
        pickRows: selectRowContaining("[wt]"),
        openWorktreeFlow,
      })
    );

    expect(openWorktreeFlow).toHaveBeenCalledTimes(1);
  });

  it("keeps legacy project creation semantics in the direct picker", async () => {
    const create = mock(async () =>
      workspace({ workspace_id: "ws-legacy", cwd: "/projects/notes" })
    );
    const createLayout = mock(async (created: Workspace) => created);
    const pickRows = selectRowContaining("/projects/notes");

    await runSessionizer(
      runtime({
        config: legacyConfig(),
        listProjects: mock(() => ["/projects/notes"]),
        pickRows,
        workspaces: {
          list: mock(async () => []),
          create,
          focus: mock(async () => {}),
        },
        createLayout,
      })
    );

    expect(pickRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ withNth: "4,2" })
    );
    expect(create).toHaveBeenCalledWith({
      cwd: "/projects/notes",
      label: "notes",
      focus: false,
    });
    expect(createLayout).toHaveBeenCalledTimes(1);
  });

  it("exits with a targeted error when configured roots discover nothing", async () => {
    const error = mock(() => {});

    const emptyConfig = groupedConfig();
    emptyConfig.sources = emptyConfig.sources?.filter(
      (source) => source.kind === "directory"
    );

    await expect(
      runSessionizer(
        runtime({
          config: emptyConfig,
          listSourceEntries: mock(() => []),
          logger: { log: mock(() => {}), error },
        })
      )
    ).rejects.toThrow("unexpected exit 1");

    expect(error).toHaveBeenCalledWith(
      "No projects or directories found in configured roots."
    );
  });
});
