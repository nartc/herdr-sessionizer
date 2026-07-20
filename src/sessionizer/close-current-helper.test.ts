import { describe, expect, it, mock } from "bun:test";

import { runCloseHandoff } from "./close-current-helper.ts";

describe("runCloseHandoff", () => {
  it("focuses, closes, and refocuses the selected destination", async () => {
    const events: string[] = [];

    await runCloseHandoff("victim", "destination", {
      focus: mock(async (workspaceId) => {
        events.push(`focus:${workspaceId}`);
      }),
      close: mock(async (workspaceId) => {
        events.push(`close:${workspaceId}`);
      }),
      notifyFailure: mock(async () => {}),
    });

    expect(events).toEqual([
      "focus:destination",
      "close:victim",
      "focus:destination",
    ]);
  });

  it("shows an observable failure notification and preserves the error", async () => {
    const notifyFailure = mock(async () => {});
    const failure = new Error("workspace close failed");

    await expect(
      runCloseHandoff("victim", "destination", {
        focus: mock(async () => {}),
        close: mock(async () => {
          throw failure;
        }),
        notifyFailure,
      })
    ).rejects.toBe(failure);

    expect(notifyFailure).toHaveBeenCalledWith(
      "Could not close workspace 'victim' and move to 'destination': workspace close failed"
    );
  });

  it("preserves the original error when notification delivery also fails", async () => {
    const failure = new Error("destination disappeared");

    await expect(
      runCloseHandoff("victim", "destination", {
        focus: mock(async () => {
          throw failure;
        }),
        close: mock(async () => {}),
        notifyFailure: mock(async () => {
          throw new Error("notification failed");
        }),
      })
    ).rejects.toBe(failure);
  });
});
