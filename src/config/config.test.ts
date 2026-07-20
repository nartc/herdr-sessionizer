import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  loadConfig,
  REPO_LAYOUT_CONFIG_RELATIVE,
  resolveLayoutConfig,
  resolveRepoLayoutPath,
  type SessionizerConfig,
} from "./config.ts";

function globalConfig(): SessionizerConfig {
  return {
    projects: { roots: ["/projects"], git_only: false, depth: 1 },
    layout: { placement: "overlay", focus: "editor" },
    tabs: [
      {
        id: "dev",
        label: "dev",
        panes: [
          { id: "editor", title: "nvim", command: "nvim" },
          {
            id: "agent",
            from: "editor",
            title: "agent",
            split: "right",
            command: "opencode",
          },
        ],
      },
    ],
  };
}

function projectConfig(config: SessionizerConfig) {
  if (!config.projects) {
    throw new Error("expected legacy project config");
  }
  return config.projects;
}

function groupedConfig(): SessionizerConfig {
  return {
    sources: [
      {
        id: "directories",
        label: "Directories",
        kind: "directory",
        roots: ["/directories"],
        depth: 3,
        include_roots: true,
      },
    ],
    layout: { placement: "overlay", focus: "editor" },
    tabs: globalConfig().tabs,
  };
}

function writeRepoLayout(repoRoot: string, contents: string): string {
  const configDir = join(repoRoot, ".sessionizer");
  mkdirSync(configDir, { recursive: true });
  const configPath = join(configDir, "config.toml");
  writeFileSync(configPath, contents, "utf-8");
  return configPath;
}

function minimalGlobalConfig(projects: string[]): string {
  return [
    "[projects]",
    ...projects,
    "",
    "[layout]",
    'placement = "overlay"',
    'focus = "editor"',
    "",
    "[tabs.dev]",
    'label = "dev"',
    "",
    "[[tabs.dev.panes]]",
    'id = "editor"',
    'title = "nvim"',
    'command = "nvim"',
    "",
  ].join("\n");
}

function groupedGlobalConfig(discovery: string[]): string {
  return [
    ...discovery,
    "",
    "[layout]",
    'placement = "overlay"',
    'focus = "editor"',
    "",
    "[tabs.dev]",
    'label = "dev"',
    "",
    "[[tabs.dev.panes]]",
    'id = "editor"',
    'title = "nvim"',
    'command = "nvim"',
    "",
  ].join("\n");
}

function withPluginConfigDir<T>(callback: (dir: string) => T): T {
  const previous = process.env.HERDR_PLUGIN_CONFIG_DIR;
  const dir = mkdtempSync(join(tmpdir(), "sessionizer-config-"));
  process.env.HERDR_PLUGIN_CONFIG_DIR = dir;

  try {
    return callback(dir);
  } finally {
    if (previous === undefined) {
      delete process.env.HERDR_PLUGIN_CONFIG_DIR;
    } else {
      process.env.HERDR_PLUGIN_CONFIG_DIR = previous;
    }
  }
}

