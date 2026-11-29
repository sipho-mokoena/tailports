import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GObject from "gi://GObject";
import St from "gi://St";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import { isCancelled, run } from "./exec.ts";
import { buildModel, type Model } from "./model.ts";
import { parseSs, type LocalPort } from "./ports.ts";
import { PullManager } from "./pull.ts";
import { scanHost } from "./scan.ts";
import { defaultStateDir, loadPulls, savePulls } from "./store.ts";
import {
  ensureRunning,
  peersOf,
  selfNameOf,
  shareCommand,
  sharedPortsOf,
  type Peer,
  type ServeStatus,
  type TailscaleStatus,
} from "./tailscale.ts";

interface Snapshot {
  self: string;
  listening: LocalPort[];
  shared: Map<number, string>;
  peers: Peer[];
}

class TailportsIndicator extends PanelMenu.Button {
  private readonly cancellable = new Gio.Cancellable();
  private readonly badge: St.Label;
  private readonly entry: St.Entry;
  private readonly body: PopupMenu.PopupMenuSection;
  private snapshot: Snapshot | null = null;
  private error: string | null = null;
  private readonly scans = new Map<string, number[] | "scanning">();

  private get popup(): PopupMenu.PopupMenu {
    return this.menu as PopupMenu.PopupMenu;
  }

  constructor(private readonly pulls: PullManager) {
    super(0.5, "Tailports");

    const box = new St.BoxLayout({ style_class: "panel-status-menu-box" });
    box.add_child(
      new St.Icon({ icon_name: "network-vpn-symbolic", style_class: "system-status-icon" }),
    );
    this.badge = new St.Label({
      style_class: "tailports-badge",
      y_align: Clutter.ActorAlign.CENTER,
      visible: false,
    });
    box.add_child(this.badge);
    this.add_child(box);

    const searchItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
    this.entry = new St.Entry({
      style_class: "tailports-entry",
      hint_text: "Search, or type a port number…",
      can_focus: true,
      x_expand: true,
    });
    this.entry.clutter_text.connect("text-changed", () => this.render());
    searchItem.add_child(this.entry);
    this.popup.addMenuItem(searchItem);

    this.body = new PopupMenu.PopupMenuSection();
    // keep the menu open when a row is toggled
    (this.body as unknown as { itemActivated: () => void }).itemActivated = () => {};
    const scroll = new St.ScrollView({
      style_class: "tailports-scroll",
      hscrollbar_policy: St.PolicyType.NEVER,
      vscrollbar_policy: St.PolicyType.AUTOMATIC,
      overlay_scrollbars: true,
    });
    scroll.add_child(this.body.actor);
    const scrollItem = new PopupMenu.PopupMenuSection();
    scrollItem.actor.add_child(scroll);
    this.popup.addMenuItem(scrollItem);

    this.popup.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    this.popup.addAction("Stop all forwards", () => void this.stopAll());

    this.popup.connect("open-state-changed", (_menu: unknown, open: boolean) => {
      if (!open) return;
      this.entry.set_text("");
      this.entry.grab_key_focus();
      void this.refresh();
    });
    void this.refresh();
  }

  override destroy(): void {
    this.cancellable.cancel();
    super.destroy();
  }

  async refresh(): Promise<void> {
    try {
      const c = this.cancellable;
      const [statusJson, serveJson, ss] = await Promise.all([
        run(["tailscale", "status", "--json"], c),
        run(["tailscale", "serve", "status", "--json"], c).catch(() => "{}"),
        run(["ss", "-tlnpH"], c),
      ]);
      const status = JSON.parse(statusJson) as TailscaleStatus;
      ensureRunning(status);
      this.snapshot = {
        self: selfNameOf(status),
        listening: parseSs(ss),
        shared: sharedPortsOf(JSON.parse(serveJson || "{}") as ServeStatus),
        peers: peersOf(status),
      };
      this.error = null;
    } catch (e) {
      if (isCancelled(e)) return;
      this.snapshot = null;
      this.error = (e as Error).message;
    }
    this.render();
  }

  private model(): Model | null {
    if (!this.snapshot) return null;
    return buildModel({
      listening: this.snapshot.listening,
      shared: this.snapshot.shared,
      pulls: this.pulls.list(),
      peers: this.snapshot.peers,
      scans: this.scans,
      query: this.entry.get_text(),
    });
  }

