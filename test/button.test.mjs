import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { BUTTON, REST, TOP, addButton, buttonNode, hasButton, removeButton } from "../lib/herdr-code-button.js";

// The contract between the Code button and this mod: left click opens herdr-code without props
// (the mod then uses the focused terminal), right click opens it with { settings: true }.

const main = readFileSync(new URL("../mods/herdr-code/main.js", import.meta.url), "utf8");

function codeButton() {
  const start = main.indexOf("export function codeButton");
  const source = main.slice(start, main.indexOf("\n}\n", start) + 2).replace("export ", "");
  const handlers = [], calls = [];
  const element = () => {
    const node = new Proxy({}, { get: (_, method) => (...args) => {
      const fn = args.find(arg => typeof arg === "function");
      if (fn && /^on_/.test(String(method))) handlers.push({ method: String(method), button: args.find(a => typeof a === "string"), fn });
      return node;
    } });
    return node;
  };
  const record = name => (...args) => { calls.push([name, ...args]); };
  const build = runInNewContext(source + "\ncodeButton", {
    h_flex: element, div: element, svg: element, run: record("run"), openOverlay: record("openOverlay"),
  });
  build({});
  const cx = { stop_propagation() {} };
  const click = which => {
    calls.length = 0;
    for (const h of handlers) {
      if (which === "right" ? h.method === "on_mouse_down" && h.button === "right" : h.method === "on_click") h.fn({}, cx);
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

const layout = () => ({ id: "root", type: "row", children: [
  { id: "side", type: "column", size: { px: 200 }, children: [] },
  { id: "work", type: "column", children: [
    { id: "tabs", type: "block", size: { px: 46 }, window_drag: true, content: { mod: "sheet-tabs" } },
    { id: "body", type: "block", content: { tab: "active" } },
  ] },
] });

test("the button is one block of this mod, left of Herdr's unchanged tab row", () => {
  const before = layout();
  const tabs = JSON.stringify(before.children[1].children[0]);
  const { tree } = addButton(layout());
  const top = tree.children[1].children[0];
  assert.equal(top.id, TOP);
  assert.deepEqual(top.size, { px: 46 });
  assert.deepEqual(top.children[0], buttonNode());
  assert.equal(top.children[0].id, BUTTON);
  assert.deepEqual(top.children[0].content, { mod: "herdr-code", props: { part: "button" } });
  assert.equal(top.children[1].id, REST);
  assert.equal(JSON.stringify(top.children[1].children[0]), tabs);
  assert.ok(hasButton(tree));
  assert.equal(JSON.stringify(removeButton(tree).tree), JSON.stringify(before));
});

test("beside another mod's block in a row, the button joins as a sibling and leaves alone", () => {
  const before = layout();
  const work = before.children[1];
  const other = { id: "other-top", type: "row", size: { px: 46 }, children: [
    { id: "other-block", type: "block", size: { px: 60 }, content: { mod: "other-mod" } }, work.children[0]] };
  work.children[0] = other;
  const snapshot = JSON.stringify(before);
  const { tree } = addButton(JSON.parse(snapshot));
  const row = tree.children[1].children[0];
  assert.deepEqual(row.children.map(c => c.id), ["other-block", BUTTON, "tabs"]);
  assert.equal(JSON.stringify(removeButton(tree).tree), snapshot);
});

test("unsafe layouts are refused", () => {
  assert.match(addButton({ id: "root", type: "column", children: [] }).reason, /exactly one Herdr tab row/);
  assert.match(addButton({ id: "t", type: "block", content: { mod: "sheet-tabs" } }).reason, /not inside a row or column/);
  assert.match(addButton({ id: "root", type: "stack", children: [{ id: "t", type: "block", content: { mod: "sheet-tabs" } }] }).reason, /not inside a row or column/);
  assert.match(addButton(addButton(layout()).tree).reason, /already has a node named/);
});

test("left click opens the mod without props", () => {
  assert.ok(opens(codeButton().click("left"), undefined));
});

test("right click opens the mod with settings: true", () => {
  assert.ok(opens(codeButton().click("right"), { settings: true }));
});

test("the mod reads exactly these props", () => {
  assert.match(main, /const \{ overlay, settings, terminal \} = props\(\) \?\? \{\};/);
  assert.match(main, /if \(props\(\)\?\.part === "button"\) return codeButton\(theme\(\)\);/);
});