describe("loadConfig", () => {
  it("defaults git_only to false when omitted from an existing config", () => {
    withPluginConfigDir((dir) => {
      writeFileSync(
        join(dir, "config.toml"),
        minimalGlobalConfig(['roots = ["~/Projects"]']),
        "utf-8"
      );

      const config = loadConfig();

      expect(projectConfig(config).git_only).toBe(false);
      expect(projectConfig(config).depth).toBe(1);
    });
  });

  it("defaults git_only to true for a newly generated global config", () => {
    withPluginConfigDir(() => {
      const config = loadConfig();

      expect(projectConfig(config).git_only).toBe(true);
      expect(projectConfig(config).depth).toBe(1);
    });
  });

  it("loads git_only before depth from project config", () => {
    withPluginConfigDir((dir) => {
      writeFileSync(
        join(dir, "config.toml"),
        minimalGlobalConfig([
          'roots = ["~/Projects"]',
          "git_only = true",
          "depth = 3",
        ]),
        "utf-8"
      );

      const config = loadConfig();

      expect(projectConfig(config).git_only).toBe(true);
      expect(projectConfig(config).depth).toBe(3);
    });
  });

  it("loads sources without requiring legacy projects", () => {
    withPluginConfigDir((dir) => {
      writeFileSync(
        join(dir, "config.toml"),
        groupedGlobalConfig([
          "[[sources]]",
          'id = "git"',
          'label = "Git projects"',
          'kind = "git"',
          'roots = ["~/code", "~/.local/share"]',
          "depth = 3",
          "",
          "[[sources]]",
          'id = "directories"',
          'kind = "directory"',
          'roots = ["~/.config"]',
          "include_roots = true",
        ]),
        "utf-8"
      );

      const config = loadConfig();

      expect(config.projects).toBeUndefined();
      expect(config.sources).toEqual([
        {
          id: "git",
          label: "Git projects",
          kind: "git",
          roots: [
            join(process.env.HOME!, "code"),
            join(process.env.HOME!, ".local/share"),
          ],
          depth: 3,
          include_roots: false,
        },
        {
          id: "directories",
          label: "directories",
          kind: "directory",
          roots: [join(process.env.HOME!, ".config")],
          depth: 1,
          include_roots: true,
        },
      ]);
    });
  });

  it("uses grouped sources when legacy projects are also present", () => {
    withPluginConfigDir((dir) => {
      writeFileSync(
        join(dir, "config.toml"),
        groupedGlobalConfig([
          "[projects]",
          "roots = []",
          "",
          "[[sources]]",
          'id = "git"',
          'kind = "git"',
          'roots = ["~/code"]',
        ]),
        "utf-8"
      );

      const config = loadConfig();

      expect(config.projects).toBeUndefined();
      expect(config.sources?.map((source) => source.id)).toEqual(["git"]);
    });
  });

  const invalidSources = [
    {
      name: "empty source ids",
      lines: [
        "[[sources]]",
        'id = "   "',
        'kind = "git"',
        'roots = ["~/code"]',
      ],
      message: "Source 1 must define a non-empty id.",
    },
    {
      name: "control characters in source ids",
      lines: [
        "[[sources]]",
        'id = "git\\tprimary"',
        'kind = "git"',
        'roots = ["~/code"]',
      ],
      message: "Source 1 id cannot contain control characters.",
    },
    {
      name: "duplicate source ids",
      lines: [
        "[[sources]]",
        'id = "git"',
        'kind = "git"',
        'roots = ["~/code"]',
        "",
        "[[sources]]",
        'id = " git "',
        'kind = "directory"',
        'roots = ["~/.config"]',
      ],
      message: "Config has duplicate source id 'git'.",
    },
    {
      name: "invalid source kinds",
      lines: [
        "[[sources]]",
        'id = "all"',
        'kind = "folder"',
        'roots = ["~/code"]',
      ],
      message: "Source 'all' kind must be 'git' or 'directory'.",
    },
    {
      name: "empty source roots",
      lines: ["[[sources]]", 'id = "all"', 'kind = "directory"', "roots = []"],
      message: "Source 'all' must define at least one non-empty root.",
    },
    {
      name: "invalid source depth",
      lines: [
        "[[sources]]",
        'id = "all"',
        'kind = "directory"',
        'roots = ["~/code"]',
        "depth = 0",
      ],
      message: "Source 'all' depth must be an integer >= 1.",
    },
    {
      name: "non-boolean include_roots",
      lines: [
        "[[sources]]",
        'id = "all"',
        'kind = "directory"',
        'roots = ["~/code"]',
        'include_roots = "yes"',
      ],
      message: "Source 'all' include_roots must be a boolean.",
    },
    {
      name: "include_roots on Git sources",
      lines: [
        "[[sources]]",
        'id = "git"',
        'kind = "git"',
        'roots = ["~/code"]',
        "include_roots = true",
      ],
      message:
        "Source 'git' include_roots=true is only supported for kind 'directory'.",
    },
  ];

  for (const invalid of invalidSources) {
    it(`rejects ${invalid.name}`, () => {
      withPluginConfigDir((dir) => {
        writeFileSync(
          join(dir, "config.toml"),
          groupedGlobalConfig(invalid.lines),
          "utf-8"
        );

        expect(() => loadConfig()).toThrow(invalid.message);
      });
    });
  }
});

