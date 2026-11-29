import Gio from "gi://Gio";
import GLib from "gi://GLib";

export interface PullSpec {
  peerId: string;
  /** The peer's tailnet IP. */
  host: string;
  /** Port on the peer. */
  port: number;
  /** Port to listen on at localhost. 0 picks a free one. */
  localPort: number;
}

const SPLICE = Gio.IOStreamSpliceFlags.CLOSE_STREAM1 | Gio.IOStreamSpliceFlags.CLOSE_STREAM2;

/** Makes localhost:localPort reach host:port by relaying each connection. */
export class Pull {
  localPort: number;
  private service: Gio.SocketService | null = null;
  private readonly open = new Set<Gio.SocketConnection>();

  constructor(readonly spec: PullSpec) {
    this.localPort = spec.localPort;
  }

  start(): void {
    const service = new Gio.SocketService();
    let bound: Gio.InetSocketAddress;
    try {
      bound = service.add_address(
        Gio.InetSocketAddress.new_from_string("127.0.0.1", this.localPort) as Gio.SocketAddress,
        Gio.SocketType.STREAM,
        Gio.SocketProtocol.TCP,
        null,
      )[1] as Gio.InetSocketAddress;
    } catch (e) {
      service.close();
      throw new Error(`localhost:${this.localPort} is unavailable (${(e as Error).message})`);
    }
    this.localPort = bound.get_port();
    service.connect("incoming", (_s: Gio.SocketService, client: Gio.SocketConnection) => {
      this.relay(client);
      return true;
    });
    service.start();
    this.service = service;
  }

  stop(): void {
    this.service?.stop();
    this.service?.close();
    this.service = null;
    for (const conn of this.open) this.drop(conn); // deleting while iterating a Set is safe
  }

  private drop(conn: Gio.SocketConnection): void {
    this.open.delete(conn);
    try {
      conn.close(null);
    } catch {
      // already closed
    }
  }

  private relay(client: Gio.SocketConnection): void {
    this.open.add(client);
    const upstream = new Gio.SocketClient({ timeout: 5, enable_proxy: false });
    upstream.connect_async(
      Gio.InetSocketAddress.new_from_string(this.spec.host, this.spec.port) as Gio.SocketAddress,
      null,
      (source, res) => {
        let remote: Gio.SocketConnection;
        try {
          remote = source!.connect_finish(res);
        } catch {
          this.drop(client);
          return;
        }
        this.open.add(remote);
        client.splice_async(remote, SPLICE, GLib.PRIORITY_DEFAULT, null, (_c, result) => {
          try {
            Gio.IOStream.splice_finish(result!);
          } catch {
            // one side hung up
          }
          this.drop(client);
          this.drop(remote);
        });
      },
    );
  }
}

/** The active pulls, keyed by their local port. */
export class PullManager {
  private readonly pulls = new Map<number, Pull>();

  start(spec: PullSpec): Pull {
    const pull = new Pull(spec);
    pull.start();
    this.pulls.set(pull.localPort, pull);
    return pull;
  }

  /** Active pulls with their actual local ports, ordered by local port. */
  list(): PullSpec[] {
    return [...this.pulls.values()]
      .map((p) => ({ ...p.spec, localPort: p.localPort }))
      .sort((a, b) => a.localPort - b.localPort);
  }

  stop(localPort: number): void {
    const pull = this.pulls.get(localPort);
    if (!pull) throw new Error(`nothing is forwarded to localhost:${localPort}`);
    pull.stop();
    this.pulls.delete(localPort);
  }

  stopAll(): void {
    for (const pull of this.pulls.values()) pull.stop();
    this.pulls.clear();
  }
}
