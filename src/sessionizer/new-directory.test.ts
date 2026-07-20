import { describe, expect, it, mock } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import type { Workspace } from "../client/types.ts";
import type { SessionizerConfig } from "../config/config.ts";
import type { LayoutPanes, LayoutTabs } from "../layouts/project.ts";
import { canonicalPath } from "../discovery/discovery.ts";
import {
  listDirectoryBases,
  runNewDirectory,
  type NewDirectoryRuntime,
  validateDirectoryName,
} from "./new-directory.ts";

function config(root = "/directories"): SessionizerConfig {
  return {
    sources: [
      {
        id: "git",
        label: "Git projects",
        kind: "git",
        roots: ["/git"],
        depth: 2,
        include_roots: false,
      },
      {
        id: "dirs",
        label: "Directories",
        kind: "directory",
        roots: [root],
        depth: 2,
        include_roots: true,
      },
    ],
    layout: { placement: "overlay", focus: "shell" },
    tabs: [],
  };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return { workspace_id: "ws-new", label: "new", ...overrides };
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
  root: string,
  overrides: Partial<NewDirectoryRuntime> = {}
): NewDirectoryRuntime {
  return {
    workspaces: {
      list: mock(async () => []),
      create: mock(async ({ cwd }) => workspace({ cwd })),
      focus: mock(async () => {}),
    },
    tabs: tabs(),
    panes: panes(),
    config: config(root),
    pickRows: mock(async (rows) => [rows[0]!]),
    listPanes: mock(async () => []),
    promptLabel: mock(async (defaultLabel) => defaultLabel),
    promptDirectoryName: mock(async () => "new docs"),
    listBases: listDirectoryBases,
    makeDirectory: mock((path) => mkdirSync(path)),
    createLayout: mock(async (created) => created),
    logger: { log: mock(() => {}), error: mock(() => {}) },
    exit: (code) => {
      throw new Error(`unexpected exit ${code}`);
    },
    ...overrides,
  };
}

describe("validateDirectoryName", () => {
  it("preserves ordinary spaces, dots, and Unicode", () => {
    expect(validateDirectoryName("  notes α.1  ")).toBe("notes α.1");
  });

  for (const input of ["", "   ", ".", "..", "a/b", "a\\b", "a\0b", "a\nb"]) {
    it(`rejects ${JSON.stringify(input)}`, () => {
      expect(() => validateDirectoryName(input)).toThrow();
    });
  }
});

describe("listDirectoryBases", () => {
  it("uses only existing grouped directory roots", () => {
    const directoryRoot = mkdtempSync(join(tmpdir(), "sessionizer-base-"));
    const gitRoot = mkdtempSync(join(tmpdir(), "sessionizer-git-base-"));
    const currentConfig = config(directoryRoot);
    if (currentConfig.sources) currentConfig.sources[0]!.roots = [gitRoot];

    try {
      expect(listDirectoryBases(currentConfig)).toEqual([
        {
          id: "base:0",
          sourceLabel: "Directories",
          path: canonicalPath(directoryRoot),
        },
      ]);
    } finally {
      rmSync(directoryRoot, { recursive: true, force: true });
      rmSync(gitRoot, { recursive: true, force: true });
    }
  });
});

describe("runNewDirectory", () => {
  it("creates one child before creating, laying out, and focusing its workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "sessionizer-new-dir-"));
    const events: string[] = [];
    const makeDirectory = mock((path: string) => {
      events.push(`mkdir:${path}`);
      mkdirSync(path);
    });
    const create = mock(async ({ cwd }: { cwd: string }) => {
      events.push(`create:${cwd}`);
      return workspace({ cwd });
    });
    const createLayout = mock(async (created: Workspace) => {
      events.push(`layout:${created.cwd}`);
      return created;
    });
    const focus = mock(async (workspaceId: string) => {
      events.push(`focus:${workspaceId}`);
    });

    try {
      await runNewDirectory(
        runtime(root, {
          makeDirectory,
          workspaces: { list: mock(async () => []), create, focus },
          createLayout,
        })
      );

      const target = join(canonicalPath(root), "new docs");
      expect(events).toEqual([
        `mkdir:${target}`,
        `create:${target}`,
        `layout:${target}`,
        "focus:ws-new",
      ]);
      expect(create).toHaveBeenCalledWith({
        cwd: target,
        label: "new_docs",
        focus: false,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses an existing target before mkdir or workspace creation", async () => {
    const root = mkdtempSync(join(tmpdir(), "sessionizer-existing-"));
    mkdirSync(join(root, "new docs"));
    const makeDirectory = mock(() => {});
    const create = mock(async () => workspace());

    try {
      await expect(
        runNewDirectory(
          runtime(root, {
            makeDirectory,
            workspaces: {
              list: mock(async () => []),
              create,
              focus: mock(async () => {}),
            },
          })
        )
      ).rejects.toThrow("Path already exists");
      expect(makeDirectory).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports and preserves a created directory after Herdr failure", async () => {
    const root = mkdtempSync(join(tmpdir(), "sessionizer-herdr-fail-"));
    const target = join(canonicalPath(root), "new docs");

    try {
      await expect(
        runNewDirectory(
          runtime(root, {
            workspaces: {
              list: mock(async () => []),
              create: mock(async () => {
                throw new Error("Herdr unavailable");
              }),
              focus: mock(async () => {}),
            },
          })
        )
      ).rejects.toThrow(
        `Directory '${target}' was created, but its workspace could not be opened`
      );
      expect(existsSync(target)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
