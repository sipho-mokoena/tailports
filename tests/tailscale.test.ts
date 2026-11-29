import { describe, expect, it } from "vite-plus/test";
import {
  ensureRunning,
  peersOf,
  selfNameOf,
  shareCommand,
  sharedPortsOf,
} from "../src/tailscale.ts";

const status = {
  BackendState: "Running",
  Self: { DNSName: "desk.example.ts.net." },
  Peer: {
    "nodekey:a": {
      HostName: "zed-box",
      DNSName: "zed-box.example.ts.net.",
      OS: "linux",
      Online: false,
      TailscaleIPs: ["100.64.0.9", "fd7a:115c:a1e0::9"],
    },
    "nodekey:b": {
      HostName: "Work Laptop",
      DNSName: "laptop.example.ts.net.",
      OS: "linux",
      Online: true,
      TailscaleIPs: ["fd7a:115c:a1e0::5", "100.64.0.5"],
    },
    "nodekey:c": {
      HostName: "v6-only",
      DNSName: "v6-only.example.ts.net.",
      Online: true,
      TailscaleIPs: ["fd7a:115c:a1e0::7"],
    },
  },
};

describe("peersOf", () => {
  it("lists peers that have an IPv4 address, online ones first, identified by their DNS label", () => {
    expect(peersOf(status)).toEqual([
      {
        id: "laptop",
        name: "Work Laptop",
        os: "linux",
        ip: "100.64.0.5",
        online: true,
      },
      { id: "zed-box", name: "zed-box", os: "linux", ip: "100.64.0.9", online: false },
    ]);
  });
});

describe("selfNameOf", () => {
  it("returns this machine's full tailnet name without the trailing dot", () => {
    expect(selfNameOf(status)).toBe("desk.example.ts.net");
  });
});

describe("sharedPortsOf", () => {
  it("maps each TCP-forwarded port to its target and ignores web (HTTPS) entries", () => {
    const serve = {
      TCP: {
        "7002": { TCPForward: "127.0.0.1:7002" },
        "8096": { TCPForward: "localhost:8096" },
        "443": { HTTPS: true },
      },
    };

    expect(sharedPortsOf(serve)).toEqual(
      new Map([
        [7002, "127.0.0.1:7002"],
        [8096, "localhost:8096"],
      ]),
    );
  });

  it("is empty when nothing has been served yet", () => {
    expect(sharedPortsOf({})).toEqual(new Map());
  });
});

describe("shareCommand", () => {
  it("shares a local port to the tailnet on the same port number, in the background", () => {
    expect(shareCommand(3000, true)).toEqual([
      "tailscale",
      "serve",
      "--bg",
      "--tcp=3000",
      "tcp://localhost:3000",
    ]);
  });

  it("stops sharing a port", () => {
    expect(shareCommand(3000, false)).toEqual(["tailscale", "serve", "--tcp=3000", "off"]);
  });
});

describe("ensureRunning", () => {
  it("accepts a running tailscale", () => {
    expect(() => ensureRunning({ BackendState: "Running" })).not.toThrow();
  });

  it("explains when tailscale is stopped or logged out", () => {
    expect(() => ensureRunning({ BackendState: "Stopped" })).toThrow("Tailscale is not running");
    expect(() => ensureRunning({ BackendState: "NeedsLogin" })).toThrow("Tailscale is not running");
  });
});
