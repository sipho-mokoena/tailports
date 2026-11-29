/** The parts of `tailscale status --json` we rely on. */
export interface TailscaleStatus {
  BackendState?: string;
  Self?: { DNSName?: string };
  Peer?: Record<
    string,
    {
      HostName: string;
      DNSName?: string;
      OS?: string;
      Online?: boolean;
      TailscaleIPs?: string[];
    }
  >;
}

export interface Peer {
  /** First DNS label, e.g. "laptop". Stable, unlike the display name. */
  id: string;
  name: string;
  os: string;
  ip: string;
  online: boolean;
}

/** Peers that have an IPv4 address, online ones first. */
export function peersOf(status: TailscaleStatus): Peer[] {
  const peers: Peer[] = [];
  for (const p of Object.values(status.Peer ?? {})) {
    const ip = p.TailscaleIPs?.find((a) => !a.includes(":"));
    if (!ip) continue;
    peers.push({
      id: p.DNSName ? (p.DNSName.split(".")[0] ?? p.HostName) : p.HostName,
      name: p.HostName,
      os: p.OS ?? "",
      ip,
      online: Boolean(p.Online),
    });
  }
  return peers.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}

/** This machine's full tailnet name, without the trailing dot. */
export function selfNameOf(status: TailscaleStatus): string {
  return (status.Self?.DNSName ?? "").replace(/\.$/, "");
}

/** The parts of `tailscale serve status --json` we rely on. */
export interface ServeStatus {
  TCP?: Record<string, { TCPForward?: string; HTTPS?: boolean }>;
}

/** Tailnet TCP port -> where it forwards to, for ports shared with `tailscale serve --tcp`. */
export function sharedPortsOf(serve: ServeStatus): Map<number, string> {
  const shared = new Map<number, string>();
  for (const [port, entry] of Object.entries(serve.TCP ?? {})) {
    if (entry.TCPForward) shared.set(Number(port), entry.TCPForward);
  }
  return shared;
}

/** The command that shares (or stops sharing) local `port` to the tailnet on the same port. */
export function shareCommand(port: number, on: boolean): string[] {
  return on
    ? ["tailscale", "serve", "--bg", `--tcp=${port}`, `tcp://localhost:${port}`]
    : ["tailscale", "serve", `--tcp=${port}`, "off"];
}

/** Throws a user-readable error unless tailscale is up. */
export function ensureRunning(status: TailscaleStatus): void {
  if (status.BackendState !== "Running") throw new Error("Tailscale is not running");
}
