import { describe, expect, it } from "vite-plus/test";
import { gjs } from "./gjs/run.ts";

describe("remembering pulls across restarts", () => {
  it("returns what was saved, and an empty list when the file is missing or corrupt", () => {
    const r = gjs("store") as {
      missing: unknown;
      roundTripped: unknown;
      expected: unknown;
      corrupt: unknown;
    };

    expect(r.missing).toEqual([]);
    expect(r.roundTripped).toEqual(r.expected);
    expect(r.corrupt).toEqual([]);
  });
});
