// Places and removes the Code button of Herdr Code in the Herdr Desktop layout the window shows.
//
// Herdr's shipped layouts are read-only, so on Herdr's main layout the button goes into a
// personal copy named herdr-code ("Herdr + Code"). In a personal layout it is added only where
// Herdr's tab row (a block of the sheet-tabs mod inside a column) appears exactly once. The
// button never edits that tab row: it wraps it in nodes of its own,
//   herdr-code-top (row) = [ herdr-code-button (block), herdr-code-rest (column) = [ tab row ] ]
// so removal puts the tab row back exactly as it was. When the tab row already sits in a row,
// beside another mod's block, the button block joins that row as a sibling instead.
// Every other node is left untouched.
// When placement is not safe, nothing is written and the result carries the manual step.
//
// Node.js built-ins only. Plain JavaScript, no build step.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const LAYOUT = "herdr-code";
export const TITLE = "Herdr + Code";
export const RECEIPT = ".herdr-code-layout.json";
export const TOP = "herdr-code-top";
export const BUTTON = "herdr-code-button";
export const REST = "herdr-code-rest";
const MOD = "herdr-code";
const MAIN = "main";
const SHIPPED = ["main", "terminals", "win98"];
const TAB_ROW = "sheet-tabs";
// Files Herdr writes into a mod folder for editors.
const EDITOR_FILES = ["gpui-kit.d.ts", "jsconfig.json"];
// The layout of an earlier version of this package, retired when it is unchanged.
const EARLIER_RECEIPT = ".herdr-extensions-layout.json";
const EARLIER_LAYOUT = "herdr-extensions";
const EARLIER_FILES = /^(layouts\/herdr-extensions\.json|mods\/herdr-extensions-tabs\/(mod\.json|[a-z][a-z0-9-]*\.js))$/;
const EARLIER_FOLDER = "mods/herdr-extensions-tabs";

const sha = text => createHash("sha256").update(text).digest("hex");
const pretty = value => JSON.stringify(value, null, 2) + "\n";

function readText(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile()) throw Error("expected a regular file at " + path);
  return readFileSync(path, "utf8");
}

function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + ".herdr-code-tmp";
  writeFileSync(temp, text);
  renameSync(temp, path);
}

const layoutPath = (home, name) => join(home, "layouts", name + ".json");
// A layout name this package may turn into a file name: no folders, no hidden files.
const layoutName = name => typeof name === "string" && name.length > 0 && name.length <= 200 && !/[\/\\\0]/.test(name) && !name.startsWith(".");

/** The node that shows the Code button. */
export function buttonNode() {
  return { id: BUTTON, type: "block", size: { px: 96 }, window_drag: true, content: { mod: MOD, props: { part: "button" } } };
}

function walk(node, visit, parent = null) {
  if (!node || typeof node !== "object") return;
  visit(node, parent);
  for (const child of Array.isArray(node.children) ? node.children : []) walk(child, visit, node);
}

/** Adds the button around the single tab row. Returns the new tree, or { reason } when unsafe. */
export function addButton(tree) {
  // An own row left behind earlier, because it held other content, takes the button back.
  let leftover = null;
  walk(tree, node => { if (node.id === TOP && Array.isArray(node.children)) leftover = node; });
  if (leftover && !hasButton(tree)) {
    leftover.children.unshift(buttonNode());
    return { tree };
  }
  const rows = [], ids = new Set();
  walk(tree, (node, parent) => {
    if (typeof node.id === "string") ids.add(node.id);
    if (node.content?.mod === TAB_ROW) rows.push({ node, parent });
  });
  for (const id of [TOP, BUTTON, REST]) if (ids.has(id)) return { reason: "the layout already has a node named " + id };
  if (rows.length !== 1) return { reason: "the layout does not have exactly one Herdr tab row" };
  const { node, parent } = rows[0];
  // In a row, another mod's block may already sit beside the tab row: the button joins as a sibling.
  if (parent?.type === "row") {
    parent.children.splice(parent.children.indexOf(node), 0, buttonNode());
    return { tree };
  }
  if (!parent || parent.type !== "column") return { reason: "the Herdr tab row is not inside a row or column" };
  const top = { id: TOP, type: "row" };
  if (node.size !== undefined) top.size = node.size;
  top.children = [buttonNode(), { id: REST, type: "column", size: { weight: 1 }, children: [node] }];
  parent.children[parent.children.indexOf(node)] = top;
  return { tree };
}

