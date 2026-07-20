import type { Herdr } from "../client/herdr.ts";
import type { Pane } from "../client/types.ts";

export interface SplitOptions {
  direction: "right" | "down";
  ratio?: number;
  cwd?: string;
  focus?: boolean;
}

// Herdr spawns plugin panes (including this sessionizer overlay) in the
// current workspace with cwd set to the plugin root, so the plugin's own pane
// must never count as evidence of which path a workspace represents.
export function excludeSelfPane(
  panes: readonly Pane[],
  selfPaneId: string | undefined = process.env.HERDR_PANE_ID
): Pane[] {
  return panes.filter((pane) => pane.pane_id !== selfPaneId);
}

export class Panes {
  constructor(private readonly herdr: Herdr) {}

  async list(workspaceId?: string): Promise<Pane[]> {
    const args = ["pane", "list"];
    if (workspaceId) args.push("--workspace", workspaceId);
    const response = await this.herdr.json<{ result: { panes: Pane[] } }>(args);
    return response.result.panes;
  }

  async split(paneId: string, options: SplitOptions): Promise<Pane> {
    const args = ["pane", "split", paneId, "--direction", options.direction];
    if (options.ratio !== undefined)
      args.push("--ratio", String(options.ratio));
    if (options.cwd) args.push("--cwd", options.cwd);
    if (options.focus === false) args.push("--no-focus");
    else if (options.focus === true) args.push("--focus");

    const response = await this.herdr.json<{ result: { pane: Pane } }>(args);
    return response.result.pane;
  }

  async run(paneId: string, command: string): Promise<void> {
    await this.herdr.run(["pane", "run", paneId, command]);
  }

  async rename(paneId: string, label: string): Promise<void> {
    await this.herdr.run(["pane", "rename", paneId, label]);
  }
}
