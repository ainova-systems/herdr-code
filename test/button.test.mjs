import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { ANCHOR, MARK, codeLine, insertLine, removeLines } from "../lib/herdr-code-button.js";

// The Code button is one line in a copy of Herdr's tab row, directly before the Files line.
// These tests draw a stand-in tab row (test/fixtures, written for the tests) with that line in it.

const row = readFileSync(new URL("./fixtures/sheet-tabs/main.js", import.meta.url), "utf8");
const main = readFileSync(new URL("../mods/herdr-code/main.js", import.meta.url), "utf8");

function draw(source, { panels, width = 1000, buttons = false } = {}) {
  const calls = [];
  const element = () => {
    const node = { id: undefined, children: [], handlers: [], tooltip: undefined };
    const proxy = new Proxy(node, { get: (_, method) => {
      if (method === "node") return node;
      return (...args) => {
        if (method === "id") node.id = args[0];
        else if (method === "child") node.children.push(typeof args[0] === "string" ? args[0] : args[0].node);
        else if (method === "when") return args[0] ? args[1](proxy) : proxy;
        else if (method === "tooltip") node.tooltip = args[0];
        else if (/^on_/.test(String(method))) node.handlers.push({ method: String(method), button: typeof args[0] === "string" ? args[0] : undefined, fn: args.find(a => typeof a === "function") });
        return proxy;
      };
    } });
    return proxy;
  };
  const record = name => (...args) => { calls.push([name, ...args]); };
  const body = source.replace(/^import .*$/gm, "").replace("export default class Tabs", "class Tabs") + "\nTabs";
  const Tabs = runInNewContext(body, {
    View: class {}, div: element, h_flex: element, svg: element,
    run: record("run"), openOverlay: record("openOverlay"),
    props: () => ({ width }), theme: () => ({ muted: "#777", hover: "#eee" }), window: () => ({ buttons }),
    shared: key => key === "workspace.panels" ? panels : undefined, railWidth: () => 12,
  });
  const tree = new Tabs().render().node;
  const flat = [];
  const visit = n => { if (n && typeof n === "object") { flat.push(n); n.children.forEach(visit); } };
  visit(tree);
  const ids = flat.map(n => n.id).filter(id => ["herdr-code-button", "panel-files", "panel-changes", "minimize", "close-window"].includes(id));
  const code = flat.find(n => n.id === "herdr-code-button");
  const click = which => {
    calls.length = 0;
    const cx = { stop_propagation() {} };
    for (const h of code.handlers) if (which === "right" ? h.method === "on_mouse_down" && h.button === "right" : h.method === "on_click") h.fn({}, cx);
    return calls.slice();
  };
  return { ids, code, click };
}

const withButton = () => insertLine(row.split('mod: "sheet-tabs", kind: "popup"').join('mod: "herdr-code-tabs", kind: "popup"')).text;

test("the button sits right before Files and Changes, or before the window buttons, for every panel setting", () => {
  const source = withButton();
  for (const panels of [[], ["files"], ["changes"], ["files", "changes"], undefined]) {
    for (const buttons of [false, true]) {
      const shown = (panels ?? ["files", "changes"]).map(p => "panel-" + p);
      assert.deepEqual(draw(source, { panels, buttons }).ids,
        ["herdr-code-button", ...shown, ...(buttons ? ["minimize", "close-window"] : [])], JSON.stringify({ panels, buttons }));
    }
  }
});

test("a narrower row keeps room for the active tab: the label goes first, then the button, then Files and Changes", () => {
  const source = withButton();
  const wide = draw(source, { panels: ["files", "changes"], width: 1000 }).code;
  assert.ok(wide.children.includes("Code"));
  assert.equal(wide.tooltip, undefined);
  // Files and Changes keep their labels while the Code button shows its icon with a tooltip.
  const mid = draw(source, { panels: ["files", "changes"], width: 340 });
  assert.ok(!mid.code.children.includes("Code"));
  assert.match(mid.code.tooltip, /Open in VS Code \(right click: SSH host\)/);
  assert.deepEqual(mid.ids, ["herdr-code-button", "panel-files", "panel-changes"]);
  // Narrower, only Files and Changes as icons remain; narrower still, nothing.
  assert.deepEqual(draw(source, { panels: ["files", "changes"], width: 220 }).ids, ["panel-files", "panel-changes"]);
  const alone = draw(source, { panels: [], width: 220 }).code;
  assert.ok(alone && !alone.children.includes("Code"));
  for (const panels of [[], ["files", "changes"]]) {
    const narrow = draw(source, { panels, width: 120 });
    assert.equal(narrow.code, undefined);
    assert.deepEqual(narrow.ids, []);
  }
});

test("left click opens the mod without props, right click with settings: true", () => {
  const { click } = draw(withButton(), { panels: [] });
  // The objects come from another realm, so they are compared as JSON.
  assert.equal(JSON.stringify(click("left")), JSON.stringify([["run", "mod.open", { name: "herdr-code" }]]));
  assert.equal(JSON.stringify(click("right")), JSON.stringify([["openOverlay", { mod: "herdr-code", kind: "dialog", width: 390, props: { settings: true } }]]));
});

test("the line goes in once, directly before the Files line, and comes out byte for byte", () => {
  for (const eol of ["\n", "\r\n"]) {
    const before = row.split("\n").join(eol);
    const placed = insertLine(before);
    const lines = placed.text.split(eol);
    const at = lines.findIndex(line => line.includes(ANCHOR));
    assert.equal(lines[at - 1], placed.line);
    assert.ok(placed.line.endsWith(MARK));
    assert.equal(placed.line, codeLine(/^\s*/.exec(lines[at])[0]));
    assert.equal(insertLine(placed.text).already, true);
    assert.equal(insertLine(placed.text).text, placed.text);
    assert.equal(removeLines(placed.text, [placed.line]).text, before);
    // The line of an earlier version is replaced in place.
    const older = placed.text.replace(placed.line, placed.line.replace("tabWidth >= 146", "true"));
    assert.equal(insertLine(older).text, placed.text);
  }
});

test("another mod's line beside it survives, whichever goes first", () => {
  const other = "        .when(true, el => el.child(div().id(\"desk-clock\"))) // desk-clock";
  const withOther = text => text.replace(/^(.*)\.when\(panelIcons && enabled\.includes\("files"\)/m, other + "\n$1.when(panelIcons && enabled.includes(\"files\")");
  // The other line first, then this one; and this one first, then the other.
  const a0 = withOther(row), a1 = insertLine(a0);
  assert.equal(removeLines(a1.text, [a1.line]).text, a0);
  const b1 = insertLine(row), b2 = withOther(b1.text);
  assert.ok(b2.includes(other) && b2.includes(b1.line));
  assert.equal(removeLines(b2, [b1.line]).text, withOther(row));
  assert.equal(removeLines(removeLines(b2, [b1.line]).text, [other]).text, row);
});

test("a tab row without a single Files line, or without what the line uses, is refused", () => {
  assert.match(insertLine(row.replace(ANCHOR, ".when(false")).reason, /exactly one line/);
  assert.match(insertLine(row + "\n// " + ANCHOR).reason, /exactly one line/);
  assert.match(insertLine(row.replace("const panelLabels", "const labels").replaceAll("panelLabels", "labels")).reason, /does not have panelLabels/);
});

test("the mod reads exactly these props", () => {
  assert.match(main, /const \{ overlay, settings, terminal \} = props\(\) \?\? \{\};/);
  assert.doesNotMatch(main, /part === "button"/);
});
