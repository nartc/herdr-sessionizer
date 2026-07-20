import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, mock } from "bun:test";

import type {
  DirectorySourceConfig,
  GitSourceConfig,
  SourceConfig,
} from "../config/config.ts";
import {
  canonicalPath,
  expandHome,
  listExistingRoots,
  listProjects,
  listSourceEntries,
  normalizePath,
  sanitizeName,
  shellQuote,
  worktreeSlug,
} from "./discovery.ts";

// ── sanitizeName ──────────────────────────────────────────────

describe("sanitizeName", () => {
  it("preserves alphanumeric, underscore, and hyphen characters", () => {
    expect(sanitizeName("hello_world-123")).toBe("hello_world-123");
  });

  it("replaces spaces with underscores", () => {
    expect(sanitizeName("my branch")).toBe("my_branch");
  });

  it("replaces dots and slashes with underscores", () => {
    expect(sanitizeName("feature/feat.ui")).toBe("feature_feat_ui");
  });

  it("replaces special characters with underscores", () => {
    expect(sanitizeName("foo@bar!baz")).toBe("foo_bar_baz");
  });

  it("handles empty string", () => {
    expect(sanitizeName("")).toBe("");
  });
});

// ── normalizePath ──────────────────────────────────────────────

describe("normalizePath", () => {
  it("returns empty string for undefined", () => {
    expect(normalizePath(undefined)).toBe("");
  });

  it("returns empty string for empty string", () => {
    expect(normalizePath("")).toBe("");
  });

  it("strips trailing slashes", () => {
    expect(normalizePath("/home/user/projects/")).toBe("/home/user/projects");
  });

  it("strips multiple trailing slashes", () => {
    expect(normalizePath("/a/b///")).toBe("/a/b");
  });

  it("leaves paths without trailing slashes unchanged", () => {
    expect(normalizePath("/home/user/projects")).toBe("/home/user/projects");
  });

  it("preserves equivalent filesystem root spellings", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("///")).toBe("/");
  });
});

// ── expandHome ──────────────────────────────────────────────

describe("expandHome", () => {
  it("expands ~/ to the home directory", () => {
    const result = expandHome("~/Projects");
    expect(result).toStartWith("/");
    expect(result).toEndWith("/Projects");
    expect(result).not.toInclude("~");
  });

  it("leaves paths without ~ unchanged", () => {
    expect(expandHome("/absolute/path")).toBe("/absolute/path");
  });

  it("leaves relative paths without ~ unchanged", () => {
    expect(expandHome("relative/path")).toBe("relative/path");
  });

  it("expands only leading ~/", () => {
    const result = expandHome("~/foo");
    expect(result).toStartWith("/");
    expect(result).toEndWith("/foo");
  });

  it("expands a root equal to ~", () => {
    expect(expandHome("~")).toBe(process.env.HOME!);
  });
});

// ── shellQuote ──────────────────────────────────────────────

describe("shellQuote", () => {
  it("wraps a plain string in single quotes", () => {
    expect(shellQuote("/home/project")).toBe("'/home/project'");
  });

  it("escapes embedded single quotes", () => {
    const result = shellQuote("it's a test");
    expect(result).toStartWith("'");
    expect(result).toEndWith("'");
    expect(result).toInclude("'\\''");
  });

  it("handles empty string", () => {
    expect(shellQuote("")).toBe("''");
  });

  it("handles string with spaces", () => {
    expect(shellQuote("/a/b /c")).toBe("'/a/b /c'");
  });
});

// ── worktreeSlug ──────────────────────────────────────────────

describe("worktreeSlug", () => {
  it("replaces non-alphanumeric sequences with hyphens", () => {
    expect(worktreeSlug("feature/my branch")).toBe("feature-my-branch");
  });

  it("lowercases the result", () => {
    expect(worktreeSlug("FEATURE/BRANCH")).toBe("feature-branch");
  });

  it("strips leading and trailing hyphens", () => {
    expect(worktreeSlug("!feature!")).toBe("feature");
  });

  it("handles already-clean branch names", () => {
    expect(worktreeSlug("main")).toBe("main");
  });

  it("collapses multiple consecutive separators", () => {
    expect(worktreeSlug("feature@@branch..name")).toBe("feature-branch-name");
  });

  it("handles empty string", () => {
    expect(worktreeSlug("")).toBe("");
  });
});

