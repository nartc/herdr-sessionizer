import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

import type { SourceConfig } from "../config/config.ts";
import { resolveFdBin } from "../prerequisites/prerequisites.ts";

export interface ProjectDiscoveryOptions {
  git_only?: boolean;
  depth?: number;
}

export interface FdCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type FdRunner = (command: readonly string[]) => FdCommandResult;

export interface SourceDiscoveryOptions {
  fdBin?: string;
  runFd?: FdRunner;
}

/**
 * Detect glob metacharacters in a path segment.
 * Bun.Glob understands `*`, `?`, `[`, and `{`; their presence means the
 * entry must be expanded before the discovery loop treats it as a base.
 */
function hasGlobMeta(s: string): boolean {
  return /[*?[{]/.test(s);
}

/**
 * Enumerate project directories from a set of base root paths.
 * Scans each base for immediate child directories by default.
 */
export function listProjects(
  bases: readonly string[],
  options: ProjectDiscoveryOptions = {}
): string[] {
  const seen = new Set<string>();
  const gitOnly = options.git_only ?? false;

  for (const base of expandBasePaths(bases)) {
    if (!existsSync(base)) continue;

    if (gitOnly) {
      discoverGitProjects(base, options.depth ?? 1, seen);
      continue;
    }

    for (const path of listChildDirectories(base)) {
      seen.add(path);
    }
  }

  return [...seen].sort();
}

export interface ExistingRootOptions {
  expandGlobs?: boolean;
}

export function listExistingRoots(
  roots: readonly string[],
  options: ExistingRootOptions = {}
): string[] {
  const expanded = expandBasePaths(roots, options.expandGlobs ?? true);
  return [...new Set(expanded.filter(isDirectory).map(canonicalPath))].sort();
}

export function listSourceEntries(
  source: SourceConfig,
  options: SourceDiscoveryOptions = {}
): string[] {
  if (source.kind === "git") {
    return listProjects(source.roots, {
      git_only: true,
      depth: source.depth,
    });
  }

  const fdBin = resolveFdBin(options.fdBin);
  const runFd = options.runFd ?? defaultFdRunner;
  const seen = new Set<string>();

  for (const configuredRoot of source.roots) {
    const root = expandHome(configuredRoot);
    if (!isDirectory(root)) continue;

    if (source.include_roots) {
      seen.add(canonicalPath(root));
    }

    const command = [
      fdBin,
      "--type",
      "directory",
      "--max-depth",
      String(source.depth),
      "--absolute-path",
      "--print0",
      ".",
      root,
    ];
    const result = runFd(command);
    if (result.exitCode !== 0) {
      throw new Error(
        `Directory source '${source.id}' failed for root '${root}' (fd exited ${result.exitCode}): ${result.stderr.trim() || "(no stderr)"}`
      );
    }

    for (const path of result.stdout.split("\0")) {
      if (!path) continue;
      seen.add(canonicalPath(path));
    }
  }

  return [...seen].sort();
}

function expandBasePaths(
  bases: readonly string[],
  expandGlobs = true
): string[] {
  const expanded: string[] = [];
  for (const configuredBase of bases) {
    const base = expandHome(configuredBase);
    if (!expandGlobs || !hasGlobMeta(base)) {
      expanded.push(base);
      continue;
    }

    try {
      const matches = new Bun.Glob(base).scanSync({
        cwd: "/",
        absolute: true,
        onlyFiles: false,
        dot: false,
      });
      for (const path of matches) {
        try {
          if (statSync(path).isDirectory()) expanded.push(path);
        } catch {
          // Path vanished mid-scan; skip it.
        }
      }
    } catch (error) {
      console.error(
        `[sessionizer] glob pattern "${base}" failed: ${error instanceof Error ? error.message : error}`
      );
    }
  }
  return expanded;
}

function defaultFdRunner(command: readonly string[]): FdCommandResult {
  const result = Bun.spawnSync([...command], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const decoder = new TextDecoder();
  return {
    exitCode: result.exitCode,
    stdout: decoder.decode(result.stdout),
    stderr: decoder.decode(result.stderr),
  };
}

function stripTrailingDirectorySeparators(path: string): string {
  if (/^\/+$/u.test(path)) return "/";
  return path.replace(/\/+$/, "");
}

function discoverGitProjects(base: string, depth: number, seen: Set<string>) {
  const visited = new Set<string>();

  function visit(path: string, currentDepth: number) {
    if (currentDepth > depth || !isDirectory(path)) return;

    if (hasGitMetadata(path)) {
      seen.add(path);
      return;
    }

    const realPath = safeRealpath(path);
    if (realPath) {
      if (visited.has(realPath)) return;
      visited.add(realPath);
    }

    for (const child of listChildDirectories(path)) {
      visit(child, currentDepth + 1);
    }
  }

  for (const child of listChildDirectories(base)) {
    visit(child, 1);
  }
}

function listChildDirectories(path: string): string[] {
  try {
    return readdirSync(path, { withFileTypes: true })
      .map((entry) => join(path, entry.name))
      .filter(isDirectory);
  } catch {
    return [];
  }
}

function hasGitMetadata(path: string): boolean {
  return existsSync(join(path, ".git"));
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function safeRealpath(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/**
 * Replace characters that are invalid in Herdr workspace labels.
 */
export function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Normalize a filesystem path: strip trailing slashes, handle undefined.
 */
export function normalizePath(path: string | undefined): string {
  if (!path) return "";
  return stripTrailingDirectorySeparators(path);
}

/**
 * Canonicalize an existing filesystem path, falling back to normalized text.
 */
export function canonicalPath(path: string | undefined): string {
  const normalized = normalizePath(path);
  if (!normalized) return "";
  return safeRealpath(normalized) ?? normalized;
}

/**
 * Expand a leading `~` to the user's home directory.
 */
export function expandHome(value: string): string {
  if (value === "~") return homedir();
  return value.startsWith("~/") ? value.replace("~", homedir()) : value;
}

/**
 * Quote a string for safe shell use: wraps in single quotes and escapes
 * embedded single quotes per the standard `'\\''` pattern.
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Convert a branch name to a filesystem-safe slug.
 */
export function worktreeSlug(branch: string): string {
  return branch
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}
