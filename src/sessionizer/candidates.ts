import type { SessionizerConfig, SourceConfig } from "../config/config.ts";
import { hasGroupedSources } from "../config/config.ts";
import {
  canonicalPath,
  type ProjectDiscoveryOptions,
} from "../discovery/discovery.ts";
import { rowField } from "../ui/workspace-row.ts";

export const SESSIONIZER_CANDIDATE_DELIMITER = "\t";

export type SessionizerCandidate =
  | {
      id: string;
      kind: "git-project" | "directory";
      sourceLabel: string;
      path: string;
    }
  | {
      id: string;
      kind: "legacy-project";
      annotation: "[git project]" | "[directory]";
      sourceLabel: string;
      path: string;
    }
  | {
      id: string;
      kind: "worktree-action";
      sourceLabel: string;
    };

export interface SessionizerCandidateRuntime {
  listProjects(
    roots: readonly string[],
    options?: ProjectDiscoveryOptions
  ): string[];
  listSourceEntries(source: SourceConfig): string[];
}

export function discoverSessionizerCandidates(
  config: SessionizerConfig,
  runtime: SessionizerCandidateRuntime
): SessionizerCandidate[] {
  if (!hasGroupedSources(config)) {
    const annotation = config.projects.git_only
      ? "[git project]"
      : "[directory]";
    return runtime
      .listProjects(config.projects.roots, config.projects)
      .map((path, index) => ({
        id: `entry:${index}`,
        kind: "legacy-project" as const,
        annotation,
        sourceLabel: "Projects",
        path,
      }));
  }

  const byPath = new Map<
    string,
    {
      kind: "git-project" | "directory";
      sourceLabel: string;
      path: string;
    }
  >();

  for (const source of config.sources) {
    const kind = source.kind === "git" ? "git-project" : "directory";
    for (const path of runtime.listSourceEntries(source)) {
      const key = canonicalPath(path);
      const existing = byPath.get(key);
      if (
        !existing ||
        (existing.kind === "directory" && kind === "git-project")
      ) {
        byPath.set(key, { kind, sourceLabel: source.label, path });
      }
    }
  }

  const candidates: SessionizerCandidate[] = [...byPath.values()]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((candidate, index) => ({ id: `entry:${index}`, ...candidate }));

  if (config.sources.some((source) => source.kind === "git")) {
    candidates.push({
      id: `entry:${candidates.length}`,
      kind: "worktree-action",
      sourceLabel: "Git sources",
    });
  }

  return candidates;
}

export function sessionizerCandidateRow(
  candidate: SessionizerCandidate
): string {
  const annotation =
    candidate.kind === "git-project"
      ? "[git]"
      : candidate.kind === "directory"
        ? "[dir]"
        : candidate.kind === "legacy-project"
          ? candidate.annotation === "[git project]"
            ? "[git]"
            : "[dir]"
          : "[wt]";
  const display =
    candidate.kind === "worktree-action"
      ? "Open/create Git worktree…"
      : candidate.path;
  const previewPath =
    candidate.kind === "worktree-action" ? "" : candidate.path;

  return [
    candidate.id,
    annotation,
    rowField(candidate.sourceLabel),
    rowField(display),
    rowField(previewPath),
  ].join(SESSIONIZER_CANDIDATE_DELIMITER);
}

export function sessionizerCandidateFromRow(
  row: string,
  candidates: readonly SessionizerCandidate[]
): SessionizerCandidate | undefined {
  const id = row.split(SESSIONIZER_CANDIDATE_DELIMITER)[0];
  return candidates.find((candidate) => candidate.id === id);
}