// ── listProjects ──────────────────────────────────────────────

// Helper: create a sandbox with known subdirectories and a file
function setupSandbox(): string {
  const sandbox = mkdtempSync(
    join(tmpdir(), "herdr-sessionizer-test-discovery-")
  );
  mkdirSync(join(sandbox, "project-a"), { recursive: true });
  mkdirSync(join(sandbox, "project-b"), { recursive: true });
  mkdirSync(join(sandbox, "project-c"), { recursive: true });
  writeFileSync(join(sandbox, "not-a-project.txt"), "ignored");
  return sandbox;
}

describe("listProjects", () => {
  const sandbox = setupSandbox();

  it("lists immediate directories under the given roots", () => {
    const projects = listProjects([sandbox]);
    expect(projects).toHaveLength(3);
    expect(projects).toContain(join(sandbox, "project-a"));
    expect(projects).toContain(join(sandbox, "project-b"));
    expect(projects).toContain(join(sandbox, "project-c"));
  });

  it("excludes files (non-directories)", () => {
    const projects = listProjects([sandbox]);
    for (const p of projects) {
      expect(p.endsWith("not-a-project.txt")).toBe(false);
    }
  });

  it("skips non-existent base paths silently", () => {
    const projects = listProjects([sandbox, "/nonexistent/path"]);
    expect(projects).toHaveLength(3);
  });

  it("returns empty array when no bases exist", () => {
    expect(listProjects(["/nonexistent/path"])).toEqual([]);
  });

  it("returns results sorted alphabetically", () => {
    const projects = listProjects([sandbox]);
    for (let i = 1; i < projects.length; i++) {
      expect(projects[i]! >= projects[i - 1]!).toBe(true);
    }
  });

  it("discovers projects from multiple base roots", () => {
    const extraRoot = mkdtempSync(join(tmpdir(), "herdr-sessionizer-extra-"));
    mkdirSync(join(extraRoot, "project-d"), { recursive: true });

    try {
      const projects = listProjects([sandbox, extraRoot]);
      expect(projects).toHaveLength(4);
      expect(projects).toContain(join(extraRoot, "project-d"));
    } finally {
      rmSync(join(extraRoot, "project-d"), { recursive: true, force: true });
      rmSync(extraRoot, { recursive: true, force: true });
    }
  });

  it("filters to immediate git repos when git_only is enabled with default depth", () => {
    const repoRoot = join(sandbox, "repo-root");
    const nestedRepo = join(sandbox, "group", "nested-repo");
    mkdirSync(join(repoRoot, ".git"), { recursive: true });
    mkdirSync(join(nestedRepo, ".git"), { recursive: true });

    const projects = listProjects([sandbox], { git_only: true });

    expect(projects).toEqual([repoRoot]);
  });

  it("uses depth when git_only is enabled", () => {
    const nestedRepo = join(sandbox, "org", "team", "service");
    mkdirSync(join(nestedRepo, ".git"), { recursive: true });

    expect(listProjects([sandbox], { git_only: true, depth: 2 })).not.toContain(
      nestedRepo
    );
    expect(listProjects([sandbox], { git_only: true, depth: 3 })).toContain(
      nestedRepo
    );
  });

  it("includes symlinked git repos when git_only is enabled", () => {
    const external = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-external-repo-")
    );
    const link = join(sandbox, "linked-repo");
    mkdirSync(join(external, ".git"), { recursive: true });
    symlinkSync(external, link, "dir");

    try {
      expect(listProjects([sandbox], { git_only: true })).toContain(link);
    } finally {
      rmSync(link, { recursive: true, force: true });
      rmSync(external, { recursive: true, force: true });
    }
  });
});

// ── listProjects with globs ───────────────────────────────────

// Helper: create a sandbox with a/b/x/y layout, a nested project, and a
// file that globs must not surface as a project.
function setupGlobSandbox(): string {
  const sandbox = mkdtempSync(join(tmpdir(), "herdr-sessionizer-test-globs-"));
  for (const dir of ["a/x", "a/y", "b/x", "b/y", "a/nested/proj"]) {
    mkdirSync(join(sandbox, dir), { recursive: true });
  }
  writeFileSync(join(sandbox, "a", "globmatch.txt"), "ignored");
  return sandbox;
}

