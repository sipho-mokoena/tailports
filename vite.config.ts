import { defineConfig } from "vite-plus";

// GNOME Shell and gjs provide these at runtime, so they must never be bundled.
const runtimeModules = [/^gi:\/\//, /^resource:\/\//];

const common = {
  platform: "neutral",
  format: "esm",
  dts: false,
  clean: true,
  deps: { neverBundle: runtimeModules },
} as const;

export default defineConfig({
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    testTimeout: 30_000,
  },
  pack: [
    // Scenarios that need real sockets run under `gjs`, which cannot read TypeScript.
    { ...common, name: "gjs-fixtures", entry: ["tests/gjs/scenarios.ts"], outDir: ".tmp/gjs" },
    // The extension GNOME Shell loads: one file plus its metadata and stylesheet.
    {
      ...common,
      name: "extension",
      entry: { extension: "src/extension.ts" },
      outDir: "dist",
      copy: ["metadata.json", "stylesheet.css"],
    },
  ],
  run: {
    cache: true,
    tasks: {
      "build:ext": { command: "vp pack -F extension" },
    },
  },
});
