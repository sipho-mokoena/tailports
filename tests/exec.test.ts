import { describe, expect, it } from "vite-plus/test";
import { gjs } from "./gjs/run.ts";

describe("running a command", () => {
  it("returns its output, and on failure rejects with what it wrote to stderr", () => {
    expect(gjs("run")).toEqual({ out: "hello\n", failure: "boom", missingIsError: true });
  });
});
