import { describe, expect, it, mock } from "bun:test";

import type { Herdr } from "../client/herdr.ts";
import { Workspaces } from "./workspaces.ts";

describe("Workspaces", () => {
  it("uses Herdr's native workspace close command", async () => {
    const herdr = {
      run: mock(async () => {}),
    } as unknown as Herdr;

    await new Workspaces(herdr).close("ws2");

    expect(herdr.run).toHaveBeenCalledWith(["workspace", "close", "ws2"]);
  });
});
