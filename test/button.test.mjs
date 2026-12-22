import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { EXTENSIONS, composeLayout } from "../lib/herdr-layout.js";

// The contract between the shared tab row and this mod: left click opens herdr-code without
// props (the mod then uses the focused terminal), right click opens it with { settings: true }.

const stockTabs = {
  "mod.json": JSON.stringify({ place: "none" }),
  "main.js": [
    'import { View } from "gpui-kit";',
    "export default class Tabs extends View {",
    '  render() { const enabled = shared("workspace.panels") ?? ["files", "changes"];',
    '    const panelWidths = (enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0);',
    '    const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;',
    '    openOverlay({ mod: "sheet-tabs", kind: "popup", width: 220 });',
    '    return h_flex()',
    '        .when(panelIcons && enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))',
    '        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg"))); }',
    "}",
  ].join("\n"),
};
const stockLayout = JSON.stringify({ id: "root", type: "column", children: [
  { id: "tabs", type: "block", content: { mod: "sheet-tabs" } },
  { id: "panel-body", type: "stack", children: [{ id: "files", type: "block", content: { mod: "files" } }] },
] });

function codeButton() {
  const composed = composeLayout({ stockLayout, stockTabs, extensions: ["code"] });
  assert.ok(composed.ok, composed.reason);
  const main = composed.tabs["main.js"];
  const block = main.slice(0, main.indexOf("export default class Tabs")).replace(/^import [^;]+;/gm, "");
  const handlers = [], calls = [];
  const element = () => {
    const node = new Proxy({}, { get: (_, method) => (...args) => {
      const fn = args.find(arg => typeof arg === "function");
      if (fn && /^on_/.test(String(method))) handlers.push({ method: String(method), button: args.find(a => typeof a === "string"), fn });
      if (method === "when") { if (args[0]) args[1](node); }
      return node;
    } });
    return node;
  };
  const record = name => (...args) => { calls.push([name, ...args]); };
  const extensionButtons = runInNewContext(block + "\nextensionButtons", {
    h_flex: element, div: element, svg: element, Button: { new: element },
    run: record("run"), openOverlay: record("openOverlay"),
  });
  const buttons = extensionButtons("before-files", true, true, element, {}, () => {}, {});
  assert.equal(buttons.length, 1);
  const event = { stop_propagation() {} }, cx = { stop_propagation() {} };
  const click = which => {
    calls.length = 0;
    for (const h of handlers) {
      const isRight = h.button === "right" || /right|secondary|context/i.test(h.method);
      if (which === "right" ? isRight : h.method === "on_click") h.fn(event, cx);
    }
    return calls.slice();
  };
  return { click };
}

// Either run("mod.open", { name, props? }) or openOverlay({ mod, props? }) reaches the mod.
function opens(calls, props) {
  const target = calls.map(([name, ...args]) =>
    name === "run" && args[0] === "mod.open" ? { mod: args[1]?.name, props: args[1]?.props } :
    name === "openOverlay" ? { mod: args[0]?.mod, props: args[0]?.props } : null).filter(Boolean);
  assert.deepEqual(target.map(t => t.mod), ["herdr-code"], JSON.stringify(calls));
  assert.equal(JSON.stringify(target[0].props), JSON.stringify(props));
  return true;
}

test("the shared tab row places one Code button before Files that opens herdr-code", () => {
  const code = EXTENSIONS.find(ext => ext.id === "code");
  assert.deepEqual(code.mods, ["herdr-code"]);
  assert.equal(code.buttons.length, 1);
  assert.equal(code.buttons[0].label, "Code");
  assert.equal(code.buttons[0].place, "before-files");
});

test("left click opens the mod without props", () => {
  assert.ok(opens(codeButton().click("left"), undefined));
});

test("right click opens the mod with settings: true", () => {
  assert.ok(opens(codeButton().click("right"), { settings: true }));
});

test("the mod reads exactly these props", () => {
  const main = readFileSync(new URL("../mods/herdr-code/main.js", import.meta.url), "utf8");
  assert.match(main, /const \{ overlay, settings, terminal \} = props\(\) \?\? \{\};/);
});

// Vendored byte for byte from ainova-systems/operator-autopilot herdr/layout/herdr-layout.js
// at 8a149eaa3c1ded0aad3187425d9f3530840864fb. Replace it only with a reviewed release of that file.
test("the shared layout helper is the reviewed version 2, unchanged", () => {
  const bytes = readFileSync(new URL("../lib/herdr-layout.js", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "041e6f3909c99a0f392d8d956bbf716f4a4b90b4351c27f5192ece87a7da714c");
});
