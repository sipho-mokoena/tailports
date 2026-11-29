import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { run } from "../../src/exec.ts";
import { loadPulls, savePulls } from "../../src/store.ts";
import { PullManager } from "../../src/pull.ts";
import { scanHost } from "../../src/scan.ts";

type Scenario = () => Promise<unknown>;

const decode = (bytes: GLib.Bytes | Uint8Array): string =>
  new TextDecoder().decode(bytes instanceof Uint8Array ? bytes : bytes.toArray());

/** A loopback echo server on a free port. */
function echoServer(): { port: number; stop: () => void } {
  const service = new Gio.SocketService();
  const bound = service.add_address(
    Gio.InetSocketAddress.new_from_string("127.0.0.1", 0) as Gio.SocketAddress,
    Gio.SocketType.STREAM,
    Gio.SocketProtocol.TCP,
    null,
  )[1] as Gio.InetSocketAddress;
  service.connect("incoming", (_s: Gio.SocketService, conn: Gio.SocketConnection) => {
    const pump = (): void => {
      conn.get_input_stream().read_bytes_async(4096, 0, null, (stream, res) => {
        try {
          const bytes = stream!.read_bytes_finish(res);
          if (bytes.get_size() === 0) return void conn.close(null);
          conn.get_output_stream().write_bytes(bytes, null);
          pump();
        } catch {
          // client went away
        }
      });
    };
    pump();
    return true;
  });
  service.start();
  return {
    port: bound.get_port(),
    stop: () => {
      service.stop();
      service.close(); // stop() alone leaves the socket listening
    },
  };
}

function connect(port: number): Promise<Gio.SocketConnection> {
  const client = new Gio.SocketClient({ timeout: 3 });
  return new Promise((resolve, reject) =>
    client.connect_async(
      Gio.InetSocketAddress.new_from_string("127.0.0.1", port) as Gio.SocketAddress,
      null,
      (c, res) => {
        try {
          resolve(c!.connect_finish(res));
        } catch (e) {
          reject(e);
        }
      },
    ),
  );
}

function readOnce(
  conn: Gio.SocketConnection,
  cancellable: Gio.Cancellable | null = null,
): Promise<GLib.Bytes> {
  return new Promise((resolve, reject) =>
    conn.get_input_stream().read_bytes_async(4096, 0, cancellable, (s, res) => {
      try {
        resolve(s!.read_bytes_finish(res));
      } catch (e) {
        reject(e);
      }
    }),
  );
}

/** Connect to 127.0.0.1:port, send `text`, and return the first reply. */
async function roundTrip(port: number, text: string): Promise<string> {
  const conn = await connect(port);
  conn.get_output_stream().write_all(new TextEncoder().encode(text), null);
  const reply = decode(await readOnce(conn));
  conn.close(null);
  return reply;
}

/** Addresses something is listening on for `port`, as reported by `ss`. */
function listeningOn(port: number): string[] {
  const [, out] = GLib.spawn_command_line_sync(`ss -tlnH sport = :${port}`);
  return decode(out as Uint8Array)
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.trim().split(/\s+/)[3] ?? "");
}

