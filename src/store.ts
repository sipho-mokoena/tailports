import Gio from "gi://Gio";
import GLib from "gi://GLib";
import type { PullSpec } from "./pull.ts";

const fileIn = (dir: string): Gio.File =>
  Gio.File.new_for_path(GLib.build_filenamev([dir, "pulls.json"]));

/** Where state lives for the real extension. */
export const defaultStateDir = (): string =>
  GLib.build_filenamev([GLib.get_user_state_dir(), "tailports"]);

/** Pulls remembered in `dir`; empty when nothing was saved or the file is unreadable. */
export function loadPulls(dir: string): PullSpec[] {
  try {
    const [, bytes] = fileIn(dir).load_contents(null);
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return Array.isArray(data) ? (data as PullSpec[]) : [];
  } catch {
    return [];
  }
}

export function savePulls(dir: string, pulls: PullSpec[]): void {
  GLib.mkdir_with_parents(dir, 0o700);
  fileIn(dir).replace_contents(
    JSON.stringify(pulls),
    null,
    false,
    Gio.FileCreateFlags.REPLACE_DESTINATION,
    null,
  );
}
