import { Herdr } from "../client/herdr.ts";

export interface CloseHandoffRuntime {
  focus(workspaceId: string): Promise<void>;
  close(workspaceId: string): Promise<void>;
  notifyFailure(message: string): Promise<void>;
}

export async function runCloseHandoff(
  victimWorkspaceId: string,
  destinationWorkspaceId: string,
  runtime: CloseHandoffRuntime
): Promise<void> {
  try {
    await runtime.focus(destinationWorkspaceId);
    await runtime.close(victimWorkspaceId);
    await runtime.focus(destinationWorkspaceId);
  } catch (error) {
    const message = `Could not close workspace '${victimWorkspaceId}' and move to '${destinationWorkspaceId}': ${error instanceof Error ? error.message : error}`;
    try {
      await runtime.notifyFailure(message);
    } catch {
      // Preserve the original close/focus failure.
    }
    throw error;
  }
}

async function run(): Promise<void> {
  const victimWorkspaceId = process.argv[2];
  const destinationWorkspaceId = process.argv[3];
  if (!victimWorkspaceId || !destinationWorkspaceId) {
    throw new Error(
      "close-current-helper requires victim and destination workspace IDs."
    );
  }

  const herdr = new Herdr();
  await runCloseHandoff(victimWorkspaceId, destinationWorkspaceId, {
    focus: (workspaceId) => herdr.run(["workspace", "focus", workspaceId]),
    close: (workspaceId) => herdr.run(["workspace", "close", workspaceId]),
    notifyFailure: (message) =>
      herdr.run([
        "notification",
        "show",
        "Sessionizer close failed",
        "--body",
        message,
        "--position",
        "top-right",
        "--sound",
        "request",
      ]),
  });
}

if (import.meta.main) {
  run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
