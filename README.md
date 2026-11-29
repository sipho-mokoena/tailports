# Tailports

A GNOME Shell extension. Click it in the top bar, search for a port, and either:

- **Share** a port of this machine to your tailnet (`tailscale serve --tcp`), or
- **Bring** a port of another machine to `localhost` here.

Install it on both machines and each can do either. Type a port number that isn't listed to use it anyway.

## How it works

|       |                                                                                                                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Share | Runs `tailscale serve --bg --tcp=PORT tcp://localhost:PORT`. Tailscale keeps it across reboots.                                                                                     |
| Bring | A loopback-only relay inside the extension (`127.0.0.1` only, never your LAN). Pulls are remembered in `~/.local/state/tailports/pulls.json` and restored when the extension loads. |
| Scan  | "Scan for ports…" probes a peer's TCP ports (about 10 s) to list what it exposes. A peer's service must listen on a non-loopback address or be shared on that peer first.           |

Requirements: `tailscale` (with your user as operator: `sudo tailscale set --operator=$USER`) and `ss` (iproute2).

## Install

**From a release** (easiest):

```sh
curl -L -o /tmp/tailports.zip \
  https://github.com/sipho-mokoena/tailports/releases/latest/download/tailports.shell-extension.zip
gnome-extensions install --force /tmp/tailports.zip
gnome-extensions enable tailports@sipho-mokoena
```

Then reload GNOME Shell: log out and in on Wayland, or Alt+F2 → `r` on X11.

**From source:**

```sh
pnpm install
vp run build:ext
ln -sfn "$PWD/dist" ~/.local/share/gnome-shell/extensions/tailports@sipho-mokoena
gnome-extensions enable tailports@sipho-mokoena
```

Same reload step as above.

## Development

Tests first. The pure logic runs in Node; the parts that need real sockets run under `gjs`, bundled by Vite+ and driven from the same `vp test`.

```sh
vp test run     # all tests
vp check        # format, lint, type-check
vp run build:ext
```

| Path                               |                                                      |
| ---------------------------------- | ---------------------------------------------------- |
| `src/ports.ts`, `src/tailscale.ts` | Parsers and command builders                         |
| `src/model.ts`                     | What the menu shows for a given state                |
| `src/pull.ts`, `src/scan.ts`       | Relay and port scan (tested under gjs)               |
| `src/exec.ts`, `src/store.ts`      | Subprocess and persistence glue                      |
| `src/extension.ts`                 | The panel menu (not unit-tested; needs a live shell) |

`metadata.json` declares GNOME Shell 46 and 50. It has been exercised on 46 only.
