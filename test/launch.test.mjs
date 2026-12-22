import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as helpers from "../mods/herdr-code/code.js";

const source = readFileSync(new URL("../mods/herdr-code/main.js", import.meta.url), "utf8")
  .replace(/^import [^;]+;/gm, "").replace(/^export (default )?/gm, "");
const folder = "/sample/two words";
const mapping = JSON.stringify({ fixture: "test-only" });
const overlay = "dialog";

function desktop({ machine = "fixture", raw = mapping, platform, checking = false } = {}) {
  const calls = [], queue = [];
  const state = {
    space: { active: true, machine, tabs: [{ id: "tab", active: true }] },
    panes: [{ tab: "tab", pane: "pane", terminal: "t1", cwd: folder, focused: true }],
    machines: [{ name: machine, layout: "ready" }],
    props: { overlay },
    read: async () => raw,
    exec: async () => ({ code: 0 }),
  };
  const cx = {
    spawn: callback => queue.push(callback),
    notify: () => calls.push(["redraw"]),
  };
  const OpenCode = runInNewContext(source + "\nOpenCode", {
    ...helpers, View: class {},
    checking: () => checking,
    props: () => { calls.push(["props"]); return state.props; },
    spaces: () => { calls.push(["spaces"]); return [state.space]; },
    panes: () => state.panes,
    machines: () => state.machines,
    window: () => ({ platform }),
    appHome: () => "/profile",
    home: () => "/desktop",
    InputState: { new: ({ value }) => ({ value: () => value }) },
    readTextFile: (...args) => { calls.push(["read", ...args]); return state.read(); },
    writeTextFile: (...args) => calls.push(["write", ...args]),
    exec: (...args) => { calls.push(["exec", ...args]); return state.exec(); },
    closeOverlay: id => calls.push(["close", id]),
    notify: ({ level, body }) => calls.push([level, body]),
  });
  const view = new OpenCode();
  return Object.assign(state, {
    view, cx, events: name => structuredClone(calls.filter(([kind]) => kind === name)),
    async flush() { while (queue.length) await queue.shift()(cx); },
    async open() { view.init({}, cx); await state.flush(); },
    history: () => calls.map(([kind]) => kind),
  });
}

test("the palette opens the standalone mod as an overlay", () => {
  const manifest = JSON.parse(readFileSync(new URL("../mods/herdr-code/mod.json", import.meta.url)));
  assert.equal(manifest.place, "none");
  assert.ok(manifest.palette.some(item => item.title === "Open in VS Code" &&
    item.command === "mod.open" && item.args.name === "herdr-code"));
});

test("checking and non-overlay loads have no side effects, even with launch or settings props", async () => {
  const check = desktop({ checking: true });
  await check.open();
  assert.deepEqual(check.history(), []);
  for (const props of [null, {}, { terminal: "t1" }, { overlay: "", settings: true }]) {
    const app = desktop();
    app.props = props;
    await app.open();
    assert.deepEqual(app.history(), ["props"]);
  }
});

test("local launch uses the selected folder and closes the overlay without reading profiles", async () => {
  const app = desktop({ machine: null });
  await app.open();
  assert.deepEqual(app.events("exec"), [
    ["exec", "code", ["--new-window", folder], { on: null, cwd: "/desktop", timeout: 15000 }],
  ]);
  assert.deepEqual(app.history(), ["props", "spaces", "spaces", "exec", "close"]);
  assert.deepEqual(app.events("close"), [["close", overlay]]);
});

test("remote launch takes only the terminal hint and uses the desktop mapping and CLI", async () => {
  const app = desktop({ platform: "windows" });
  app.panes[0].focused = false;
  app.panes.push({ ...app.panes[0], pane: "other", terminal: "t2", cwd: "/other" });
  app.props = { overlay, terminal: "t1", cwd: "/ignored", alias: "ignored" };
  await app.open();
  assert.deepEqual(app.events("read"), [["read", "/profile/code-hosts.json", { on: null }]]);
  assert.deepEqual(app.events("exec"), [
    ["exec", "code.cmd", ["--new-window", "--remote", "ssh-remote+test-only", folder],
      { on: null, cwd: "/desktop", timeout: 15000 }],
  ]);
  assert.deepEqual(app.events("close"), [["close", overlay]]);
});

test("a stale terminal hint cannot override the focused pane", async () => {
  const app = desktop();
  app.props.terminal = "t2";
  await app.open();
  assert.deepEqual(app.history(), ["props", "spaces", "warning", "close"]);
});

test("after the local read, revalidate the machine, tab, pane, focus, terminal, cwd and layout", async () => {
  const changes = [
    app => { app.space.machine = "changed"; },
    app => { app.space.active = false; },
    app => { app.space.tabs[0].active = false; },
    app => { app.panes = []; },
    app => { app.panes.push({ tab: "tab", pane: "other", focused: true }); },
    app => { app.panes.push({ tab: "tab", pane: "other", zoomed: true }); },
    app => { app.panes = [{ ...app.panes[0], pane: "changed" }]; },
    app => { app.panes = [{ ...app.panes[0], terminal: "t2" }]; },
    app => { app.panes = [{ ...app.panes[0], cwd: "/changed" }]; },
    app => { app.machines[0].layout = "loading"; },
    app => { app.machines[0].layout = "unavailable"; },
  ];
  for (const change of changes) {
    const app = desktop();
    app.read = async () => { await Promise.resolve(); change(app); return mapping; };
    await app.open();
    assert.deepEqual(app.history(), ["props", "spaces", "read", "spaces", "warning", "close"], String(change));
  }
});

test("a missing profile or explicit settings request opens the editor without launching", async () => {
  for (const settings of [false, true]) {
    const app = desktop({ raw: settings ? mapping : null });
    app.props.settings = settings;
    await app.open();
    assert.ok(app.view.settings);
    assert.deepEqual(app.events("exec"), []);
    assert.deepEqual(app.events("close"), []);
    assert.deepEqual(app.events("write"), []);
    assert.equal(app.view.settings.input.value(), settings ? "test-only" : "");
    app.view.settings.input = { value: () => " new-fixture " };
    app.view.settings.save(app.cx);
    await app.flush();
    const next = helpers.editProfile({}, "fixture", "new-fixture");
    assert.deepEqual(app.events("write"), [["write", "/profile/code-hosts.json", next, settings ? mapping : null]]);
    assert.deepEqual(app.events("close"), [["close", overlay]]);
  }
});

test("a settings request in a local space explains itself and starts nothing", async () => {
  const app = desktop({ machine: null });
  app.props.settings = true;
  await app.open();
  assert.equal(app.view.settings, undefined);
  assert.deepEqual(app.events("exec"), []);
  assert.deepEqual(app.events("read"), []);
  assert.deepEqual(app.history(), ["props", "spaces", "info", "close"]);
});

test("malformed profiles, unsafe folders and failed launches warn and close", async () => {
  const cases = [desktop({ raw: "{" }), desktop(), desktop(), desktop()];
  cases[1].panes[0].cwd = "--help";
  cases[2].exec = async () => ({ code: 1 });
  cases[3].exec = async () => { throw Error("missing CLI"); };
  for (const [index, app] of cases.entries()) {
    await app.open();
    assert.equal(app.events("exec").length, index < 2 ? 0 : 1);
    assert.deepEqual(app.history().slice(-2), ["warning", "close"]);
  }
});
