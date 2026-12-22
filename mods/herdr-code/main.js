import { div, svg, View } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, exec, home, machines, notify, checking, openOverlay, props, run, theme, panes,
  readTextFile, spaces, window, writeTextFile } from "herdr";
import { codeCommand, codeTarget, selection, editProfile, profiles } from "./code.js";

const sshGuide = "https://code.visualstudio.com/docs/remote/ssh#_remember-hosts-and-advanced-settings";
const path = () => appHome() + "/code-hosts.json";

const warn = body => notify({ title: "Open in VS Code", body, level: "warning" });

export class CodeSettings {
  constructor(options, cx) {
    this.machine = options.codeHost;
    this.close = () => closeOverlay(options.overlay);
    cx.spawn(async task => {
      try {
        this.raw = await readTextFile(path(), { on: null });
        this.hosts = profiles(this.raw);
        const value = Object.hasOwn(this.hosts, this.machine) ? this.hosts[this.machine] : "";
        this.input = InputState.new({ value, placeholder: "SSH host alias" });
      } catch { this.error = "Check your local code-hosts.json file."; }
      task.notify();
    });
  }

  save(cx) {
    if (!this.input || this.busy) return;
    let next;
    try { next = editProfile(this.hosts, this.machine, this.input.value().trim()); }
    catch (e) { this.error = e.message; cx.notify(); return; }
    this.busy = true;
    cx.spawn(async task => {
      try { await writeTextFile(path(), next, this.raw); }
      catch {
        this.busy = false;
        this.error = "Could not save. Reopen to check for changes.";
        task.notify();
        return;
      }
      this.close();
    });
  }

  render(t) {
    const box = v_flex().p(18).gap(12).w_full().bg(t.popover).text_color(t.foreground).text_size(13)
      .child(div().truncate().font_semibold().child("VS Code · " + this.machine))
      .child(div().text_color(t.muted).child("Enter the alias after Host in your SSH config."))
      .child(div().text_color(t.muted).child("Clear it to disconnect this shortcut."));
    if (this.input) box.child(Input.new(this.input).h(32).px(8).rounded(6).border_1()
      .border_color(t.input).bg(t.background));
    if (this.error) box.child(div().text_color(t.ansi1).child(this.error));
    box.child(div().id("code-ssh-guide").self_start().cursor_pointer().text_color(t.accent)
      .accessibility_label("Open Microsoft's guide to adding an SSH host in VS Code")
      .tooltip("Open Microsoft documentation in your browser")
      .on_click((_, cx) => cx.open_url(sshGuide))
      .child("How to add an SSH host in VS Code ↗"));
    const actions = h_flex().justify_end().gap(10);
    const button = (label, action) => div().id(label).px(12).py(7).rounded(6)
      .cursor_pointer().on_click(action).child(label);
    actions.child(button("Cancel", this.close));
    if (this.input) actions.child(button("Save", (_, cx) => this.save(cx))
      .bg(t.foreground).text_color(t.popover));
    return box.child(actions);
  }
}

// The Code button, shown when the layout places this mod as a block with props { part: "button" }.
// Left click opens VS Code for the focused terminal; right click opens the SSH host settings.
export function codeButton(t) {
  const stop = (_e, cx) => cx.stop_propagation();
  return h_flex().size_full().items_end().pl(10)
    .child(h_flex().h(35).items_center()
      .child(h_flex().id("herdr-code-button").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
        .accessibility_label("Open in VS Code").tooltip("Open in VS Code (right click: SSH host)")
        .text_size(12.5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "herdr-code", kind: "dialog", width: 390, props: { settings: true } });
        })
        .on_click(() => run("mod.open", { name: "herdr-code" }))
        .child(svg("mods/workspace-chrome/square-pen.svg").size(14))
        .child("Code"))
      .child(div().ml(10).w(1).h(16).bg(t.border)));
}

export default class OpenCode extends View {
  init(_props, cx) {
    if (checking()) return;
    const { overlay, settings, terminal } = props() ?? {};
    if (!overlay) return;
    const active = () => spaces().find(s => s.active);
    const space = active();
    const machine = space?.machine;
    const configure = () => { this.settings = new CodeSettings({ overlay, codeHost: machine }, cx); };
    if (settings && machine) return configure();
    if (settings) {
      // A right click in a local space: there is no SSH host to choose.
      notify({ title: "Open in VS Code", body: "Local folders open directly. SSH hosts are set in remote spaces.", level: "info" });
      return closeOverlay(overlay);
    }
    const row = selection(space, panes(), terminal);
    cx.spawn(async task => {
      try {
        if (!row) return warn("Focus a terminal with a known folder first.");
        let hosts = {};
        if (machine) {
          try { hosts = profiles(await readTextFile(path(), { on: null })); }
          catch { return warn("Check your local code-hosts.json file."); }
        }
        const target = codeTarget(active(), row, panes());
        if (!target || !machines().some(m => m.name === machine && m.layout === "ready"))
          return warn("The selected terminal changed. Try again.");
        if (machine && !Object.hasOwn(hosts, machine)) {
          this.settings = new CodeSettings({ overlay, codeHost: machine }, task);
          task.notify();
          return;
        }
        const command = codeCommand(target, hosts, window()?.platform === "windows");
        if (!command) return warn("This folder cannot be passed safely to VS Code.");
        const result = await exec(command.program, command.args, { on: null, cwd: home(), timeout: 15000 });
        if (result.code !== 0) warn("Check the VS Code CLI and Remote - SSH setup.");
      } catch { warn("Could not start the VS Code CLI on this computer."); }
      finally { if (!this.settings) closeOverlay(overlay); }
    });
  }

  render() {
    if (props()?.part === "button") return codeButton(theme());
    return this.settings ? this.settings.render(theme()) : div().p(16).child("Opening VS Code…");
  }
}
