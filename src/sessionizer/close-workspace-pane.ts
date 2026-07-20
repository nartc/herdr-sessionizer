export {};

import { runCloseWorkspace } from "./close-workspace.ts";

runCloseWorkspace().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