  private render(): void {
    this.body.removeAll();
    const model = this.model();
    this.badge.visible = (model?.badge ?? 0) > 0;
    this.badge.text = String(model?.badge ?? 0);
    if (!model || !this.snapshot) {
      this.hint(this.error ?? "Loading…");
      return;
    }

    this.label(`Share from this machine  ·  ${this.snapshot.self.split(".")[0]}`);
    for (const row of model.shareRows) {
      const name = row.process || (row.listening ? "" : "not listening");
      this.toggle(`${row.port}${name ? `   ${name}` : ""}`, row.shared, (on) =>
        this.share(row.port, on),
      );
    }
    if (model.customShare !== null) {
      const port = model.customShare;
      this.toggle(`${port}   (nothing listening yet)`, false, (on) => this.share(port, on));
    }
    if (!model.shareRows.length && model.customShare === null) this.hint("No matching ports");

    if (!model.peerSections.length) this.hint("No other machines online");
    for (const section of model.peerSections) {
      const peer = section.peer;
      this.label(`Bring to localhost from  ·  ${peer.name}`);
      for (const row of section.rows) {
        const arrow =
          row.localPort !== null && row.localPort !== row.port
            ? `   → localhost:${row.localPort}`
            : "";
        this.toggle(`${row.port}${arrow}`, row.localPort !== null, (on) =>
          on ? this.startPull(peer, row.port) : this.stopPull(row.localPort as number),
        );
      }
      if (section.customPull !== null) {
        const port = section.customPull;
        this.toggle(`${port}   (custom port)`, false, (on) =>
          on ? this.startPull(peer, port) : Promise.resolve(),
        );
      }
      if (section.scan === "scanning") this.hint("Scanning…");
      else
        this.action(
          section.scan === "done" ? "Rescan" : "Scan for ports…",
          () => void this.scan(peer),
        );
    }
  }

  // ---- rows

  private label(text: string): void {
    this.body.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(text));
  }

  private hint(text: string): void {
    const item = new PopupMenu.PopupMenuItem(text, { reactive: false, can_focus: false });
    item.label.add_style_class_name("tailports-hint");
    this.body.addMenuItem(item);
  }

  private action(text: string, callback: () => void): void {
    const item = new PopupMenu.PopupMenuItem(text);
    item.connect("activate", callback);
    this.body.addMenuItem(item);
  }

  private toggle(text: string, active: boolean, apply: (on: boolean) => Promise<void>): void {
    const item = new PopupMenu.PopupSwitchMenuItem(text, active);
    let alive = true;
    item.connect("destroy", () => (alive = false));
    item.connect("toggled", (_item: unknown, state: boolean) => {
      item.setSensitive(false);
      apply(state).then(
        () => this.refresh(),
        (e: Error) => {
          if (alive) {
            item.setToggleState(!state);
            item.setSensitive(true);
          }
          Main.notifyError("Tailports", e.message);
        },
      );
    });
    this.body.addMenuItem(item);
  }

  // ---- actions

  private async share(port: number, on: boolean): Promise<void> {
    await run(shareCommand(port, on), this.cancellable);
  }

  private startPull(peer: Peer, port: number): Promise<void> {
    try {
      this.pulls.start({ peerId: peer.id, host: peer.ip, port, localPort: port });
      savePulls(defaultStateDir(), this.pulls.list());
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  private stopPull(localPort: number): Promise<void> {
    try {
      this.pulls.stop(localPort);
      savePulls(defaultStateDir(), this.pulls.list());
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  private async scan(peer: Peer): Promise<void> {
    this.scans.set(peer.id, "scanning");
    this.render();
    const found = await scanHost(peer.ip, { cancellable: this.cancellable });
    this.scans.set(peer.id, found);
    this.render();
  }

  private async stopAll(): Promise<void> {
    try {
      for (const port of this.snapshot?.shared.keys() ?? [])
        await run(shareCommand(port, false), this.cancellable);
      this.pulls.stopAll();
      savePulls(defaultStateDir(), []);
    } catch (e) {
      Main.notifyError("Tailports", (e as Error).message);
    }
    await this.refresh();
  }
}

/** GObject.registerClass loses custom constructor signatures, so restate ours. */
const Indicator = GObject.registerClass(TailportsIndicator) as unknown as new (
  pulls: PullManager,
) => TailportsIndicator;

export default class TailportsExtension extends Extension {
  private indicator: TailportsIndicator | null = null;
  private pulls: PullManager | null = null;

  override enable(): void {
    const pulls = new PullManager();
    for (const spec of loadPulls(defaultStateDir())) {
      try {
        pulls.start(spec);
      } catch (e) {
        console.warn(
          `tailports: could not restore localhost:${spec.localPort}: ${(e as Error).message}`,
        );
      }
    }
    this.pulls = pulls;
    this.indicator = new Indicator(pulls);
    Main.panel.addToStatusArea(this.uuid, this.indicator);
  }

  override disable(): void {
    this.indicator?.destroy();
    this.indicator = null;
    this.pulls?.stopAll();
    this.pulls = null;
  }
}
