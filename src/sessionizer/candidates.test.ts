import { describe, expect, it, mock } from "bun:test";

import type { SessionizerConfig } from "../config/config.ts";
import {
  discoverSessionizerCandidates,
  sessionizerCandidateFromRow,
  sessionizerCandidateRow,
} from "./candidates.ts";

function groupedConfig(): SessionizerConfig {
  return {
    sources: [
      {
        id: "git",
        label: "Git projects",
        kind: "git",
        roots: ["/root"],
        depth: 2,
        include_roots: false,
      },
      {
        id: "dirs",
        label: "Directories",
        kind: "directory",
        roots: ["/root"],
        depth: 2,
        include_roots: true,
      },
    ],
    layout: { placement: "overlay", focus: "shell" },
    tabs: [],
  };
}

describe("Sessionizer candidates", () => {
  it("annotates rows and maps opaque IDs back to structured candidates", () => {
    const candidates = discoverSessionizerCandidates(groupedConfig(), {
      listProjects: mock(() => []),
      listSourceEntries: mock((source) =>
        source.kind === "git" ? ["/root/repo"] : ["/root/docs"]
      ),
    });

    const rows = candidates.map(sessionizerCandidateRow);
    expect(rows).toEqual([
      "entry:0\t[dir]\tDirectories\t/root/docs\t/root/docs",
      "entry:1\t[git]\tGit projects\t/root/repo\t/root/repo",
      "entry:2\t[wt]\tGit sources\tOpen/create Git worktree…\t",
    ]);
    expect(sessionizerCandidateFromRow(rows[1]!, candidates)).toEqual(
      candidates[1]
    );
  });

  it("deduplicates canonical paths and prefers Git project semantics", () => {
    const candidates = discoverSessionizerCandidates(groupedConfig(), {
      listProjects: mock(() => []),
      listSourceEntries: mock(() => ["/root/shared"]),
    });

    expect(candidates).toEqual([
      {
        id: "entry:0",
        kind: "git-project",
        sourceLabel: "Git projects",
        path: "/root/shared",
      },
      {
        id: "entry:1",
        kind: "worktree-action",
        sourceLabel: "Git sources",
      },
    ]);
  });

  it("omits the worktree entry when there is no Git source", () => {
    const config = groupedConfig();
    config.sources = config.sources?.filter(
      (source) => source.kind === "directory"
    );

    const candidates = discoverSessionizerCandidates(config, {
      listProjects: mock(() => []),
      listSourceEntries: mock(() => ["/root/docs"]),
    });

    expect(candidates.map((candidate) => candidate.kind)).toEqual([
      "directory",
    ]);
  });

  it("keeps legacy projects on the legacy creation path", () => {
    const config: SessionizerConfig = {
      projects: { roots: ["/projects"], git_only: false, depth: 1 },
      layout: { placement: "overlay", focus: "shell" },
      tabs: [],
    };
    const listProjects = mock(() => ["/projects/notes"]);

    const candidates = discoverSessionizerCandidates(config, {
      listProjects,
      listSourceEntries: mock(() => []),
    });

    expect(listProjects).toHaveBeenCalledWith(
      config.projects.roots,
      config.projects
    );
    expect(candidates).toEqual([
      {
        id: "entry:0",
        kind: "legacy-project",
        annotation: "[directory]",
        sourceLabel: "Projects",
        path: "/projects/notes",
      },
    ]);
  });
});