const scenarios: Record<string, Scenario> = {
  async relay() {
    const echo = echoServer();
    const pulls = new PullManager();
    const pull = pulls.start({ peerId: "test", host: "127.0.0.1", port: echo.port, localPort: 0 });
    const reply = await roundTrip(pull.localPort, "hello tailports");
    pulls.stopAll();
    echo.stop();
    return { reply };
  },

  async stop() {
    const echo = echoServer();
    const pulls = new PullManager();
    const pull = pulls.start({
      peerId: "laptop",
      host: "127.0.0.1",
      port: echo.port,
      localPort: 0,
    });
    const before = pulls.list();
    pulls.stop(pull.localPort);
    let refused = false;
    try {
      await roundTrip(pull.localPort, "x");
    } catch {
      refused = true;
    }
    const after = pulls.list();
    echo.stop();
    return { before, after, refused, localPort: pull.localPort, port: echo.port };
  },

  async stopCutsOpenConnections() {
    const echo = echoServer();
    const pulls = new PullManager();
    const pull = pulls.start({
      peerId: "laptop",
      host: "127.0.0.1",
      port: echo.port,
      localPort: 0,
    });
    const conn = await connect(pull.localPort);
    conn.get_output_stream().write_all(new TextEncoder().encode("ping"), null);
    const first = decode(await readOnce(conn));
    pulls.stop(pull.localPort);

    const cancellable = new Gio.Cancellable();
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
      cancellable.cancel();
      return GLib.SOURCE_REMOVE;
    });
    let after: string;
    try {
      after = (await readOnce(conn, cancellable)).get_size() === 0 ? "closed" : "data";
    } catch (e) {
      after = (e as GLib.Error).matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)
        ? "still open"
        : "closed";
    }
    GLib.source_remove(timer);
    echo.stop();
    return { first, after };
  },

  async scan() {
    const open = echoServer();
    const closed = echoServer();
    closed.stop();
    // `closed` stopped listening, so only `open` should be found near either port
    const near = (port: number) => ({
      from: Math.max(1, port - 8),
      to: Math.min(65535, port + 8),
      concurrency: 8,
      timeout: 1,
    });
    const foundNearOpen = await scanHost("127.0.0.1", near(open.port));
    const foundNearClosed = await scanHost("127.0.0.1", near(closed.port));
    open.stop();
    return {
      findsOpen: foundNearOpen.includes(open.port),
      skipsClosed: !foundNearClosed.includes(closed.port),
    };
  },

  async scanCancelled() {
    const server = echoServer();
    const cancellable = new Gio.Cancellable();
    cancellable.cancel();
    const found = await scanHost("127.0.0.1", {
      from: Math.max(1, server.port - 8),
      to: server.port + 8,
      concurrency: 4,
      cancellable,
    });
    server.stop();
    return { found };
  },

  async run() {
    const out = await run(["echo", "hello"]);
    const failure = await run(["sh", "-c", "echo boom >&2; exit 3"]).then(
      () => "no error",
      (e: Error) => e.message,
    );
    const missing = await run(["definitely-not-a-real-command"]).then(
      () => "no error",
      (e: Error) => e.message,
    );
    return { out, failure, missingIsError: missing !== "no error" };
  },

  async store() {
    const dir = GLib.dir_make_tmp("tailports-test-XXXXXX");
    const missing = loadPulls(dir);
    const pulls = [
      { peerId: "laptop", host: "100.64.0.5", port: 80, localPort: 8080 },
      { peerId: "laptop", host: "100.64.0.5", port: 5173, localPort: 5173 },
    ];
    savePulls(dir, pulls);
    const roundTripped = loadPulls(dir);
    GLib.file_set_contents(`${dir}/pulls.json`, "{ not json");
    const corrupt = loadPulls(dir);
    return { missing, roundTripped, expected: pulls, corrupt };
  },

  async busy() {
    const pulls = new PullManager();
    const first = pulls.start({ peerId: "test", host: "127.0.0.1", port: 9, localPort: 0 });
    let error = "";
    try {
      pulls.start({ peerId: "test", host: "127.0.0.1", port: 9, localPort: first.localPort });
    } catch (e) {
      error = (e as Error).message;
    }
    pulls.stopAll();
    return { error, expected: `localhost:${first.localPort} is unavailable` };
  },

  async listeners() {
    const pulls = new PullManager();
    const pull = pulls.start({ peerId: "test", host: "127.0.0.1", port: 9, localPort: 0 });
    const listening = listeningOn(pull.localPort);
    pulls.stopAll();
    return { listening, expected: [`127.0.0.1:${pull.localPort}`] };
  },
};

const name = ARGV[0] ?? "";
const scenario = scenarios[name];
const loop = new GLib.MainLoop(null, false);
if (!scenario) {
  print(JSON.stringify({ error: `unknown scenario ${name}` }));
  loop.quit();
} else {
  scenario()
    .then((result) => print(JSON.stringify(result)))
    .catch((e: Error) => print(JSON.stringify({ error: e.message })))
    .finally(() => loop.quit());
  loop.run();
}
