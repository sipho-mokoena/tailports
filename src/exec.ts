import Gio from "gi://Gio";

/** Run a command. Resolves with stdout; rejects with an Error carrying stderr. */
export function run(argv: string[], cancellable: Gio.Cancellable | null = null): Promise<string> {
  return new Promise((resolve, reject) => {
    let proc: Gio.Subprocess;
    try {
      proc = new Gio.Subprocess({
        argv,
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
      });
      proc.init(cancellable);
    } catch (e) {
      reject(e);
      return;
    }
    proc.communicate_utf8_async(null, cancellable, (p, res) => {
      try {
        const [, out, err] = p!.communicate_utf8_finish(res);
        if (p!.get_successful()) resolve(out ?? "");
        else reject(new Error((err || out || `${argv[0]} failed`).trim()));
      } catch (e) {
        reject(e);
      }
    });
  });
}

export function isCancelled(e: unknown): boolean {
  return (
    e instanceof Error &&
    "matches" in e &&
    (e as unknown as { matches(d: unknown, c: number): boolean }).matches(
      Gio.IOErrorEnum,
      Gio.IOErrorEnum.CANCELLED,
    )
  );
}