/**
 * Takes the button away: every block of this package's mod goes, and the row and column that
 * held the tab row give it back in their place. Nodes of anyone else stay exactly as they are,
 * wherever they are; when they sit inside the row or column, those stay too, without the button.
 * Returns { tree, found, kept }.
 */
export function removeButton(tree) {
  let found = 0;
  const kept = [];
  const strip = node => {
    if (!node || typeof node !== "object" || !Array.isArray(node.children)) return node;
    const children = [];
    for (const child of node.children) {
      if (child?.type === "block" && child.content?.mod === MOD) { found++; continue; }
      children.push(strip(child));
    }
    node.children = children;
    if (node.id === TOP) {
      const [rest, ...more] = children;
      if (!more.length && rest?.id === REST && Array.isArray(rest.children) && rest.children.length === 1) return rest.children[0];
      kept.push(TOP);
    }
    return node;
  };
  return { tree: strip(tree), found, kept };
}

/** Whether the tree shows a block of this package's mod. */
export function hasButton(tree) {
  let found = false;
  walk(tree, node => { if (node.type === "block" && node.content?.mod === MOD) found = true; });
  return found;
}

function readReceipt(home) {
  const text = readText(join(home, RECEIPT));
  if (text === undefined) return { schema: 1, copy: null, layouts: {} };
  let data;
  try { data = JSON.parse(text); } catch { /* checked below */ }
  if (data?.schema !== 1 || typeof data.layouts !== "object" || !data.layouts) throw Error("invalid receipt at " + join(home, RECEIPT));
  for (const [name, entry] of Object.entries(data.layouts)) {
    if (!layoutName(name) || !/^[a-f0-9]{64}$/.test(entry?.written ?? "")) throw Error("invalid receipt at " + join(home, RECEIPT));
  }
  return data;
}

function writeReceipt(home, data) {
  if (!Object.keys(data.layouts).length && !data.copy) {
    if (existsSync(join(home, RECEIPT))) unlinkSync(join(home, RECEIPT));
    return;
  }
  writeAtomic(join(home, RECEIPT), pretty(data));
}

/** Which layout the window shows, from Herdr's shared state (main when unset). */
function activeLayout(home) {
  try { return JSON.parse(readText(join(home, "shared.json")) ?? "{}").layout ?? MAIN; }
  catch { return undefined; }
}

/**
 * Asks herdr-app whether a window runs on this profile: "open", "closed" or "unknown".
 * Only its own "no Herdr window" answer (exit 2) counts as closed.
 */
export function windowState(home, herdrApp = "herdr-app") {
  try {
    execFileSync(herdrApp, ["status"], { env: { ...process.env, HERDR_APP_HOME: home }, timeout: 15000, stdio: "pipe", encoding: "utf8" });
    return "open";
  } catch (error) {
    const said = String(error?.stderr ?? "") + String(error?.stdout ?? "");
    return error?.status === 2 && /no Herdr window/.test(said) ? "closed" : "unknown";
  }
}

/** Shows a layout through the open window, or in shared state when no window runs. */
function switchLayout(home, name, herdrApp) {
  try {
    const state = windowState(home, herdrApp);
    if (state === "open") {
      execFileSync(herdrApp, ["do", "layout.switch", "--name", name], { env: { ...process.env, HERDR_APP_HOME: home }, timeout: 15000, stdio: "pipe" });
      return activeLayout(home) === name;
    }
    if (state !== "closed") return false;
    const path = join(home, "shared.json");
    const text = readText(path);
    const shared = text === undefined ? {} : JSON.parse(text);
    if (!shared || typeof shared !== "object" || Array.isArray(shared)) return false;
    writeAtomic(path, JSON.stringify({ ...shared, layout: name }));
    return true;
  } catch { return false; }
}

