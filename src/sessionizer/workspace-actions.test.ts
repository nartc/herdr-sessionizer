import { describe, expect, it, mock } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import type { Workspace } from "../client/types.ts";
import type { SessionizerConfig } from "../config/config.ts";
import type { LayoutPanes, LayoutTabs } from "../layouts/project.ts";
import {
  openDirectoryWorkspace,
  openGitProjectWorkspace,
  type WorkspaceActionRuntime,
} from "./workspace-actions.ts";

function config(): SessionizerConfig {
  return {
    sources: [
      {
        id: "dirs",
        label: "Directories",
        kind: "directory",
        roots: ["/directories"],
        depth: 2,
        include_roots: true,
      },
    ],
    layout: { placement: "overlay", focus: "shell" },
    tabs: [],
  };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return { workspace_id: "ws1", label: "workspace", ...overrides };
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
  overrides: Partial<WorkspaceActionRuntime> = {}
): WorkspaceActionRuntime {
  return {
    workspaces: {
      list: mock(async () => []),
      create: mock(async () => workspace({ workspace_id: "ws-new" })),
      focus: mock(async () => {}),
    },
    tabs: tabs(),
    panes: panes(),
    config: config(),
    listPanes: mock(async () => []),
    promptLabel: mock(async (defaultLabel) => defaultLabel),
    createLayout: mock(async (created) => created),
    logger: { log: mock(() => {}), error: mock(() => {}) },
    ...overrides,
  };
}

describe("workspace actions", () => {
  it("reuses a workspace represented by pane cwd", async () => {
    const create = mock(async () => workspace());
    const focus = mock(async () => {});

    await openDirectoryWorkspace(
      runtime({
        workspaces: {
          list: mock(async () => [workspace()]),
          create,
          focus,
        },
        listPanes: mock(async () => [
          {
            pane_id: "p1",
            terminal_id: "term",
            workspace_id: "ws1",
            tab_id: "t1",
            cwd: "/directories/docs",
          },
        ]),
      }),
      "/directories/docs"
    );

    expect(focus).toHaveBeenCalledWith("ws1");
    expect(create).not.toHaveBeenCalled();
  });

  it("ignores the sessionizer's own pane when matching paths", async () => {
    const originalSelfPaneId = process.env.HERDR_PANE_ID;
    process.env.HERDR_PANE_ID = "ws1:overlay";
    const create = mock(async () => workspace({ workspace_id: "ws-new" }));
    const focus = mock(async () => {});

    try {
      await openDirectoryWorkspace(
        runtime({
          workspaces: {
            list: mock(async () => [workspace()]),
            create,
            focus,
          },
          listPanes: mock(async () => [
            {
              pane_id: "ws1:overlay",
              terminal_id: "term",
              workspace_id: "ws1",
              tab_id: "t1",
              cwd: "/directories/docs",
            },
          ]),
        }),
        "/directories/docs"
      );
    } finally {
      if (originalSelfPaneId === undefined) delete process.env.HERDR_PANE_ID;
      else process.env.HERDR_PANE_ID = originalSelfPaneId;
    }

    expect(create).toHaveBeenCalledWith({
      cwd: "/directories/docs",
      label: "docs",
      focus: false,
    });
    expect(focus).toHaveBeenCalledWith("ws-new");
  });

  it("matches symlink-equivalent paths", async () => {
    const actual = mkdtempSync(join(tmpdir(), "sessionizer-actual-"));
    const aliasParent = mkdtempSync(join(tmpdir(), "sessionizer-alias-"));
    const alias = join(aliasParent, "directory");
    symlinkSync(actual, alias, "dir");
    const focus = mock(async () => {});
    const create = mock(async () => workspace());

    try {
      await openDirectoryWorkspace(
        runtime({
          workspaces: {
            list: mock(async () => [workspace({ cwd: actual })]),
            create,
            focus,
          },
        }),
        alias
      );
      expect(focus).toHaveBeenCalledWith("ws1");
      expect(create).not.toHaveBeenCalled();
    } finally {
      rmSync(alias, { force: true });
      rmSync(aliasParent, { recursive: true, force: true });
      rmSync(actual, { recursive: true, force: true });
    }
  });

  it("does not treat worktree repo_root as the represented path", async () => {
    const create = mock(async () =>
      workspace({ workspace_id: "ws-new", cwd: "/directories/docs" })
    );

    await openDirectoryWorkspace(
      runtime({
        workspaces: {
          list: mock(async () => [
            workspace({ worktree: { repo_root: "/directories/docs" } }),
          ]),
          create,
          focus: mock(async () => {}),
        },
        promptLabel: mock(async () => "docs workspace"),
      }),
      "/directories/docs"
    );

    expect(create).toHaveBeenCalledWith({
      cwd: "/directories/docs",
      label: "docs_workspace",
      focus: false,
    });
  });

  it("uses the global layout and default label for arbitrary directories", async () => {
    const create = mock(async () =>
      workspace({ workspace_id: "ws-new", cwd: "/directories/my.docs" })
    );
    const createLayout = mock(async (created: Workspace) => created);
    const currentConfig = config();

    await openDirectoryWorkspace(
      runtime({
        config: currentConfig,
        workspaces: {
          list: mock(async () => []),
          create,
          focus: mock(async () => {}),
        },
        promptLabel: mock(async () => ""),
        createLayout,
      }),
      "/directories/my.docs"
    );

    expect(create).toHaveBeenCalledWith({
      cwd: "/directories/my.docs",
      label: "my_docs",
      focus: false,
    });
    expect(createLayout).toHaveBeenCalledWith(
      expect.anything(),
      "/directories/my.docs",
      currentConfig,
      expect.anything(),
      expect.anything()
    );
  });

  it("applies a repo-local layout override for Git projects", async () => {
    const project = mkdtempSync(join(tmpdir(), "sessionizer-project-"));
    mkdirSync(join(project, ".sessionizer"));
    writeFileSync(
      join(project, ".sessionizer", "config.toml"),
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "wiki"',
        'title = "wiki"',
        'command = "nvim"',
      ].join("\n")
    );
    const createLayout = mock(
      async (
        created: Workspace,
        _cwd: string,
        _config: SessionizerConfig,
        _tabs: LayoutTabs,
        _panes: LayoutPanes
      ) => created
    );

    try {
      await openGitProjectWorkspace(
        runtime({
          workspaces: {
            list: mock(async () => []),
            create: mock(async () => workspace({ cwd: project })),
            focus: mock(async () => {}),
          },
          createLayout,
        }),
        project
      );

      expect(createLayout.mock.calls[0]?.[2]).toEqual(
        expect.objectContaining({
          layout: { placement: "overlay", focus: "wiki" },
          tabs: [expect.objectContaining({ id: "wiki" })],
        })
      );
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
