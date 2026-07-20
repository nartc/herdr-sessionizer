export {};

import { runWorkspaceOpen } from "./workspace-open.ts";

runWorkspaceOpen().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