function appVersion(herdrApp) {
  try { return /(\d+\.\d+\.\d+\S*)/.exec(execFileSync(herdrApp, ["--version"], { timeout: 15000, stdio: "pipe", encoding: "utf8" }))?.[1]; }
  catch { return undefined; }
}

/** Copies the person's choices for main (Pane gaps, Sidebar button, ...) to the copy once. */
function carrySettings(home) {
  try {
    const path = join(home, "settings.json");
    const text = readText(path);
    if (text === undefined) return;
    const settings = JSON.parse(text);
    const layouts = settings?.layouts;
    if (!layouts || typeof layouts !== "object" || !layouts[MAIN] || layouts[LAYOUT] !== undefined) return;
    writeAtomic(path, pretty({ ...settings, layouts: { ...layouts, [LAYOUT]: layouts[MAIN] } }));
  } catch { /* the copy starts at Herdr's defaults */ }
}

/** The layout of an earlier version: "none", "retire" (unchanged) or "kept" (edited). */
function earlier(home) {
  const text = readText(join(home, EARLIER_RECEIPT));
  if (text === undefined) return { state: existsSync(layoutPath(home, EARLIER_LAYOUT)) ? "kept" : "none", files: [] };
  let files;
  try { files = Object.entries(JSON.parse(text).files ?? {}); } catch { files = []; }
  if (!files.length || !files.every(([name]) => EARLIER_FILES.test(name))) return { state: "kept", files: [], why: "its receipt is not readable" };
  const changed = files.filter(([name, hash]) => { const t = readText(join(home, name)); return t !== undefined && sha(t) !== hash; }).map(([n]) => n);
  const folder = join(home, EARLIER_FOLDER);
  const extra = existsSync(folder) ? readdirSync(folder).filter(n => !EDITOR_FILES.includes(n) && !files.some(([f]) => f === EARLIER_FOLDER + "/" + n)) : [];
  if (changed.length || extra.length) return { state: "kept", files: files.map(([n]) => n), why: "edited: " + [...changed, ...extra.map(n => EARLIER_FOLDER + "/" + n)].join(", ") };
  return { state: "retire", files: files.map(([n]) => n) };
}

function retireEarlier(home, files) {
  for (const name of files) { const path = join(home, name); if (existsSync(path)) unlinkSync(path); }
  const folder = join(home, EARLIER_FOLDER);
  if (existsSync(folder) && readdirSync(folder).every(n => EDITOR_FILES.includes(n))) {
    for (const n of readdirSync(folder)) unlinkSync(join(folder, n));
    rmdirSync(folder);
  }
  unlinkSync(join(home, EARLIER_RECEIPT));
}

const manualFor = why => "The Code button was not placed: " + why + ". Nothing was changed. The command palette entry " +
  "Open in VS Code still works. To get the button, switch Herdr to its main layout (Settings > Look, or " +
  "herdr-app do layout.switch --name main) and run this install again, or add this block to your own layout " +
  "next to its tab row: " + JSON.stringify(buttonNode()) + ".";

/**
 * Places the button in the shown layout. Resolves { state, message, manual?, notes }:
 * placed, unchanged or manual. Throws only on an I/O failure.
 */
export async function place({ home, herdrApp = "herdr-app" }) {
  // Every file place() writes is noted first, so a failure puts each one back as it was.
  const saved = new Map();
  const keep = path => { if (!saved.has(path)) saved.set(path, readText(path)); };
  const realWrite = writeAtomic;
  try {
    return await placeSteps({ home, herdrApp, write: (path, text) => { keep(path); realWrite(path, text); }, keep });
  } catch (error) {
    for (const [path, text] of [...saved].reverse()) {
      try { if (text === undefined) { if (existsSync(path)) unlinkSync(path); } else realWrite(path, text); } catch { /* reported below */ }
    }
    throw error;
  }
}