describe("listProjects with globs", () => {
  const sandbox = setupGlobSandbox();

  it("expands `*` over owners and scans their children", () => {
    const projects = listProjects([join(sandbox, "*")]);
    expect(projects).toHaveLength(5);
    expect(projects).toContain(join(sandbox, "a", "nested"));
    expect(projects).toContain(join(sandbox, "a", "x"));
    expect(projects).toContain(join(sandbox, "a", "y"));
    expect(projects).toContain(join(sandbox, "b", "x"));
    expect(projects).toContain(join(sandbox, "b", "y"));
  });

  it("expands `**` recursively, surfacing nested children", () => {
    // Create a child under a/nested/proj so `**` reaches it; remove after.
    const child = join(sandbox, "a", "nested", "proj", "child");
    mkdirSync(child, { recursive: true });
    try {
      const projects = listProjects([join(sandbox, "**")]);
      expect(projects).toContain(join(sandbox, "a", "nested", "proj"));
      expect(projects).toContain(child);
    } finally {
      rmSync(child, { recursive: true, force: true });
    }
  });

  it("returns an empty array for a zero-match glob", () => {
    expect(listProjects([join(sandbox, "no-such-prefix-*")])).toEqual([]);
  });

  it("excludes files matched by a glob", () => {
    // `a/*` matches globmatch.txt but only directories become bases; the
    // file is filtered out and discovery does not throw.
    const projects = listProjects([join(sandbox, "a", "*")]);
    expect(projects).toEqual([join(sandbox, "a", "nested", "proj")]);
    for (const p of projects) {
      expect(p.endsWith("globmatch.txt")).toBe(false);
    }
  });

  it("dedupes glob and plain roots that overlap", () => {
    const projects = listProjects([
      join(sandbox, "a", "*"),
      join(sandbox, "*"),
    ]);
    // a/* contributes a/nested/proj; * contributes the five child dirs;
    // no duplicates despite overlapping regions.
    expect(projects).toHaveLength(6);
    expect(new Set(projects).size).toBe(6);
  });

  it("does not throw when a glob base is missing and continues with the rest", () => {
    const projects = listProjects([
      join(sandbox, "does-not-exist", "*"),
      join(sandbox, "*"),
    ]);
    expect(projects).toHaveLength(5);
    expect(projects).toContain(join(sandbox, "a", "x"));
  });

  it("composes glob expansion with git_only and depth (ghq layout)", () => {
    // Fresh sandbox modelling <host>/<owner>/<repo> with a non-repo child
    // that git_only must skip.
    const hostRoot = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-test-globs-ghq-")
    );
    mkdirSync(join(hostRoot, "owner-a", "repo-x", ".git"), { recursive: true });
    mkdirSync(join(hostRoot, "owner-b", "repo-y", ".git"), { recursive: true });
    mkdirSync(join(hostRoot, "owner-a", "not-a-repo"), { recursive: true });

    try {
      const projects = listProjects([join(hostRoot, "*")], {
        git_only: true,
        depth: 1,
      });
      expect(projects).toEqual([
        join(hostRoot, "owner-a", "repo-x"),
        join(hostRoot, "owner-b", "repo-y"),
      ]);
      expect(projects).not.toContain(join(hostRoot, "owner-a"));
      expect(projects).not.toContain(join(hostRoot, "owner-b"));
      expect(projects).not.toContain(join(hostRoot, "owner-a", "not-a-repo"));
    } finally {
      rmSync(hostRoot, { recursive: true, force: true });
    }
  });
});

function source(
  kind: "git",
  roots: string[],
  overrides?: Partial<GitSourceConfig>
): GitSourceConfig;
function source(
  kind: "directory",
  roots: string[],
  overrides?: Partial<DirectorySourceConfig>
): DirectorySourceConfig;
function source(
  kind: SourceConfig["kind"],
  roots: string[],
  overrides: Partial<SourceConfig> = {}
): SourceConfig {
  const base = { id: kind, label: kind, roots, depth: 3 };
  if (kind === "git") {
    return {
      ...base,
      ...(overrides as Partial<GitSourceConfig>),
      kind,
      include_roots: false,
    };
  }
  return {
    ...base,
    ...(overrides as Partial<DirectorySourceConfig>),
    kind,
    include_roots:
      (overrides as Partial<DirectorySourceConfig>).include_roots ?? true,
  };
}

