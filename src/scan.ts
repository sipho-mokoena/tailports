import Gio from "gi://Gio";

export interface ScanOptions {
  from?: number;
  to?: number;
  /** Seconds to wait for a port before calling it closed. */
  timeout?: number;
  /** How many connection attempts run at once. */
  concurrency?: number;
  /** Cancelling stops the scan; it resolves with what was found so far. */
  cancellable?: Gio.Cancellable;
}

function connect(
  client: Gio.SocketClient,
  address: Gio.SocketAddress,
  cancellable: Gio.Cancellable | null,
): Promise<Gio.SocketConnection> {
  return new Promise((resolve, reject) => {
    client.connect_async(address, cancellable, (source, res) => {
      try {
        resolve(source!.connect_finish(res));
      } catch (e) {
        reject(e);
      }
    });
  });
}

/** Ports on `host` (an IP address) that accept TCP connections, sorted. */
export async function scanHost(host: string, options: ScanOptions = {}): Promise<number[]> {
  const { from = 1, to = 65535, timeout = 1, concurrency = 256, cancellable = null } = options;
  const client = new Gio.SocketClient({ timeout, enable_proxy: false });
  const found: number[] = [];
  let next = from;

  const worker = async (): Promise<void> => {
    while (next <= to && !cancellable?.is_cancelled()) {
      const port = next++;
      const address = Gio.InetSocketAddress.new_from_string(host, port);
      if (!address) throw new Error(`invalid address: ${host}`);
      try {
        (await connect(client, address, cancellable)).close(null);
        found.push(port);
      } catch {
        // closed, filtered or timed out
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
  return found.sort((a, b) => a - b);
}