async function placeSteps({ home, herdrApp, write, keep }) {
  const notes = [];
  const result = (state, message, extra = {}) => ({ state, message, notes, ...extra });
  const old = earlier(home);
  if (old.state === "kept") notes.push("kept the layout \"" + EARLIER_LAYOUT + "\" of an earlier version" + (old.why ? " (" + old.why + ")" : "") + "; delete it yourself when you no longer need it");
  let active = activeLayout(home);
  if (!layoutName(active)) return result("manual", "Herdr's shared state is unreadable", { manual: manualFor("Herdr's shared state (shared.json) does not name a layout this installer can read") });
  const receipt = readReceipt(home);
  // Retiring is a cleanup after the button is in place: a failure is reported, never undone.
  const retire = () => {
    if (old.state !== "retire") return;
    try { retireEarlier(home, old.files); notes.push("retired the layout of an earlier version"); }
    catch (error) { notes.push("could not retire the layout of an earlier version (" + error.message + "); run this again"); }
  };
  if (old.state === "retire" && active === EARLIER_LAYOUT) active = MAIN;

  if (active === MAIN) {
    const path = layoutPath(home, LAYOUT);
    let text = readText(path);
    if (text !== undefined && !receipt.copy) return result("manual", "a layout named " + LAYOUT + " exists", { manual: manualFor("a layout named \"" + LAYOUT + "\" already exists and is not this package's") });
    let state = "unchanged";
    if (text === undefined) {
      const mainText = readText(layoutPath(home, MAIN));
      if (mainText === undefined) return result("manual", "no main layout", { manual: manualFor("Herdr has not written its main layout yet; open Herdr Desktop once") });
      let tree;
      try { tree = JSON.parse(mainText); } catch { return result("manual", "main is not JSON", { manual: manualFor("Herdr's main layout is not valid JSON") }); }
      const { id, type, title, cloned_from, ...rest } = tree;
      const version = appVersion(herdrApp);
      const copy = { id, type, title: TITLE, cloned_from: { name: MAIN, ...(version ? { version } : {}) }, ...rest };
      const base = pretty(copy);
      const added = addButton(copy);
      if (added.reason) return result("manual", added.reason, { manual: manualFor(added.reason + " (this Herdr version is not supported for automatic placement)") });
      text = pretty(added.tree);
      write(path, text);
      receipt.copy = { base: sha(base) };
      receipt.layouts[LAYOUT] = { written: sha(text) };
      keep(join(home, RECEIPT)); writeReceipt(home, receipt);
      keep(join(home, "settings.json")); carrySettings(home);
      state = "placed";
    } else if (!hasButton(JSON.parse(text))) {
      const added = addButton(JSON.parse(text));
      if (added.reason) return result("manual", added.reason, { manual: manualFor(added.reason) });
      text = pretty(added.tree);
      write(path, text);
      receipt.layouts[LAYOUT] = { written: sha(text) };
      keep(join(home, RECEIPT)); writeReceipt(home, receipt);
      state = "placed";
    }
    keep(join(home, "shared.json"));
    if (!switchLayout(home, LAYOUT, herdrApp)) {
      return result("manual", "the window was not switched", { manual: "The Code button is in the layout \"" + TITLE + "\". Choose it in Herdr (Settings > Look) to see the button, or run this install again with Herdr open." });
    }
    retire();
    return result("placed", "showed the layout \"" + TITLE + "\" with the Code button");
  }

  if (SHIPPED.includes(active)) return result("manual", "shipped layout " + active, { manual: manualFor("the window shows Herdr's layout \"" + active + "\", which has no place for it") });
  const path = layoutPath(home, active);
  const text = readText(path);
  if (text === undefined) return result("manual", "layout file missing", { manual: manualFor("the shown layout \"" + active + "\" has no file in layouts/") });
  let tree;
  try { tree = JSON.parse(text); } catch { return result("manual", "layout not JSON", { manual: manualFor("the shown layout \"" + active + "\" is not valid JSON") }); }
  if (hasButton(tree)) { retire(); return result("unchanged", "the Code button is in the shown layout"); }
  const added = addButton(tree);
  if (added.reason) return result("manual", added.reason, { manual: manualFor(added.reason + " (layout \"" + active + "\")") });
  const next = pretty(added.tree);
  write(path, next);
  receipt.layouts[active] = { original: text, written: sha(next) };
  keep(join(home, RECEIPT)); writeReceipt(home, receipt);
  retire();
  return result("placed", "added the Code button to the layout \"" + active + "\"");
}

