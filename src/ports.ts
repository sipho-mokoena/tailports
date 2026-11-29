/** A TCP port something on this machine is listening on. */
export interface LocalPort {
  port: number;
  /** Name of the owning process, or "" when `ss` could not tell us. */
  process: string;
  /** True when it only listens on loopback, so it is not reachable from other machines as-is. */
  loopback: boolean;
}

/** Parse the output of `ss -tlnpH` into one entry per port, sorted by port. */
export function parseSs(text: string): LocalPort[] {
  const byPort = new Map<number, LocalPort>();
  for (const line of text.split("\n")) {
    const fields = line.trim().split(/\s+/);
    const local = fields[3];
    if (local === undefined) continue;
    const colon = local.lastIndexOf(":");
    const port = Number(local.slice(colon + 1));
    if (colon < 0 || !Number.isInteger(port) || port < 1 || port > 65535) continue;
    const addr = local.slice(0, colon);
    const process = line.match(/\(\("([^"]+)"/)?.[1] ?? "";
    const loopback = addr.startsWith("127.") || addr === "[::1]";
    const seen = byPort.get(port);
    if (seen) {
      seen.process ||= process;
      seen.loopback &&= loopback;
    } else {
      byPort.set(port, { port, process, loopback });
    }
  }
  return [...byPort.values()].sort((a, b) => a.port - b.port);
}
