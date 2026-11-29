import type { LocalPort } from "./ports.ts";
import type { Peer } from "./tailscale.ts";

/** A port brought from a peer to localhost. */
export interface PullInfo {
  peerId: string;
  host: string;
  port: number;
  localPort: number;
}

export interface ModelInput {
  listening: LocalPort[];
  /** Ports shared to the tailnet: port -> forward target. */
  shared: Map<number, string>;
  pulls: PullInfo[];
  peers: Peer[];
  /** Per peer id: found ports, or "scanning" while a scan runs. Absent = never scanned. */
  scans: Map<string, number[] | "scanning">;
  query: string;
}

export interface ShareRow {
  port: number;
  process: string;
  shared: boolean;
  /** False when a port is still shared but nothing listens on it any more. */
  listening: boolean;
}

export interface PullRow {
  /** Port on the peer. */
  port: number;
  /** The localhost port it is pulled to, or null when not pulled. */
  localPort: number | null;
}

export interface PeerSection {
  peer: Peer;
  rows: PullRow[];
  scan: "none" | "scanning" | "done";
  /** A port number the user typed that the scan did not find, so it can still be pulled. */
  customPull: number | null;
}

export interface Model {
  shareRows: ShareRow[];
  peerSections: PeerSection[];
  /** Active forwards: shared ports plus pulls. */
  badge: number;
  /** A port number the user typed that is not in the list, so it can still be shared. */
  customShare: number | null;
}

export function buildModel(input: ModelInput): Model {
  const rows = new Map<number, ShareRow>();
  const pulledLocally = new Set(input.pulls.map((p) => p.localPort));
  for (const l of input.listening) {
    if (pulledLocally.has(l.port)) continue;
    rows.set(l.port, {
      port: l.port,
      process: l.process,
      shared: input.shared.has(l.port),
      listening: true,
    });
  }
  for (const port of input.shared.keys()) {
    if (!rows.has(port)) rows.set(port, { port, process: "", shared: true, listening: false });
  }
  const query = input.query.trim().toLowerCase();
  const matches = (row: ShareRow) =>
    !query || String(row.port).includes(query) || row.process.toLowerCase().includes(query);
  const typed = /^\d{1,5}$/.test(query) ? Number(query) : null;
  const typedPort = typed !== null && typed >= 1 && typed <= 65535 ? typed : null;
  const peerSections = input.peers
    .filter((peer) => peer.online)
    .map((peer): PeerSection => {
      const scanned = input.scans.get(peer.id);
      const pulled = new Map(
        input.pulls.filter((p) => p.host === peer.ip).map((p) => [p.port, p.localPort]),
      );
      const ports = new Set([...(Array.isArray(scanned) ? scanned : []), ...pulled.keys()]);
      return {
        peer,
        scan: scanned === undefined ? "none" : scanned === "scanning" ? "scanning" : "done",
        rows: [...ports]
          .filter((port) => !query || String(port).includes(query))
          .sort((a, b) => a - b)
          .map((port) => ({ port, localPort: pulled.get(port) ?? null })),
        customPull: typedPort !== null && !ports.has(typedPort) ? typedPort : null,
      };
    });
  return {
    badge: input.shared.size + input.pulls.length,
    peerSections,
    shareRows: [...rows.values()].filter(matches).sort((a, b) => a.port - b.port),
    customShare: typedPort !== null && !rows.has(typedPort) ? typedPort : null,
  };
}
