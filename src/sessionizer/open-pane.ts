export {};

import { Herdr } from "../client/herdr.ts";
import { loadConfig } from "../config/config.ts";

export async function openSessionizerPane(
  entrypoint = "sessionizer",
  extraEnv: Record<string, string> = {}
): Promise<void> {
  const pluginId = process.env.HERDR_PLUGIN_ID;
  if (!pluginId) {
    throw new Error("HERDR_PLUGIN_ID is required to open a Sessionizer pane.");
  }

  const herdr = new Herdr();
  const config = loadConfig();
  const placement =
    process.env.SESSIONIZER_PANE_PLACEMENT ?? config.layout.placement;
  const args = [
    "plugin",
    "pane",
    "open",
    "--plugin",
    pluginId,
    "--entrypoint",
    entrypoint,
    "--placement",
    placement,
    "--focus",
  ];

  for (const [key, value] of Object.entries(extraEnv)) {
    args.push("--env", `${key}=${value}`);
  }

  if (placement !== "overlay") {
    if (process.env.HERDR_PANE_ID) {
      args.push("--target-pane", process.env.HERDR_PANE_ID);
    } else if (process.env.HERDR_WORKSPACE_ID) {
      args.push("--workspace", process.env.HERDR_WORKSPACE_ID);
    }
  }

  await herdr.run(args);
}

if (import.meta.main) {
  const entrypoint = process.argv[2] ?? "sessionizer";
  const extraEnv: Record<string, string> = {};
  if (entrypoint === "close-workspace" && process.env.HERDR_WORKSPACE_ID) {
    extraEnv.SESSIONIZER_CALLER_WORKSPACE_ID = process.env.HERDR_WORKSPACE_ID;
  }

  openSessionizerPane(entrypoint, extraEnv).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
