import { describe, expect, it } from "bun:test";

import { buildFzfArgs } from "./fzf.ts";

describe("buildFzfArgs", () => {
  it("serializes path scoring, wrapping, preview toggle, and hidden preview", () => {
    expect(
      buildFzfArgs("/custom/fzf", {
        prompt: "Open: ",
        header: "Enter open | Ctrl-/ preview | Esc cancel",
        delimiter: "\t",
        withNth: "4,2,3",
        scheme: "path",
        wrap: "char",
        bind: "ctrl-/:toggle-preview",
        preview: "preview-command",
        previewWindow: "down,40%,hidden",
      })
    ).toEqual([
      "/custom/fzf",
      "--prompt",
      "Open: ",
      "--header",
      "Enter open | Ctrl-/ preview | Esc cancel",
      "--delimiter",
      "\t",
      "--with-nth",
      "4,2,3",
      "--scheme",
      "path",
      "--wrap=char",
      "--bind",
      "ctrl-/:toggle-preview",
      "--preview",
      "preview-command",
      "--preview-window",
      "down,40%,hidden",
    ]);
  });

  it("leaves existing picker arguments unchanged when new options are absent", () => {
    expect(buildFzfArgs("fzf", { multi: true })).toEqual(["fzf", "--multi"]);
  });
});
