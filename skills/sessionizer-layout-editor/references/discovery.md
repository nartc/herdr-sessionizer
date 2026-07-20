# Discovery configuration

Global config only — never add `[projects]` or `[[sources]]` to repo-local `.sessionizer/config.toml`.

Sessionizer supports two formats. Preserve the format already in use unless the user explicitly asks to migrate. When `[[sources]]` is present it takes precedence and `[projects]` is not required.

## Legacy projects (`[projects]`)

```toml
[projects]
roots = ["~/Projects", "~/Projects/github.com/*"]
git_only = true
depth = 1
```

| Field              | Behavior                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `roots`            | Parent folders or globs scanned by Sessionizer/Worktree and used as legacy new-directory bases; globs expand at use-time |
| `git_only = true`  | Only directories with `.git` metadata                                                                                    |
| `git_only = false` | Every immediate child folder under each root                                                                             |
| `depth`            | Levels below each root to scan when `git_only = true`; ignored when `git_only = false`                                   |

When editing legacy discovery:

- Preserve existing `roots`, `git_only`, and `depth` unless the user asks to change them
- Add or remove only the paths the user requested from `roots`

### Glob roots

A legacy `roots` entry may be a glob expression instead of a plain path. Supported metacharacters: `*`, `?`, `[`, `{` (as understood by `Bun.Glob`). Globs expand to directories **at use-time** — when the pickers scan, not when the config is loaded — so newly added directories are picked up without a config reload.

When to use each form (assuming the ghq convention `~/Projects/<host>/<owner>/<repo>`):

- Plain path (`~/Projects`) — flat host layouts, e.g. `aur.archlinux.org` packages sitting directly under the root.
- `*` — one level deep. `~/Projects/github.com/*` expands to owner directories; combined with `git_only = true` + `depth = 1` it returns the repos under each owner, not the owner folders themselves.
- `**` — recursive. `~/Projects/github.com/**` reaches nested repos at any depth.

Gotchas:

- Files matched by a glob are filtered out — only directories become bases.
- A zero-match glob contributes nothing (no error).
- A glob whose base directory is missing is logged and skipped; discovery continues with the remaining roots.
- `~` and leading `~/` are expanded before discovery.

## Grouped sources (`[[sources]]`)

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

| Field           | Behavior                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`            | Required stable identity; non-empty, unique, and free of control characters                                   |
| `label`         | Picker text; defaults to `id`                                                                                 |
| `kind`          | `git` or `directory`                                                                                          |
| `roots`         | One or more non-empty roots; `~` is expanded                                                                  |
| `depth`         | Positive integer; defaults to `1`                                                                             |
| `include_roots` | Controls directory root inclusion; defaults to `false`; omit for Git (`false` is tolerated but has no effect) |

Git sources reuse recursive Git project discovery, including legacy glob semantics. Directory roots are literal paths and use installed `fd` with its default hidden/ignore behavior. Missing roots are skipped; results are canonicalized, deduplicated, and sorted. Existing directory roots also become the eligible base choices for `sessionizer.new-directory`; Git roots are never used implicitly for directory creation.

`sessionizer.workspace-open` lists only already-open Herdr workspaces and focuses the selected one; it does not discover configured paths, create a workspace, or apply a layout. `sessionizer.open` flattens grouped discovery into one annotated picker with Git project and directory paths plus a single Git worktree entry when Git sources exist. It focuses an exact existing workspace when possible and only creates and bootstraps a layout when the selected path is not already represented. The Git worktree entry combines only `kind = "git"` sources and delegates to the existing repository/branch flow; directory sources never enter worktree discovery.

When editing grouped discovery:

- Keep IDs stable; labels may change independently
- Preserve source order and unrelated sources
- Use `include_roots` only for directory sources
- Keep discovery separate from `[layout]` and `[tabs.*]`
