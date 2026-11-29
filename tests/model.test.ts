import { describe, expect, it } from "vite-plus/test";
import { buildModel, type ModelInput } from "../src/model.ts";

const laptop = {
  id: "laptop",
  name: "Work Laptop",
  os: "linux",
  ip: "100.64.0.5",
  online: true,
};

function input(overrides: Partial<ModelInput> = {}): ModelInput {
  return {
    listening: [],
    shared: new Map(),
    pulls: [],
    peers: [],
    scans: new Map(),
    query: "",
    ...overrides,
  };
}

describe("share rows", () => {
  it("merges listening ports with shared ones, and keeps a shared port nothing listens on any more", () => {
    const model = buildModel(
      input({
        listening: [
          { port: 3000, process: "node", loopback: true },
          { port: 8096, process: "jellyfin", loopback: false },
        ],
        shared: new Map([
          [3000, "127.0.0.1:3000"],
          [7002, "127.0.0.1:7002"],
        ]),
      }),
    );

    expect(model.shareRows.map((r) => [r.port, r.process, r.shared, r.listening])).toEqual([
      [3000, "node", true, true],
      [7002, "", true, false],
      [8096, "jellyfin", false, true],
    ]);
  });

  it("does not offer to share a port that is only open because one of our pulls listens on it", () => {
    const model = buildModel(
      input({
        listening: [
          { port: 8080, process: "gnome-shell", loopback: true },
          { port: 3000, process: "node", loopback: true },
        ],
        pulls: [{ peerId: "laptop", host: laptop.ip, port: 80, localPort: 8080 }],
      }),
    );

    expect(model.shareRows.map((r) => r.port)).toEqual([3000]);
  });
});

describe("search", () => {
  const listening = [
    { port: 3000, process: "node", loopback: true },
    { port: 3306, process: "mysqld", loopback: true },
    { port: 8096, process: "jellyfin", loopback: false },
  ];

  it("filters share rows by port number or process name, ignoring case", () => {
    const ports = (query: string) =>
      buildModel(input({ listening, query })).shareRows.map((r) => r.port);

    expect(ports("33")).toEqual([3306]);
    expect(ports("JELLY")).toEqual([8096]);
    expect(ports("3")).toEqual([3000, 3306]);
    expect(ports("")).toEqual([3000, 3306, 8096]);
  });
});

describe("custom port", () => {
  const listening = [{ port: 3000, process: "node", loopback: true }];
  const custom = (query: string) => buildModel(input({ listening, query })).customShare;

  it("offers to share a typed port number that is not listed yet", () => {
    expect(custom("5000")).toBe(5000);
  });

  it("offers nothing for a listed port, an out-of-range number, or text", () => {
    expect(custom("3000")).toBeNull();
    expect(custom("70000")).toBeNull();
    expect(custom("0")).toBeNull();
    expect(custom("node")).toBeNull();
    expect(custom("")).toBeNull();
  });
});

describe("peer sections", () => {
  const offline = {
    id: "raspberrypi",
    name: "raspberrypi",
    os: "linux",
    ip: "100.64.0.2",
    online: false,
  };

  it("has a section only for online peers, with scanned ports and active pulls merged and sorted", () => {
    const model = buildModel(
      input({
        peers: [laptop, offline],
        scans: new Map([["laptop", [80, 3389, 9443]]]),
        pulls: [
          { peerId: "laptop", host: laptop.ip, port: 80, localPort: 8080 },
          { peerId: "laptop", host: laptop.ip, port: 5173, localPort: 5173 },
        ],
      }),
    );

    expect(model.peerSections).toHaveLength(1);
    const section = model.peerSections[0]!;
    expect(section.peer.id).toBe("laptop");
    expect(section.scan).toBe("done");
    expect(section.rows).toEqual([
      { port: 80, localPort: 8080 },
      { port: 3389, localPort: null },
      { port: 5173, localPort: 5173 },
      { port: 9443, localPort: null },
    ]);
  });

  it("reports whether a peer was never scanned or is being scanned right now", () => {
    const scan = (scans: ModelInput["scans"]) =>
      buildModel(input({ peers: [laptop], scans })).peerSections[0]!.scan;

    expect(scan(new Map())).toBe("none");
    expect(scan(new Map([["laptop", "scanning"]]))).toBe("scanning");
  });
});

describe("peer search", () => {
  const scans = new Map([["laptop", [80, 3389, 8080]]]);
  const section = (query: string) =>
    buildModel(input({ peers: [laptop], scans, query })).peerSections[0]!;

  it("filters a peer's ports by the query", () => {
    expect(section("80").rows.map((r) => r.port)).toEqual([80, 8080]);
  });

  it("offers to pull a typed port that the scan did not find", () => {
    expect(section("5173").customPull).toBe(5173);
    expect(section("80").customPull).toBeNull();
    expect(section("").customPull).toBeNull();
  });
});

describe("badge", () => {
  it("counts shared ports plus active pulls", () => {
    const model = buildModel(
      input({
        shared: new Map([
          [7002, "127.0.0.1:7002"],
          [3000, "127.0.0.1:3000"],
        ]),
        pulls: [{ peerId: "laptop", host: laptop.ip, port: 80, localPort: 8080 }],
      }),
    );

    expect(model.badge).toBe(3);
  });
});