/**
 * Takes the button out of every layout that holds it, before the mod goes. The personal
 * copy is deleted only when it holds nothing else. Resolves { state, message, manual?, notes }.
 */
export async function unplace({ home, herdrApp = "herdr-app" }) {
  const notes = [];
  const result = (state, message, extra = {}) => ({ state, message, notes, ...extra });
  const receipt = readReceipt(home);
  const names = new Set(Object.keys(receipt.layouts));
  // A copy kept earlier because it held other content is still this package's to clean up.
  if (receipt.copy) names.add(LAYOUT);
  const dir = join(home, "layouts");
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith(".json") && !f.startsWith(".")) {
    try { if (hasButton(JSON.parse(readText(join(dir, f))))) names.add(f.slice(0, -5)); } catch { /* not a layout this package reads */ }
  }
  const active = activeLayout(home);
  const old = earlier(home);
  const plan = [];
  for (const name of names) {
    const path = layoutPath(home, name);
    const text = readText(path);
    if (text === undefined) continue;
    const entry = receipt.layouts[name];
    let tree;
    try { tree = JSON.parse(text); } catch { return result("manual", "layout not JSON", { manual: "The layout \"" + name + "\" is not valid JSON, so the Code button was not removed and the mod was kept. Fix or remove that file, then run this again." }); }
    const removed = removeButton(tree);
    if (removed.kept.length) notes.push("left the row \"" + TOP + "\" in the layout \"" + name + "\" without the button, because it holds other content");
    const unchanged = pretty(removed.tree) === pretty(JSON.parse(text));
    if (name === LAYOUT && receipt.copy) {
      const untouched = sha(pretty(removed.tree)) === receipt.copy.base;
      plan.push(untouched ? { name, delete: true } : unchanged ? { name, kept: true, same: true } : { name, text: pretty(removed.tree), kept: true });
    } else if (entry?.original !== undefined && sha(text) === entry.written) {
      plan.push({ name, text: entry.original });
    } else if (!unchanged) {
      plan.push({ name, text: pretty(removed.tree) });
    }
  }
  const away = plan.some(p => p.delete && p.name === active) || (old.state === "retire" && active === EARLIER_LAYOUT);
  if (away && !switchLayout(home, MAIN, herdrApp)) {
    return result("manual", "the window was not switched", { manual: "Switch Herdr to its main layout (Settings > Look), then run the removal again. The mod was kept." });
  }
  for (const p of plan) {
    if (p.delete) { unlinkSync(layoutPath(home, p.name)); continue; }
    if (!p.same) writeAtomic(layoutPath(home, p.name), p.text);
    if (p.kept) notes.push("kept the layout \"" + TITLE + "\" without the button, because it holds other content; a later uninstall deletes it once that content is gone");
  }
  const keptCopy = plan.some(p => p.name === LAYOUT && p.kept);
  writeReceipt(home, { schema: 1, copy: keptCopy ? receipt.copy : null, layouts: {} });
  if (old.state === "retire") { retireEarlier(home, old.files); notes.push("retired the layout of an earlier version" + (active === EARLIER_LAYOUT ? "; the window shows main again" : "")); }
  else if (old.state === "kept") notes.push("kept the layout \"" + EARLIER_LAYOUT + "\" of an earlier version" + (old.why ? " (" + old.why + ")" : "") + "; its Code button no longer works, so delete it yourself when you no longer need it");
  const changed = plan.filter(p => !p.same);
  if (!changed.length) return result(old.state === "retire" ? "removed" : keptCopy ? "kept" : "unchanged", "no Code button placed");
  const deleted = plan.some(p => p.delete);
  return result("removed", "removed the Code button" + (deleted ? " and the layout \"" + TITLE + "\"" : "") + (deleted && active === LAYOUT ? "; the window shows main again" : ""));
}

/** Read-only summary for status. */
export function buttonStatus(home) {
  const active = activeLayout(home);
  const dir = join(home, "layouts");
  const placed = [];
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith(".json") && !f.startsWith(".")) {
    try { if (hasButton(JSON.parse(readText(join(dir, f))))) placed.push(f.slice(0, -5)); } catch { /* not a layout we read */ }
  }
  return { active, placed, shown: placed.includes(active) };
}
