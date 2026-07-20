import {
  listProjects,
  listSourceEntries,
  type ProjectDiscoveryOptions,
} from "../discovery/discovery.ts";

import type { SourceConfig } from "../config/config.ts";
import { loadConfig } from "../config/config.ts";
import { Herdr } from "../client/herdr.ts";
import { createProjectLayout } from "../layouts/project.ts";
import { Panes } from "../ops/panes.ts";
import { Tabs } from "../ops/tabs.ts";
import { Workspaces } from "../ops/workspaces.ts";
import { pick, type PickOptions } from "../ui/fzf.ts";
import { promptText } from "../ui/prompt.ts";
import { SESSIONIZER_PATH_PREVIEW } from "../ui/previews.ts";
import { runWorktree } from "../worktree/worktree.ts";
import {
  discoverSessionizerCandidates,
  SESSIONIZER_CANDIDATE_DELIMITER,
  sessionizerCandidateFromRow,
  sessionizerCandidateRow,
} from "./candidates.ts";
import {
  openDirectoryWorkspace,
  openGitProjectWorkspace,
  type WorkspaceActionRuntime,
} from "./workspace-actions.ts";

export interface SessionizerRuntime extends WorkspaceActionRuntime {
  pickRows(
    rows: readonly string[],
    options?: PickOptions
  ): Promise<string[] | null>;
  listProjects(
    roots: readonly string[],
    options?: ProjectDiscoveryOptions
  ): string[];
  listSourceEntries(source: SourceConfig): string[];
  openWorktreeFlow(): Promise<void>;
  exit(code: number): never;
}

export async function runSessionizer(
  runtime: SessionizerRuntime = createRuntime()
): Promise<void> {
  const candidates = discoverSessionizerCandidates(runtime.config, runtime);
  if (candidates.length === 0) {
    runtime.logger.error(
      "No projects or directories found in configured roots."
    );
    runtime.exit(1);
  }

  const selected = await runtime.pickRows(
    candidates.map(sessionizerCandidateRow),
    {
      prompt: "Open: ",
      header: "Enter open | Ctrl-/ preview | Esc cancel",
      delimiter: SESSIONIZER_CANDIDATE_DELIMITER,
      withNth: "4,2",
      scheme: "path",
      wrap: "char",
      bind: "ctrl-/:toggle-preview",
      preview: SESSIONIZER_PATH_PREVIEW,
      previewWindow: "down,40%,hidden",
    }
  );
  if (!selected || selected.length === 0) return;

  const candidate = sessionizerCandidateFromRow(selected[0]!, candidates);
  if (!candidate) {
    throw new Error("Selected Sessionizer entry was not recognized.");
  }

  if (candidate.kind === "worktree-action") {
    await runtime.openWorktreeFlow();
    return;
  }

  if (candidate.kind === "directory") {
    await openDirectoryWorkspace(runtime, candidate.path);
    return;
  }

  await openGitProjectWorkspace(runtime, candidate.path);
}

function createRuntime(): SessionizerRuntime {
  const herdr = new Herdr();
  const panes = new Panes(herdr);

  return {
    workspaces: new Workspaces(herdr),
    tabs: new Tabs(herdr),
    panes,
    config: loadConfig(),
    pickRows: pick,
    listProjects,
    listSourceEntries,
    listPanes: () => panes.list(),
    promptLabel: (defaultLabel) =>
      promptText(`Workspace label [${defaultLabel}]: `, defaultLabel),
    openWorktreeFlow: () => runWorktree([]),
    createLayout: createProjectLayout,
    logger: console,
    exit: (code) => process.exit(code),
  };
}

if (import.meta.main) {
  runSessionizer().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