describe("listSourceEntries", () => {
  it("uses existing recursive discovery for Git sources without invoking fd", () => {
    const root = mkdtempSync(join(tmpdir(), "herdr-sessionizer-source-git-"));
    mkdirSync(join(root, "org", "repo", ".git"), { recursive: true });
    const runFd = mock(() => ({ exitCode: 0, stdout: "", stderr: "" }));

    try {
      expect(
        listSourceEntries(source("git", [root], { depth: 2 }), {
          fdBin: "/custom/fd",
          runFd,
        })
      ).toEqual([join(root, "org", "repo")]);
      expect(runFd).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("includes roots, forwards depth to fd, deduplicates, and sorts", () => {
    const root = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-source-directories-")
    );
    const childA = join(root, "a");
    const childB = join(root, "b");
    mkdirSync(childA);
    mkdirSync(childB);
    const runFd = mock(() => ({
      exitCode: 0,
      stdout: `${childB}/\0${childA}/\0${childA}/\0`,
      stderr: "",
    }));

    try {
      const entries = listSourceEntries(source("directory", [root]), {
        fdBin: "/custom/fd",
        runFd,
      });

      expect(runFd).toHaveBeenCalledWith([
        "/custom/fd",
        "--type",
        "directory",
        "--max-depth",
        "3",
        "--absolute-path",
        "--print0",
        ".",
        root,
      ]);
      expect(entries).toEqual([
        canonicalPath(root),
        canonicalPath(childA),
        canonicalPath(childB),
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("canonicalizes configured roots and fd output before deduplication", () => {
    const actual = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-source-canonical-")
    );
    const aliasParent = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-source-alias-")
    );
    const alias = join(aliasParent, "root");
    const child = join(actual, "child");
    mkdirSync(child);
    symlinkSync(actual, alias, "dir");

    try {
      expect(
        listSourceEntries(source("directory", [alias]), {
          fdBin: "/custom/fd",
          runFd: () => ({
            exitCode: 0,
            stdout: `${actual}/\0${child}/\0`,
            stderr: "",
          }),
        })
      ).toEqual([canonicalPath(actual), canonicalPath(child)]);
    } finally {
      rmSync(alias, { force: true });
      rmSync(aliasParent, { recursive: true, force: true });
      rmSync(actual, { recursive: true, force: true });
    }
  });

  it("skips missing roots without invoking fd", () => {
    const runFd = mock(() => ({ exitCode: 0, stdout: "", stderr: "" }));

    expect(
      listSourceEntries(source("directory", ["/definitely/missing/root"]), {
        fdBin: "/custom/fd",
        runFd,
      })
    ).toEqual([]);
    expect(runFd).not.toHaveBeenCalled();
  });

  it("does not include roots when include_roots is false", () => {
    const root = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-source-no-root-")
    );

    try {
      expect(
        listSourceEntries(
          source("directory", [root], { include_roots: false }),
          {
            fdBin: "/custom/fd",
            runFd: () => ({ exitCode: 0, stdout: "", stderr: "" }),
          }
        )
      ).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("surfaces fd failures with source and root context", () => {
    const root = mkdtempSync(
      join(tmpdir(), "herdr-sessionizer-source-failure-")
    );

    try {
      expect(() =>
        listSourceEntries(source("directory", [root], { id: "dirs" }), {
          fdBin: "/custom/fd",
          runFd: () => ({
            exitCode: 2,
            stdout: "",
            stderr: "permission denied",
          }),
        })
      ).toThrow(
        `Directory source 'dirs' failed for root '${root}' (fd exited 2): permission denied`
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("listExistingRoots", () => {
  it("expands globs, skips missing roots, canonicalizes, and deduplicates", () => {
    const parent = mkdtempSync(join(tmpdir(), "sessionizer-root-glob-"));
    const first = join(parent, "first");
    const second = join(parent, "second");
    const alias = join(parent, "alias");
    mkdirSync(first);
    mkdirSync(second);
    symlinkSync(first, alias, "dir");

    try {
      expect(
        listExistingRoots([join(parent, "*"), alias, join(parent, "missing")])
      ).toEqual([canonicalPath(first), canonicalPath(second)]);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it("treats grouped directory roots literally when glob expansion is disabled", () => {
    const parent = mkdtempSync(join(tmpdir(), "sessionizer-root-literal-"));
    const child = join(parent, "child");
    mkdirSync(child);

    try {
      expect(
        listExistingRoots([join(parent, "*")], { expandGlobs: false })
      ).toEqual([]);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
