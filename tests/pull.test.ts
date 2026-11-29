import { describe, expect, it } from "vite-plus/test";
import { gjs } from "./gjs/run.ts";

describe("pulling a peer's port to localhost", () => {
  it("relays bytes between a localhost client and the peer's service", () => {
    expect(gjs("relay")).toEqual({ reply: "hello tailports" });
  });

  it("listens on 127.0.0.1 only, so a pulled port is never exposed to the network", () => {
    const { listening, expected } = gjs("listeners") as { listening: string[]; expected: string[] };

    expect(listening).toEqual(expected);
  });

  it("explains when the local port is taken instead of failing obscurely", () => {
    const { error, expected } = gjs("busy") as { error: string; expected: string };

    expect(error).toContain(expected);
  });

  it("lists active pulls and stops one, after which its local port refuses connections", () => {
    const r = gjs("stop") as {
      before: unknown[];
      after: unknown[];
      refused: boolean;
      localPort: number;
      port: number;
    };

    expect(r.before).toEqual([
      { peerId: "laptop", host: "127.0.0.1", port: r.port, localPort: r.localPort },
    ]);
    expect(r.after).toEqual([]);
    expect(r.refused).toBe(true);
  });

  it("cuts connections that are already open when a pull is stopped", () => {
    expect(gjs("stopCutsOpenConnections")).toEqual({ first: "ping", after: "closed" });
  });
});
