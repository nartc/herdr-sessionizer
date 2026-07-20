import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import type { SessionizerConfig } from "../config/config.ts";
import { hasGroupedSources, loadConfig } from "../config/config.ts";
import { canonicalPath, listExistingRoots } from "../discovery/discovery.ts";
import { Herdr } from "../client/herdr.ts";
import { createProjectLayout } from "../layouts/project.ts";
import { Panes } from "../ops/panes.ts";
import { Tabs } from "../ops/tabs.ts";
import { Workspaces } from "../ops/workspaces.ts";
import { pick, type PickOptions } from "../ui/fzf.ts";
import { promptText } from "../ui/prompt.ts";
import { DIRECTORY_BASE_PREVIEW } from "../ui/previews.ts";
import { rowField } from "../ui/workspace-row.ts";
import {
  openDirectoryWorkspace,
  type WorkspaceActionRuntime,
} from "./workspace-actions.ts";

const BASE_ROW_DELIMITER = "\t";

export interface DirectoryBase {
  id: string;
  sourceLabel: string;
  path: string;
}

export interface NewDirectoryRuntime extends WorkspaceActionRuntime {
  pickRows(
    rows: readonly string[],
    options?: PickOptions
  ): Promise<string[] | null>;
  promptDirectoryName(): Promise<string>;
  listBases(config: SessionizerConfig): DirectoryBase[];
  makeDirectory(path: string): void;
  exit(code: number): never;
}

export async function runNewDirectory(
  runtime: NewDirectoryRuntime = createRuntime()
): Promise<void> {
  const bases = runtime.listBases(runtime.config);
  if (bases.length === 0) {
    runtime.logger.error("No existing directory roots are configured.");
    runtime.exit(1);
  }

  const selected = await runtime.pickRows(bases.map(directoryBaseRow), {
    prompt: "Base directory: ",
    header: "Select where to create one new child directory",
    delimiter: BASE_ROW_DELIMITER,
    withNth: "2,3",
    preview: DIRECTORY_BASE_PREVIEW,
    previewWindow: "right:50%",
  });
  if (!selected || selected.length === 0) return;

  const base = directoryBaseFromRow(selected[0]!, bases);
  if (!base) throw new Error("Selected base directory was not recognized.");

  const name = validateDirectoryName(await runtime.promptDirectoryName());
  const canonicalBase = canonicalPath(base.path);
  const target = join(canonicalBase, name);
  if (dirname(target) !== canonicalBase) {
    throw new Error(
      "The new directory must be an immediate child of the base."
    );
  }
  if (existsSync(target)) {
    throw new Error(`Path already exists: ${target}`);
  }

  try {
    runtime.makeDirectory(target);
  } catch (error) {
    throw new Error(
      `Could not create directory '${target}': ${error instanceof Error ? error.message : error}`
    );
  }

  try {
    await openDirectoryWorkspace(runtime, target, {
      label: name,
      promptForLabel: false,
    });
  } catch (error) {
    throw new Error(
      `Directory '${target}' was created, but its workspace could not be opened: ${error instanceof Error ? error.message : error}`
    );
  }
}

export function listDirectoryBases(config: SessionizerConfig): DirectoryBase[] {
  const entries: Array<{ sourceLabel: string; path: string }> = [];

  if (hasGroupedSources(config)) {
    for (const source of config.sources) {
      if (source.kind !== "directory") continue;
      for (const path of listExistingRoots(source.roots, {
        expandGlobs: false,
      })) {
        entries.push({ sourceLabel: source.label, path });
      }
    }
  } else {
    for (const path of listExistingRoots(config.projects.roots)) {
      entries.push({ sourceLabel: "Projects", path });
    }
  }

  const seen = new Set<string>();
  return entries
    .sort((left, right) => left.path.localeCompare(right.path))
    .flatMap((entry) => {
      const key = canonicalPath(entry.path);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ id: `base:${seen.size - 1}`, ...entry }];
    });
}

export function validateDirectoryName(input: string): string {
  const name = input.trim();
  if (!name) throw new Error("Directory name cannot be empty.");
  if (name === "." || name === "..") {
    throw new Error("Directory name cannot be '.' or '..'.");
  }
  if (/[\\/]/.test(name)) {
    throw new Error("Directory name must be one path component.");
  }
  if (/\p{Cc}/u.test(name)) {
    throw new Error("Directory name cannot contain control characters.");
  }
  return name;
}

function directoryBaseRow(base: DirectoryBase): string {
  return [
    base.id,
    rowField(base.sourceLabel),
    rowField(base.path),
    rowField(base.path),
  ].join(BASE_ROW_DELIMITER);
}

function directoryBaseFromRow(
  row: string,
  bases: readonly DirectoryBase[]
): DirectoryBase | undefined {
  const id = row.split(BASE_ROW_DELIMITER)[0];
  return bases.find((base) => base.id === id);
}

function createRuntime(): NewDirectoryRuntime {
  const herdr = new Herdr();
  const panes = new Panes(herdr);
  return {
    workspaces: new Workspaces(herdr),
    tabs: new Tabs(herdr),
    panes,
    config: loadConfig(),
    pickRows: pick,
    listPanes: () => panes.list(),
    promptLabel: async (defaultLabel) => defaultLabel,
    promptDirectoryName: () => promptText("New directory name: "),
    listBases: listDirectoryBases,
    makeDirectory: (path) => mkdirSync(path),
    createLayout: createProjectLayout,
    logger: console,
    exit: (code) => process.exit(code),
  };
}

if (import.meta.main) {
  runNewDirectory().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