describe("resolveLayoutConfig", () => {
  it("uses repo-local focus and tabs when override exists", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "agent"',
        'from = "git"',
        'title = "agent"',
        'split = "right"',
        "ratio = 0.3",
        'command = "pi"',
        "",
      ].join("\n")
    );

    const resolved = resolveLayoutConfig(repoRoot, globalConfig());

    expect(resolved.layout.placement).toBe("overlay");
    expect(resolved.layout.focus).toBe("wiki");
    expect(resolved.tabs).toEqual([
      {
        id: "wiki",
        label: "wiki",
        panes: [
          {
            id: "git",
            from: undefined,
            title: "lazygit",
            split: undefined,
            command: "lazygit",
            accept_command_override: false,
          },
          {
            id: "agent",
            from: "git",
            title: "agent",
            split: "right",
            ratio: 0.3,
            command: "pi",
            accept_command_override: false,
          },
        ],
      },
    ]);
    expect(resolved.projects).toEqual(globalConfig().projects);
    expect(configPath).toBe(resolveRepoLayoutPath(repoRoot));
    expect(REPO_LAYOUT_CONFIG_RELATIVE).toBe(".sessionizer/config.toml");
  });

  it("preserves grouped sources through repo-local layout overrides", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "shell"',
        'title = "shell"',
        'command = ""',
      ].join("\n")
    );

    const global = groupedConfig();
    const resolved = resolveLayoutConfig(repoRoot, global);

    expect(resolved.sources).toEqual(global.sources);
    expect(resolved.projects).toBeUndefined();
    expect(resolved.layout.focus).toBe("wiki");
  });

  it("falls back to global focus and tabs when override is missing", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));

    const resolved = resolveLayoutConfig(repoRoot, globalConfig());

    expect(resolved).toEqual(globalConfig());
  });

  it("throws with the repo-local path when TOML is invalid", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(repoRoot, "not valid toml [[[");

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      configPath
    );
  });

  it("throws with the repo-local path when focus is missing", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Repo layout config must define [layout].focus. (${configPath})`
    );
  });

  it("throws with the repo-local path when tabs are missing", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      ["[layout]", 'focus = "wiki"', ""].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Config must define at least one [tabs.<name>] section. (${configPath})`
    );
  });

  it("throws with the repo-local path when a ratio is not numeric", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "agent"',
        'from = "git"',
        'title = "agent"',
        'split = "right"',
        'ratio = "narrow"',
        'command = "pi"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Tab 'wiki' pane 2 ratio must be a finite number between 0 and 1. (${configPath})`
    );
  });

  it("throws with the repo-local path when a ratio is out of range", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "agent"',
        'from = "git"',
        'title = "agent"',
        'split = "right"',
        "ratio = 1.2",
        'command = "pi"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Tab 'wiki' pane 2 ratio must be greater than 0 and less than 1. (${configPath})`
    );
  });

  it("throws with the repo-local path when a ratio is exactly zero", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "agent"',
        'from = "git"',
        'title = "agent"',
        'split = "right"',
        "ratio = 0",
        'command = "pi"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Tab 'wiki' pane 2 ratio must be greater than 0 and less than 1. (${configPath})`
    );
  });

  it("throws with the repo-local path when a ratio is exactly one", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        'command = "lazygit"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "agent"',
        'from = "git"',
        'title = "agent"',
        'split = "right"',
        "ratio = 1",
        'command = "pi"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Tab 'wiki' pane 2 ratio must be greater than 0 and less than 1. (${configPath})`
    );
  });

  it("throws with the repo-local path when the first pane sets a ratio", () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "sessionizer-repo-"));
    const configPath = writeRepoLayout(
      repoRoot,
      [
        "[layout]",
        'focus = "wiki"',
        "",
        "[tabs.wiki]",
        'label = "wiki"',
        "",
        "[[tabs.wiki.panes]]",
        'id = "git"',
        'title = "lazygit"',
        "ratio = 0.5",
        'command = "lazygit"',
        "",
      ].join("\n")
    );

    expect(() => resolveLayoutConfig(repoRoot, globalConfig())).toThrow(
      `Tab 'wiki' cannot set 'ratio' on its first pane. (${configPath})`
    );
  });
});
