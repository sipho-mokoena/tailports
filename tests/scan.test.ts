import { describe, expect, it } from "vite-plus/test";
import { gjs } from "./gjs/run.ts";

describe("scanning a host for open ports", () => {
  it("finds a port that is listening and does not report one that is closed", () => {
    expect(gjs("scan")).toEqual({ findsOpen: true, skipsClosed: true });
  });

  it("stops probing once cancelled", () => {
    expect(gjs("scanCancelled")).toEqual({ found: [] });
  });
});
