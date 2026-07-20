# Sessionizer

Sessionizer is a [Herdr](https://herdr.dev/) plugin that uses fuzzy pickers to open projects and Git worktrees into configured workspaces.

![Sessionizer demo — fuzzy workspace picker with README preview](docs/assets/demo.gif)

- **Workspace** — select and focus an existing Herdr workspace without creating it or reapplying its layout
- **Open** — create or reuse a workspace from annotated Git project, directory, and worktree choices
- **New directory** — create one safe child directory under a configured root and open its workspace
- **Close workspace** — select a workspace to close, with deterministic handoff when closing the current one
- **Worktree** — create or reopen a Git worktree workspace

> **Platform:** macOS only for now. Tested on macOS; Linux support is planned.

## Inspiration

Inspired by [ThePrimeagen's tmux-sessionizer](https://github.com/ThePrimeagen/tmux-sessionizer): fuzzy-find a project, land in the right dev environment — but for Herdr workspaces instead of tmux sessions.

| [tmux-sessionizer](https://github.com/ThePrimeagen/tmux-sessionizer) | Sessionizer                    |
| -------------------------------------------------------------------- | ------------------------------ |
| `fzf` over project roots                                             | `fzf` over `projects.roots`    |
| tmux session                                                         | Herdr workspace                |
| tmux windows/panes                                                   | Sessionizer tab/pane layout    |
| tmux-only                                                            | Herdr-native + worktree picker |

## Requirements

Sessionizer does not install system tools for you.

- [Herdr](https://herdr.dev/) `>= 0.7.0`
- [Bun](https://bun.sh/) — plugin build and runtime
- [fzf](https://github.com/junegunn/fzf) `>= 0.54.0` — interactive pickers and wrapped path rows
- [fd](https://github.com/sharkdp/fd) — required only when using `kind = "directory"` sources

```sh
curl -fsSL https://bun.com/install | bash
brew install fzf fd
```

Optional: [bat](https://github.com/sharkdp/bat) for richer `README.md` previews (`brew install bat`). Directory previews use `eza` when available and fall back to `ls`. Sessionizer starts with the preview hidden; press <kbd>Ctrl</kbd>+<kbd>/</kbd> to toggle it below the path list.

## Setup

```sh
herdr plugin install andrewchng/herdr-sessionizer --yes
herdr plugin config-dir sessionizer
```

Wire keybindings in your Herdr config (see [Example keybindings](#example-keybindings)).

### Local development

```sh
bun install
herdr plugin link /path/to/herdr-sessionizer
```

After manifest or pane/action changes:

```sh
herdr plugin unlink sessionizer || true
herdr plugin link /path/to/herdr-sessionizer
```

## Usage

| Flow                           | Action                        |
| ------------------------------ | ----------------------------- |
| Focus an existing workspace    | `sessionizer.workspace-open`  |
| Annotated project/path picker  | `sessionizer.open`            |
| Create directory workspace     | `sessionizer.new-directory`   |
| Select and close workspace     | `sessionizer.close-workspace` |
| Direct worktree picker (alias) | `sessionizer.worktree-open`   |

```sh
herdr plugin action invoke sessionizer.workspace-open
herdr plugin action invoke sessionizer.open
herdr plugin action invoke sessionizer.new-directory
herdr plugin action invoke sessionizer.close-workspace
herdr plugin action invoke sessionizer.worktree-open
```

### UX flow

```text
Sessionizer workspace-open
  existing Herdr workspace ──Enter──> focus only

Sessionizer open
  path  [git] ──Enter──> focus existing path or create + repo layout
  path  [dir] ──Enter──> focus existing path or create + global layout
  Open/create Git worktree…  [wt] ──Enter──> native repository/branch flow

Sessionizer new-directory
  configured directory root ──Enter──> child name ──> mkdir + workspace

Sessionizer close-workspace
  non-current workspace ──Enter──> close
  current workspace ──Enter──> choose destination ──> focus destination + close
```

`sessionizer.workspace-open` builds its path-first list exclusively from `herdr workspace list`; it cannot discover or create a workspace. Long paths wrap, and <kbd>Ctrl</kbd>+<kbd>/</kbd> toggles the initially hidden bottom preview. Selecting a row only focuses its opaque Herdr workspace ID.

Grouped `[[sources]]` configuration produces one path-first fzf list. `[git]`, `[dir]`, and `[wt]` are compact type markers; source labels stay hidden so paths receive the maximum available width. Long paths wrap instead of clipping, and <kbd>Ctrl</kbd>+<kbd>/</kbd> toggles the initially hidden bottom preview. Git and directory paths are canonicalized and deduplicated; when both source kinds discover the same path, Git-project semantics win. The single `[wt]` entry keeps the initial picker fast and delegates to the existing worktree repository/branch flow. Worktree discovery combines only `kind = "git"` sources; directory sources are never offered as worktree repositories. Legacy `[projects]` configuration remains supported, and `sessionizer.worktree-open` remains available as a direct action for existing bindings and scripts.

| Selection                   | Result                                            |
| --------------------------- | ------------------------------------------------- |
| Existing workspace/checkout | Reopen as-is                                      |
| Local branch                | Create a worktree workspace for that branch       |
| Remote branch               | Create a local worktree from that remote branch   |
| <kbd>Esc</kbd> / no choices | Prompt for a new branch, then create the worktree |

See [Layout configuration](#layout-configuration) for when layout is applied.

### Example keybindings

Use separate Sessionizer bindings for existing workspaces, configured paths, and new directories while retaining Herdr's native Navigate mode and detailed navigator:

```text
~/.config/herdr/config.toml
```

```toml
[keys]
workspace_picker = "prefix+w"
goto = "prefix+g"
open_notification_target = "" # leave prefix+o unbound

[[keys.command]]
key = "prefix+ctrl+j"
type = "plugin_action"
command = "sessionizer.workspace-open"
description = "focus an existing workspace"

[[keys.command]]
key = "prefix+ctrl+o"
type = "plugin_action"
command = "sessionizer.open"
description = "open project, directory, or worktree"

[[keys.command]]
key = "prefix+ctrl+t"
type = "plugin_action"
command = "sessionizer.new-directory"
description = "create a directory workspace"

[[keys.command]]
key = "prefix+ctrl+k"
type = "plugin_action"
command = "sessionizer.close-workspace"
description = "select and close a workspace"
```

`prefix+ctrl+j` opens Sessionizer's existing-workspace-only picker, while `prefix+ctrl+o` opens the configured Git/directory/worktree picker and `prefix+ctrl+t` creates a child directory workspace. Native `prefix+w` remains available for Herdr's Navigate mode; press `g` there to open the richer floating navigator with workspace/tab/pane details and h/j/k/l navigation. Native `prefix+g` opens that same navigator directly. Closing a workspace uses `herdr workspace close`; it never calls `herdr worktree remove`, so a linked Git checkout is preserved.

## Discovery configuration

Sessionizer supports two additive discovery formats. Existing `[projects]` files keep their current behavior. To opt into the grouped source picker, define one or more `[[sources]]` entries; when present, they take precedence and `[projects]` is not required.

```toml
[[sources]]
id = "git"
label = "Git projects"
kind = "git"
roots = ["~/code", "~/.local/share"]
depth = 3

[[sources]]
id = "directories"
label = "Directories"
kind = "directory"
roots = ["~/code", "~/.config"]
depth = 3
include_roots = true
```

- `id` — required stable picker identity; IDs must be non-empty, unique, and free of control characters
- `label` — picker label; defaults to `id`
- `kind` — `git` or `directory`
- `roots` — one or more roots; `~` is expanded
- `depth` — positive integer, default `1`; roots are depth zero for directory sources
- `include_roots` — controls directory root inclusion, default `false`; omit it for Git sources (`false` is accepted but has no effect)

Git sources retain the existing recursive Git discovery and glob-root behavior. Directory source roots are literal paths: Sessionizer calls `fd` with its normal hidden/ignore rules, includes descendants through `depth`, optionally includes each configured root, skips missing roots, and deduplicates/sorts the result.

Selecting a Git project or directory first checks workspace-reported paths, pane `cwd`, and worktree checkout paths. The same canonical path, including a symlink alias, is focused without relayout. A newly opened directory prompts for a workspace label (defaulting to the sanitized basename), creates a Herdr workspace, and applies only the global layout. Git projects and worktrees continue to support repo-local layout overrides.

`sessionizer.new-directory` uses only configured `kind = "directory"` roots in grouped mode; legacy mode falls back to concrete `[projects].roots`. Missing roots are skipped. After selecting a base, enter exactly one new child name. Empty names, `.`/`..`, separators, NUL, and control characters are rejected; normal spaces, dots, and Unicode are preserved. Existing targets are never replaced, and a directory created before a later Herdr error is deliberately left in place.

The Git worktrees entry and direct Worktree action both combine all Git sources into the existing repository picker. A grouped config with no Git source cannot start interactive worktree discovery, but scripted `--project`/`--branch` usage remains available.

## Layout configuration

When Sessionizer **creates** a new project, directory, or worktree workspace, it applies the layout from `config.toml`. Existing workspaces are only focused — the layout is not reapplied.

```text
~/.config/herdr/plugins/config/sessionizer/config.toml
```

Created automatically on first run if missing.

If you want an agent to help edit either the global config or a repo-local override, see [Agent skills](#agent-skills).

### Example layout

```toml
[projects]
roots = ["~/Projects", "~/Workspace"]
git_only = true
depth = 1

[layout]
placement = "overlay"
focus = "editor"

[tabs.dev]
label = "dev"

[[tabs.dev.panes]]
id = "editor"
title = "nvim"
command = "nvim"

[[tabs.dev.panes]]
id = "agent"
from = "editor"
title = "agent"
split = "right"
ratio = 0.3
command = "opencode"

[[tabs.dev.panes]]
id = "git"
from = "editor"
title = "lazygit"
split = "down"
command = "lazygit"

[tabs.server]
label = "server"

[[tabs.server.panes]]
id = "server"
title = "server"
command = "npm run dev"
```

First tab shape:

```text
              dev
┌────────────────┬───────┐
│                │ agent │
│      nvim      │       │
├────────────────┤       │
│    lazygit     │       │
└────────────────┴───────┘
```

These diagrams show pane **titles**, not commands. Here, `ratio = 0.3` gives the new right-side `agent` pane 30% of the split width, leaving the `editor` side with the remaining 70%.

Second tab shape:

```text
   server
┌──────────────┐
│              │
│    server    │
│              │
└──────────────┘
```

- `[projects].roots` — legacy parent folders scanned by both pickers (plain paths; optional globs — see [Glob roots](#glob-roots-optional) below)
- `[projects].git_only` — legacy mode: `true` returns only directories with `.git` metadata; `false` lists all immediate child folders
- `[projects].depth` — legacy maximum levels below each root to scan when `git_only = true`; `1` means immediate children
- `[[sources]]` — opt-in grouped discovery described above; source configuration remains separate from layout configuration
- `[layout].placement` — how plugin panes open (`overlay` or `split`)
- `[layout].focus` — which tab or pane to focus after layout bootstrap
- `[tabs.<name>]` — one Herdr tab to create per section
- `[[tabs.<name>.panes]]` — panes inside the tab; `from` + `split` (`right` or `down`) define the split tree
- `ratio` — optional share for the newly created pane on the split axis
- `command` — exact command a pane runs (`nvim`, `pi`, `claude`, `opencode`, etc.)

Rules for `ratio`:

- only split-created panes may set it; the first/root pane in a tab cannot
- it must be a number greater than `0` and less than `1`
- it is local to that split at creation time, not a percentage of the whole tab
- if omitted, Herdr's default split sizing is used
- it applies only when the workspace is first bootstrapped, never when an existing workspace is reopened

### Glob roots (optional)

Globs in `roots` help when clones follow a nested layout — e.g. [ghq](https://github.com/motemen/ghq)'s `host/owner/repo` tree — and you do not want to list every owner folder:

```text
~/Projects/github.com/andrewchng/herdr-sessionizer
                 └── host ── owner ── repo
```

```toml
[projects]
roots = [
  "~/Projects/github.com/*",       # expands to each owner under github.com
  "~/Projects/aur.archlinux.org",  # plain path when repos sit flat under the host
]
git_only = true
depth = 1
```

With `git_only = true` and `depth = 1`, `~/Projects/github.com/*` lists repos inside each owner, not the owner folders themselves:

```text
~/Projects/github.com/
  andrewchng/
    herdr-sessionizer/   ← listed
    dotfiles/            ← listed
  motemen/
    ghq/                 ← listed
```

The picker shows `herdr-sessionizer`, `dotfiles`, and `ghq` — not `andrewchng` or `motemen`. Non-git folders (e.g. `not-a-repo/`) are skipped.

For recursive scans (e.g. mixed or deeply nested layouts), use `**` — `~/Projects/**` — instead of `*`.

### Per-repo layout overrides

A repository can override the layout for **new** workspace bootstrap. Put a repo-local layout config at:

```text
<project>/.sessionizer/config.toml
```

When Sessionizer or Worktree creates a new workspace at `cwd`, Sessionizer checks in this order:

1. `<cwd>/.sessionizer/config.toml` — if present, use its `[layout].focus` and `[tabs.*]` (full replacement; no merge with global tabs)
2. Global `config.toml` — default layout

`[projects]`, `[[sources]]`, and `[layout].placement` always come from the global config. Repo-local files may include discovery sections, but they are ignored. Invalid repo-local config fails with an error that names the file path.

| Event                                           | Layout source                                        |
| ----------------------------------------------- | ---------------------------------------------------- |
| Sessionizer creates a new Git project workspace | Repo override at picked `cwd`, else global default   |
| Sessionizer opens a new directory workspace     | Global default only                                  |
| Sessionizer creates a new child directory       | Global default only                                  |
| Worktree creates a new workspace                | Repo override at checkout `cwd`, else global default |
| Focus or reopen an existing workspace           | No relayout                                          |

#### Example repo override

A docs repo might skip the global `nvim + agent + lazygit` layout and open lazygit with an agent instead:

```toml
# my-docs-repo/.sessionizer/config.toml
[layout]
focus = "docs"

[tabs.docs]
label = "docs"

[[tabs.docs.panes]]
id = "git"
title = "lazygit"
command = "lazygit"

[[tabs.docs.panes]]
id = "agent"
from = "git"
title = "agent"
split = "right"
ratio = 0.3
command = "pi"
```

```text
             docs
┌────────────────┬───────┐
│                │ agent │
│    lazygit     │       │
│                │       │
└────────────────┴───────┘
```

Check `.sessionizer/config.toml` into the repo if you want the layout to travel with the project. Repos without it keep the global default.

## Agent skills

This repo ships skills for agents that support the `skills` ecosystem:

- **sessionizer-layout-editor** — global Sessionizer config, `projects.roots`, repo-local `.sessionizer/config.toml` overrides
- **sessionizer-gh-release** — ship a version (changelog, tag, GitHub release)

```sh
npx skills add andrewchng/herdr-sessionizer --list
npx skills add andrewchng/herdr-sessionizer --skill sessionizer-layout-editor -y -g
npx skills add andrewchng/herdr-sessionizer --skill sessionizer-gh-release -y -g
```

Example requests:

- "Add `~/Projects/github.com/*` to my Sessionizer project roots"
- "Add `~/Work` to my Sessionizer project roots"
- "Create a repo-local override for this repo with `lazygit` on the left and `copilot` on the right"
- "Update my global Sessionizer layout to focus the git pane"

## Development

See [CHANGELOG.md](CHANGELOG.md) for release history.

```sh
bun run typecheck
bun run test
bun run release -- <version> --dry-run
bun run release:tag -- <version> --dry-run
bun run release:notes -- <version>
bun run sessionizer
```

Use `bun run release -- <version>` on the release-prep branch to update version files, then run `bun run release:tag -- <version>` from merged `main` to create and push the annotated `v<version>` release tag.
