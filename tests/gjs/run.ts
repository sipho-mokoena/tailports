import { spawnSync } from "node:child_process";

/** Run a named scenario from tests/gjs/scenarios.ts under gjs and return what it printed as JSON. */
export function gjs(scenario: string): unknown {
  const result = spawnSync("gjs", ["-m", ".tmp/gjs/scenarios.js", scenario], {
    encoding: "utf8",
    timeout: 25_000,
  });
  const lastLine = result.stdout.trim().split("\n").pop() ?? "";
  try {
    return JSON.parse(lastLine);
  } catch {
    throw new Error(
      `scenario "${scenario}" printed no JSON (exit ${result.status}):\n${result.stdout}\n${result.stderr}`,
    );
  }
}
