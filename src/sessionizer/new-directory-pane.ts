export {};

import { runNewDirectory } from "./new-directory.ts";

runNewDirectory().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
