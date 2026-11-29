import { describe, expect, it } from "vite-plus/test";
import { parseSs } from "../src/ports.ts";

describe("parseSs", () => {
  it("lists each listening port with the process that owns it, sorted by port", () => {
    const out = [
      'LISTEN 0 50 0.0.0.0:8096 0.0.0.0:* users:(("jellyfin",pid=1703,fd=483))',
      "LISTEN 0 4096 127.0.0.1:5433 0.0.0.0:*",
    ].join("\n");

    expect(parseSs(out)).toEqual([
      { port: 5433, process: "", loopback: true },
      { port: 8096, process: "jellyfin", loopback: false },
    ]);
  });

  it("merges a port seen on several addresses and keeps it reachable if any address is not loopback", () => {
    const out = [
      'LISTEN 0 128 [::1]:8096 [::]:* users:(("jellyfin",pid=1,fd=9))',
      "LISTEN 0 128 *:8096 *:*",
      "LISTEN 0 128 [::1]:631 [::]:*",
      "LISTEN 0 128 127.0.0.1:631 0.0.0.0:*",
    ].join("\n");

    expect(parseSs(out)).toEqual([
      { port: 631, process: "", loopback: true },
      { port: 8096, process: "jellyfin", loopback: false },
    ]);
  });

  it("ignores a header, blank lines and anything that is not a listener", () => {
    const out = [
      "State Recv-Q Send-Q Local Address:Port Peer Address:Port Process",
      "",
      "not a socket line at all really",
      "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*",
    ].join("\n");

    expect(parseSs(out)).toEqual([{ port: 22, process: "", loopback: false }]);
  });
});
