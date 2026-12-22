// Places and removes the Code button of Herdr Code at the right end of Herdr Desktop's tab row.
//
// Herdr draws the right end of its tab row (Files, Changes, the window buttons) inside its tab
// row mod, so a layout node cannot sit there. The button is one line of this package's own,
// ending in MARK, inserted directly before the line that draws the Files button:
// - On Herdr's main layout, which is read-only, the window shows a personal copy, herdr-code
//   ("Herdr + Code"), whose tab row uses this package's copy of the installed tab row mod,
//   mods/herdr-code-tabs. The copy is made from the person's own installed files at install time.
// - In a person's own layout that uses Herdr's tab row, only that node points to the copy.
// - When the shown layout already uses some other copy of the tab row, the line goes there.
// Each insertion is recorded in the receipt, and removal takes out exactly those lines; every
// other line stays byte for byte. When placement is not safe, the tab row is not changed and the
// result carries the manual step.
//
// Node.js built-ins only. Plain JavaScript, no build step.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const LAYOUT = "herdr-code";
export const TITLE = "Herdr + Code";
export const RECEIPT = ".herdr-code-layout.json";
export const ROW = "herdr-code-tabs";
export const MARK = "// herdr-code: Code button";
// The line of the Files button in Herdr's tab row. The button goes directly before it.
export const ANCHOR = '.when(panelIcons && enabled.includes("files")';
const MOD = "herdr-code";
const MAIN = "main";
const SHIPPED = ["main", "terminals", "win98"];
const STOCK = "sheet-tabs";
const POPUP = 'mod: "' + STOCK + '", kind: "popup"';
const OWN_POPUP = 'mod: "' + ROW + '", kind: "popup"';
// Names the line needs from the tab row it goes into.
const NEEDS = ["h_flex", "svg", "openOverlay", "run", "panelIcons", "panelLabels", "tabWidth", "t.muted"];
// Files Herdr writes into a mod folder for editors.
export const EDITOR_FILES = ["gpui-kit.d.ts", "jsconfig.json"];
// The button of version 0.2.3, a block left of the tabs, taken away on update and uninstall.
const LEFT_TOP = "herdr-code-top";
const LEFT_REST = "herdr-code-rest";
// The layout of an earlier version of this package, retired when it is unchanged.
const EARLIER_RECEIPT = ".herdr-extensions-layout.json";
const EARLIER_LAYOUT = "herdr-extensions";
const EARLIER_FILES = /^(layouts\/herdr-extensions\.json|mods\/herdr-extensions-tabs\/(mod\.json|[a-z][a-z0-9-]*\.js))$/;
const EARLIER_FOLDER = "mods/herdr-extensions-tabs";

const sha = text => createHash("sha256").update(text).digest("hex");
const pretty = value => JSON.stringify(value, null, 2) + "\n";
const ROW_MANIFEST = pretty({ place: "none", title: "Herdr Code tab row" });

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

const isDir = path => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
const layoutPath = (home, name) => join(home, "layouts", name + ".json");
const rowDir = home => join(home, "mods", ROW);
// A layout name this package may turn into a file name: no folders, no hidden files.
const layoutName = name => typeof name === "string" && name.length > 0 && name.length <= 200 && !/[\/\\\0]/.test(name) && !name.startsWith(".");
// A tab row file in another mod's folder that may hold this package's line.
const rowFile = rel => typeof rel === "string" && /^mods\/[a-z0-9][a-z0-9._-]*\/main\.js$/i.test(rel) && !rel.includes("..") && rel !== "mods/" + ROW + "/main.js";

/**
 * The line that draws the Code button, with the indentation of the Files line. Like Files and
 * Changes it shows only with panel icons, and its label only with panel labels; it also keeps
 * room for the active tab, as Herdr does for its panels: the label goes first, then the button.
 */
export function codeLine(indent = "") {
  return indent + '.when(panelIcons && tabWidth >= 146, el => el.child(h_flex().id("herdr-code-button").h(28).px(9).gap(6).flex_none().items_center().rounded(7)' +
    '.accessibility_label("Code").when(!(panelLabels && tabWidth >= 182), el => el.tooltip("Open in VS Code (right click: SSH host)")).text_size(12.5).text_color(t.muted)' +
    '.hover(s => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())' +
    '.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "herdr-code", kind: "dialog", width: 390, props: { settings: true } }); })' +
    '.on_click(() => run("mod.open", { name: "herdr-code" })).child(svg("mods/workspace-chrome/square-pen.svg").size(14)).when(panelLabels && tabWidth >= 182, el => el.child("Code")))) ' + MARK;
}

const eolOf = text => text.includes("\r\n") ? "\r\n" : "\n";
const isOwn = line => line.trimEnd().endsWith(MARK);

/** Inserts the line before the single Files line. Returns { text, line, already } or { reason }. */
export function insertLine(text) {
  if (text.split(ANCHOR).length !== 2) return { reason: "the tab row does not draw its Files button in exactly one line this installer knows" };
  const eol = eolOf(text), lines = text.split(eol);
  const at = lines.findIndex(line => line.includes(ANCHOR));
  if (!lines[at].trimStart().startsWith(ANCHOR)) return { reason: "the Files line of the tab row has an unexpected form" };
  const missing = NEEDS.filter(name => !text.includes(name));
  if (missing.length) return { reason: "the tab row does not have " + missing.join(", ") };
  const line = codeLine(/^\s*/.exec(lines[at])[0]);
  // A line of an earlier version of this package is replaced where it is.
  const present = lines.findIndex(isOwn);
  if (present >= 0) {
    if (lines[present] === line) return { text, line, already: true };
    lines[present] = line;
    return { text: lines.join(eol), line };
  }
  lines.splice(at, 0, line);
  return { text: lines.join(eol), line };
}

/** Takes out exactly the given lines. Every other line stays byte for byte. */
export function removeLines(text, own) {
  const eol = eolOf(text), lines = text.split(eol);
  const kept = lines.filter(line => !own.includes(line));
  return { text: kept.join(eol), removed: lines.length - kept.length };
}

function walk(node, visit, parent = null) {
  if (!node || typeof node !== "object") return;
  visit(node, parent);
  for (const child of Array.isArray(node.children) ? node.children : []) walk(child, visit, node);
}

const blocks = (tree, mod) => {
  const found = [];
  walk(tree, node => { if (node.type === "block" && typeof node.content?.mod === "string" && (mod === undefined || node.content.mod === mod)) found.push(node); });
  return found;
};

/** The tree with every node of this package's tab row copy pointed back to Herdr's own tab row. */
function toStock(tree) {
  const copy = JSON.parse(JSON.stringify(tree));
  for (const node of blocks(copy, ROW)) node.content = { ...node.content, mod: STOCK };
  return copy;
}

/**
 * Takes away the button of version 0.2.3: its block left of the tabs, and the row and column
 * that held the tab row give it back in their place. Nodes of anyone else stay as they are.
 */
export function removeLeft(tree) {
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
    if (node.id === LEFT_TOP) {
      const [rest, ...more] = children;
      if (!more.length && rest?.id === LEFT_REST && Array.isArray(rest.children) && rest.children.length === 1) return rest.children[0];
      kept.push(LEFT_TOP);
    }
    return node;
  };
  return { tree: strip(tree), found, kept };
}

// Only the button block counts: a row of 0.2.3 kept for another mod's block is that mod's now.
const hasLeft = tree => { let found = false; walk(tree, node => { if (node.type === "block" && node.content?.mod === MOD) found = true; }); return found; };

function layoutNames(home) {
  const dir = join(home, "layouts");
  if (!isDir(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith(".json") && !f.startsWith(".")).map(f => f.slice(0, -5)).filter(layoutName);
}

function readLayout(home, name) {
  try { const text = readText(layoutPath(home, name)); return text === undefined ? undefined : { text, tree: JSON.parse(text) }; }
  catch { return undefined; }
}

const empty = () => ({ schema: 2, copy: null, row: null, pointers: {}, lines: {} });

function readReceipt(home) {
  const path = join(home, RECEIPT);
  const text = readText(path);
  if (text === undefined) return empty();
  let data;
  try { data = JSON.parse(text); } catch { /* checked below */ }
  const bad = () => Error("invalid receipt at " + path);
  const hash = value => /^[a-f0-9]{64}$/.test(value ?? "");
  if (data?.schema === 1) {
    // Written by version 0.2.3 for its button left of the tabs.
    if (typeof data.layouts !== "object" || !data.layouts) throw bad();
    for (const [name, entry] of Object.entries(data.layouts)) if (!layoutName(name) || !hash(entry?.written)) throw bad();
    return data;
  }
  if (data?.schema !== 2 || typeof data.pointers !== "object" || !data.pointers || typeof data.lines !== "object" || !data.lines) throw bad();
  if (data.copy && !hash(data.copy.base)) throw bad();
  if (data.row && (typeof data.row.stock !== "object" || !Object.entries(data.row.stock).every(([n, h]) => /^[a-z0-9][a-z0-9._-]*\.js$/i.test(n) && hash(h)) ||
    !(data.row.line === null || (typeof data.row.line === "string" && isOwn(data.row.line))))) throw bad();
  for (const [name, entry] of Object.entries(data.pointers)) if (!layoutName(name) || !hash(entry?.written) || typeof entry.original !== "string") throw bad();
  for (const [rel, lines] of Object.entries(data.lines)) if (!rowFile(rel) || !Array.isArray(lines) || !lines.every(l => typeof l === "string" && isOwn(l))) throw bad();
  return data;
}

function writeReceipt(home, data, write = writeAtomic) {
  const path = join(home, RECEIPT);
  if (!data.copy && !data.row && !Object.keys(data.pointers).length && !Object.keys(data.lines).length) {
    if (existsSync(path)) unlinkSync(path);
    return;
  }
  write(path, pretty({ schema: 2, copy: data.copy, row: data.row, pointers: data.pointers, lines: data.lines }));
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
function switchLayout(home, name, herdrApp, write = writeAtomic) {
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
    write(path, JSON.stringify({ ...shared, layout: name }));
    return true;
  } catch { return false; }
}

function appVersion(herdrApp) {
  try { return /(\d+\.\d+\.\d+\S*)/.exec(execFileSync(herdrApp, ["--version"], { timeout: 15000, stdio: "pipe", encoding: "utf8" }))?.[1]; }
  catch { return undefined; }
}

/** Copies the person's choices for main (Pane gaps, Sidebar button, ...) to the copy once. */
function carrySettings(home, write) {
  try {
    const path = join(home, "settings.json");
    const text = readText(path);
    if (text === undefined) return;
    const settings = JSON.parse(text);
    const layouts = settings?.layouts;
    if (!layouts || typeof layouts !== "object" || !layouts[MAIN] || layouts[LAYOUT] !== undefined) return;
    write(path, pretty({ ...settings, layouts: { ...layouts, [LAYOUT]: layouts[MAIN] } }));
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

/**
 * Deletes a folder when it holds only the given regular files. An open window can write its
 * editor files again right after, so the folder is checked a few times. Never throws.
 * Returns { state: "none" | "removed" | "kept" (with other) | "again" | "failed" (with error) }.
 */
export function removeFolder(dir, allowed = EDITOR_FILES) {
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
  const gone = error => { if (error.code !== "ENOENT") throw error; };
  const allow = [...allowed, ...EDITOR_FILES];
  try {
    for (let round = 0; round < 4; round++) {
      const stat = lstatSync(dir, { throwIfNoEntry: false });
      if (!stat) return { state: round ? "removed" : "none" };
      if (!stat.isDirectory()) return { state: "kept", other: [dir] };
      const names = readdirSync(dir);
      const other = names.filter(name => !allow.includes(name) || !lstatSync(join(dir, name), { throwIfNoEntry: false })?.isFile());
      if (other.length) return { state: "kept", other };
      for (const name of names) try { unlinkSync(join(dir, name)); } catch (error) { gone(error); }
      try { rmdirSync(dir); } catch (error) { if (error.code !== "ENOTEMPTY") gone(error); }
      pause();
    }
    return { state: existsSync(dir) ? "again" : "removed" };
  } catch (error) {
    return { state: "failed", error: error.code ?? error.message };
  }
}

/** Herdr's installed tab row mod: its .js files by name, or undefined. */
function stockFiles(home) {
  const dir = join(home, "mods", STOCK);
  if (!isDir(dir)) return undefined;
  const files = {};
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".js")) continue;
    const text = readText(join(dir, name));
    if (text !== undefined) files[name] = text;
  }
  return files["main.js"] === undefined ? undefined : files;
}

const ownForm = text => text.split(POPUP).join(OWN_POPUP);
const stockForm = text => text.split(OWN_POPUP).join(POPUP);

/** Whether the copy was made from other files than Herdr's installed tab row has now. */
function rowStale(home, row) {
  const stock = stockFiles(home);
  if (!stock || !row) return false;
  const names = new Set([...Object.keys(stock), ...Object.keys(row.stock)]);
  return [...names].some(name => stock[name] === undefined || sha(stock[name]) !== row.stock[name]);
}

/**
 * What the copy holds besides this package's own: files changed from the copied stock text
 * (with this package's line taken out), and files that are not from the copy.
 */
function rowForeign(home, row) {
  const dir = rowDir(home);
  const other = [];
  for (const [name, hash] of Object.entries(row.stock)) {
    const text = readText(join(dir, name));
    if (text === undefined) continue;
    const plain = stockForm(removeLines(text, row.line ? [row.line] : []).text);
    if (sha(plain) !== hash) other.push(name);
  }
  if (isDir(dir)) for (const name of readdirSync(dir)) {
    if (name === "mod.json") { if (readText(join(dir, name)) !== ROW_MANIFEST) other.push(name); continue; }
    if (!row.stock[name] && !EDITOR_FILES.includes(name)) other.push(name);
  }
  return other;
}

/**
 * Refreshes the copy from Herdr's installed tab row when Herdr's row changed since install.
 * Lines of others directly before the Files line move along; anything else keeps the file.
 */
function refreshRow(home, receipt, write, notes) {
  const row = receipt.row, stock = stockFiles(home);
  if (!row || !stock || !rowStale(home, row)) return;
  const dir = rowDir(home);
  const next = {};
  const keep = why => notes.push("kept the tab row copy " + dir + " as it is, because " + why + "; it is older than Herdr's installed tab row");
  for (const name of Object.keys(stock)) {
    const text = readText(join(dir, name));
    const was = row.stock[name];
    if (name !== "main.js") {
      if (text !== undefined && was && sha(stockForm(text)) !== was) return keep(name + " holds other changes");
      next[name] = ownForm(stock[name]);
      continue;
    }
    if (text === undefined) return keep("main.js is missing");
    const eol = eolOf(text), lines = text.split(eol);
    const at = lines.findIndex(line => line.includes(ANCHOR));
    if (at < 0 || text.split(ANCHOR).length !== 2) return keep("its Files line is not there exactly once");
    // The lines right before the Files line that are not from Herdr: this package's and others'.
    let block;
    for (let k = 0; k <= Math.min(20, at); k++) {
      const rest = [...lines.slice(0, at - k), ...lines.slice(at)];
      if (sha(stockForm(rest.join(eol))) === was) { block = lines.slice(at - k, at); break; }
    }
    if (!block) return keep("main.js holds other changes");
    const fresh = ownForm(stock[name]);
    const placed = insertLine(fresh);
    if (placed.reason) return keep("Herdr's installed tab row has changed: " + placed.reason);
    const freshEol = eolOf(fresh), freshLines = fresh.split(freshEol);
    const anchorAt = freshLines.findIndex(line => line.includes(ANCHOR));
    const others = block.filter(line => !isOwn(line));
    const merged = block.some(isOwn) ? block.map(line => isOwn(line) ? placed.line : line) : [...block, placed.line];
    freshLines.splice(anchorAt, 0, ...merged);
    next[name] = freshLines.join(freshEol);
    if (others.length) notes.push("kept " + others.length + " other line(s) of the tab row copy in place");
    row.line = placed.line;
  }
  for (const name of Object.keys(row.stock)) {
    if (stock[name] !== undefined) continue;
    const text = readText(join(dir, name));
    if (text !== undefined && sha(stockForm(text)) !== row.stock[name]) return keep(name + " holds other changes");
    next[name] = null;
  }
  for (const [name, text] of Object.entries(next)) {
    if (text === null) { if (existsSync(join(dir, name))) { write(join(dir, name), ""); unlinkSync(join(dir, name)); } }
    else if (readText(join(dir, name)) !== text) write(join(dir, name), text);
  }
  row.stock = Object.fromEntries(Object.entries(stock).map(([n, t]) => [n, sha(t)]));
  notes.push("refreshed the tab row copy from Herdr's installed tab row");
}

/** Makes sure the copy exists and holds the line. Returns { reason } when that is not safe. */
function ensureRow(home, receipt, write) {
  const dir = rowDir(home);
  if (!receipt.row || !existsSync(join(dir, "main.js"))) {
    if (isDir(dir) && readdirSync(dir).some(name => !EDITOR_FILES.includes(name))) return { reason: "a mod folder named " + ROW + " exists and is not this package's" };
    const stock = stockFiles(home);
    if (!stock) return { reason: "Herdr's tab row mod (mods/" + STOCK + ") is not in this profile yet; open Herdr Desktop once" };
    const placed = insertLine(ownForm(stock["main.js"]));
    if (placed.reason) return { reason: placed.reason + " (this Herdr version is not supported for automatic placement)" };
    for (const [name, text] of Object.entries(stock)) write(join(dir, name), name === "main.js" ? placed.text : ownForm(text));
    write(join(dir, "mod.json"), ROW_MANIFEST);
    receipt.row = { stock: Object.fromEntries(Object.entries(stock).map(([n, t]) => [n, sha(t)])), line: placed.line };
    return { changed: true };
  }
  const path = join(dir, "main.js");
  const text = readText(path);
  const placed = insertLine(text);
  if (placed.reason) return { reason: placed.reason + " (in " + path + ")" };
  receipt.row.line = placed.line;
  if (placed.already) return {};
  write(path, placed.text);
  return { changed: true };
}

/** Takes the button of version 0.2.3 out of every layout. Returns the copy to keep, if any. */
function retireLeft(home, receipt, write, notes) {
  const old = receipt.schema === 1 ? receipt : null;
  const names = new Set([...Object.keys(old?.layouts ?? {}), ...(old?.copy ? [LAYOUT] : [])]);
  for (const name of layoutNames(home)) { const l = readLayout(home, name); if (l && hasLeft(l.tree)) names.add(name); }
  let moved = false;
  for (const name of names) {
    const layout = readLayout(home, name);
    if (!layout) continue;
    const removed = removeLeft(JSON.parse(layout.text));
    const entry = old?.layouts?.[name];
    if (entry?.original !== undefined && sha(layout.text) === entry.written) { write(layoutPath(home, name), entry.original); moved = true; continue; }
    if (removed.kept.length) notes.push("left the row \"" + LEFT_TOP + "\" in the layout \"" + name + "\", because it holds other content");
    const next = pretty(removed.tree);
    if (next !== pretty(layout.tree)) { write(layoutPath(home, name), next); moved = true; }
  }
  if (moved) notes.push("took the Code button of an earlier version away from the left of the tabs");
  return old ? old.copy ?? null : receipt.copy;
}

const manualFor = why => "The Code button was not placed: " + why + ". The tab row was not changed. The command palette entry " +
  "Open in VS Code still works. To get the button, switch Herdr to its main layout (Settings > Look, or " +
  "herdr-app do layout.switch --name main) and run this install again, or, in your own copy of Herdr's tab row mod, " +
  "add this line directly before the line that starts with " + ANCHOR + ":\n" + codeLine();

/**
 * Places the button in the shown layout. Resolves { state, message, manual?, notes }:
 * placed, unchanged or manual. Throws only on an I/O failure, after putting back every file.
 */
export async function place({ home, herdrApp = "herdr-app" }) {
  const saved = new Map();
  const keep = path => { if (!saved.has(path)) saved.set(path, readText(path)); };
  const write = (path, text) => { keep(path); writeAtomic(path, text); };
  try {
    return await placeSteps({ home, herdrApp, write });
  } catch (error) {
    for (const [path, text] of [...saved].reverse()) {
      try { if (text === undefined) { if (existsSync(path)) unlinkSync(path); } else writeAtomic(path, text); } catch { /* reported below */ }
    }
    try { const dir = rowDir(home); if (isDir(dir) && !readdirSync(dir).length) rmdirSync(dir); } catch { /* left empty */ }
    throw error;
  }
}

async function placeSteps({ home, herdrApp, write }) {
  const notes = [];
  const result = (state, message, extra = {}) => ({ state, message, notes, ...extra });
  const old = earlier(home);
  if (old.state === "kept") notes.push("kept the layout \"" + EARLIER_LAYOUT + "\" of an earlier version" + (old.why ? " (" + old.why + ")" : "") + "; delete it yourself when you no longer need it");
  let receipt = readReceipt(home);
  const copy = retireLeft(home, receipt, write, notes);
  if (receipt.schema === 1) receipt = { ...empty(), copy };
  const saveReceipt = () => writeReceipt(home, receipt, write);
  saveReceipt();
  let active = activeLayout(home);
  if (!layoutName(active)) return result("manual", "Herdr's shared state is unreadable", { manual: manualFor("Herdr's shared state (shared.json) does not name a layout this installer can read") });
  refreshRow(home, receipt, write, notes);
  saveReceipt();
  // Retiring is a cleanup after the button is in place: a failure is reported, never undone.
  const retire = () => {
    if (old.state !== "retire") return;
    try { retireEarlier(home, old.files); notes.push("retired the layout of an earlier version"); }
    catch (error) { notes.push("could not retire the layout of an earlier version (" + error.message + "); run this again"); }
  };
  if (old.state === "retire" && active === EARLIER_LAYOUT) active = MAIN;

  if (active === MAIN || (active === LAYOUT && receipt.copy)) {
    const path = layoutPath(home, LAYOUT);
    let text = readText(path);
    if (text !== undefined && !receipt.copy) return result("manual", "a layout named " + LAYOUT + " exists", { manual: manualFor("a layout named \"" + LAYOUT + "\" already exists and is not this package's") });
    let tree;
    if (text === undefined) {
      const mainText = readText(layoutPath(home, MAIN));
      if (mainText === undefined) return result("manual", "no main layout", { manual: manualFor("Herdr has not written its main layout yet; open Herdr Desktop once") });
      try { tree = JSON.parse(mainText); } catch { return result("manual", "main is not JSON", { manual: manualFor("Herdr's main layout is not valid JSON") }); }
      const { id, type, title, cloned_from, ...rest } = tree;
      const version = appVersion(herdrApp);
      tree = { id, type, title: TITLE, cloned_from: { name: MAIN, ...(version ? { version } : {}) }, ...rest };
    } else {
      try { tree = JSON.parse(text); } catch { return result("manual", "copy is not JSON", { manual: manualFor("the layout \"" + LAYOUT + "\" is not valid JSON") }); }
    }
    const own = blocks(tree, ROW), stock = blocks(tree, STOCK);
    if (!own.length && stock.length !== 1) return result("manual", "no single tab row", { manual: manualFor("the layout does not have exactly one Herdr tab row") });
    const row = ensureRow(home, receipt, write);
    if (row.reason) return result("manual", row.reason, { manual: manualFor(row.reason) });
    let state = row.changed ? "placed" : "unchanged";
    if (!own.length) {
      stock[0].content = { ...stock[0].content, mod: ROW };
      if (text === undefined) receipt.copy = { base: sha(pretty(toStock(tree))) };
      write(path, pretty(tree));
      if (text === undefined) carrySettings(home, write);
      state = "placed";
    }
    saveReceipt();
    if (active !== LAYOUT && !switchLayout(home, LAYOUT, herdrApp, write)) {
      return result("manual", "the window was not switched", { manual: "The Code button is in the layout \"" + TITLE + "\". Choose it in Herdr (Settings > Look) to see the button, or run this install again with Herdr open." });
    }
    retire();
    return result(state === "placed" || active !== LAYOUT ? "placed" : "unchanged", "showed the layout \"" + TITLE + "\" with the Code button at the right end of the tab row");
  }

  if (SHIPPED.includes(active)) return result("manual", "shipped layout " + active, { manual: manualFor("the window shows Herdr's layout \"" + active + "\", which has no place for it") });
  const path = layoutPath(home, active);
  const text = readText(path);
  if (text === undefined) return result("manual", "layout file missing", { manual: manualFor("the shown layout \"" + active + "\" has no file in layouts/") });
  let tree;
  try { tree = JSON.parse(text); } catch { return result("manual", "layout not JSON", { manual: manualFor("the shown layout \"" + active + "\" is not valid JSON") }); }

  // A layout already on this package's copy of the tab row.
  if (blocks(tree, ROW).length) {
    const row = ensureRow(home, receipt, write);
    if (row.reason) return result("manual", row.reason, { manual: manualFor(row.reason) });
    saveReceipt(); retire();
    return row.changed ? result("placed", "added the Code button to the tab row of the layout \"" + active + "\"") : result("unchanged", "the Code button is in the shown layout");
  }
  const stock = blocks(tree, STOCK);
  // Other copies of the tab row: a block of another mod whose main.js has the Files line once.
  const copies = [...new Set(blocks(tree).map(node => node.content.mod))].filter(mod => mod !== STOCK && mod !== MOD && /^[a-z0-9][a-z0-9._-]*$/i.test(mod)).filter(mod => {
    try { return (readText(join(home, "mods", mod, "main.js")) ?? "").split(ANCHOR).length === 2; } catch { return false; }
  });
  if (copies.length === 1 && !stock.length) {
    const rel = "mods/" + copies[0] + "/main.js";
    const file = join(home, rel);
    const placed = insertLine(readText(file));
    if (placed.reason) return result("manual", placed.reason, { manual: manualFor(placed.reason + " (in " + file + ")") });
    receipt.lines[rel] = [...new Set([...(receipt.lines[rel] ?? []), placed.line])];
    if (!placed.already) write(file, placed.text);
    saveReceipt(); retire();
    return placed.already ? result("unchanged", "the Code button is in the shown layout") : result("placed", "added the Code button to the tab row of the layout \"" + active + "\" (" + rel + ")");
  }
  if (stock.length !== 1 || copies.length) return result("manual", "no single tab row", { manual: manualFor("the shown layout \"" + active + "\" does not have exactly one tab row this installer can extend") });
  const row = ensureRow(home, receipt, write);
  if (row.reason) return result("manual", row.reason, { manual: manualFor(row.reason) });
  stock[0].content = { ...stock[0].content, mod: ROW };
  const next = pretty(tree);
  write(path, next);
  receipt.pointers[active] = { original: text, written: sha(next) };
  saveReceipt(); retire();
  return result("placed", "added the Code button to the tab row of the layout \"" + active + "\"");
}

/**
 * Takes the button away everywhere, before the mod goes. The copies are deleted only when they
 * hold nothing else. Resolves { state, message, manual?, notes, folder? }.
 */
export async function unplace({ home, herdrApp = "herdr-app" }) {
  const notes = [];
  const result = (state, message, extra = {}) => ({ state, message, notes, ...extra });
  const first = readReceipt(home);
  let receipt = first.schema === 1 ? { ...empty(), copy: first.copy ?? null } : first;
  const active = activeLayout(home);
  const old = earlier(home);
  const dir = rowDir(home);

  // Decide first, without writing: a window that cannot be switched away leaves every file as it is.
  const rowUsers = () => layoutNames(home).filter(name => name !== LAYOUT && !receipt.pointers[name] && blocks(readLayout(home, name)?.tree, ROW).length);
  const rowOther = () => receipt.row && isDir(dir) ? rowForeign(home, receipt.row) : [];
  const keepRow = () => Boolean(receipt.row && isDir(dir) && (rowOther().length || rowUsers().length));
  const copyFate = rowKept => {
    if (!receipt.copy) return null;
    const layout = readLayout(home, LAYOUT);
    if (!layout) return { missing: true };
    const tree = removeLeft(JSON.parse(layout.text)).tree;
    const back = rowKept ? tree : toStock(tree);
    return { layout, back, delete: !rowKept && sha(pretty(back)) === receipt.copy.base };
  };
  const away = (copyFate(keepRow())?.delete && active === LAYOUT) || (old.state === "retire" && active === EARLIER_LAYOUT);
  if (away && !switchLayout(home, MAIN, herdrApp)) {
    return result("manual", "the window was not switched", { manual: "Switch Herdr to its main layout (Settings > Look), then run the removal again. Nothing was changed and the mod was kept." });
  }

  let changed = false;
  const write = (path, text) => { writeAtomic(path, text); changed = true; };
  retireLeft(home, first, write, notes);

  // 1. Lines in other copies of the tab row: exactly those, nothing else.
  for (const [rel, own] of Object.entries(receipt.lines)) {
    const path = join(home, rel);
    const text = readText(path);
    if (text === undefined) continue;
    const removed = removeLines(text, own);
    if (removed.removed) write(path, removed.text);
  }
  receipt.lines = {};

  // 2. This package's copy of the tab row: the line goes; the copy stays while it holds more.
  let rowKept = false;
  if (receipt.row && isDir(dir)) {
    const other = rowOther(), users = rowUsers();
    const path = join(dir, "main.js");
    const text = readText(path);
    if (text !== undefined && receipt.row.line) {
      const removed = removeLines(text, [receipt.row.line]);
      if (removed.removed) write(path, removed.text);
    }
    receipt.row.line = null;
    if (other.length || users.length) {
      rowKept = true;
      notes.push("kept the tab row copy " + dir + " without the button, because it holds other content" +
        (users.length ? " (the layout " + users.map(n => "\"" + n + "\"").join(", ") + " uses it)" : "") + "; a later uninstall deletes it once that content is gone");
    }
  }

  // 3. Layouts: the copy and the layouts pointed at the copy of the tab row.
  const plan = [];
  const fate = copyFate(rowKept);
  if (fate?.missing) { if (!rowKept) receipt.copy = null; }
  else if (fate?.delete) plan.push({ name: LAYOUT, delete: true });
  else if (fate) plan.push({ name: LAYOUT, kept: true, text: pretty(fate.back) === pretty(fate.layout.tree) ? undefined : pretty(fate.back) });
  for (const [name, entry] of Object.entries(receipt.pointers)) {
    const layout = readLayout(home, name);
    if (!layout) { if (!rowKept) delete receipt.pointers[name]; continue; }
    if (rowKept) continue;
    if (sha(layout.text) === entry.written) plan.push({ name, text: entry.original });
    else { const back = pretty(toStock(layout.tree)); if (back !== pretty(layout.tree)) plan.push({ name, text: back }); }
    delete receipt.pointers[name];
  }
  for (const p of plan) {
    if (p.delete) { unlinkSync(layoutPath(home, p.name)); changed = true; receipt.copy = null; continue; }
    if (p.text !== undefined) write(layoutPath(home, p.name), p.text);
    if (p.kept && !rowKept) notes.push("kept the layout \"" + TITLE + "\" with Herdr's own tab row, because it holds other content; a later uninstall deletes it once that content is gone");
  }
  const deleted = plan.some(p => p.delete);

  // 4. The copy of the tab row goes once nothing uses it, with the editor files Herdr wrote there.
  if (!rowKept) {
    const allowed = receipt.row ? [...Object.keys(receipt.row.stock), "mod.json"] : [];
    const folder = removeFolder(dir, allowed);
    if (folder.state === "removed") changed = true;
    if (folder.state === "again" || folder.state === "failed") notes.push("could not delete the tab row copy " + dir + (folder.error ? " (" + folder.error + ")" : "") + "; close Herdr Desktop and run uninstall once more");
    if (folder.state === "kept" && receipt.row) { rowKept = true; notes.push("kept the tab row copy " + dir + ", because it holds other files: " + folder.other.join(", ")); }
    if (!rowKept && folder.state !== "again" && folder.state !== "failed") receipt.row = null;
  }
  writeReceipt(home, receipt);

  if (old.state === "retire") { retireEarlier(home, old.files); changed = true; notes.push("retired the layout of an earlier version" + (active === EARLIER_LAYOUT ? "; the window shows main again" : "")); }
  else if (old.state === "kept") notes.push("kept the layout \"" + EARLIER_LAYOUT + "\" of an earlier version" + (old.why ? " (" + old.why + ")" : "") + "; its Code button no longer works, so delete it yourself when you no longer need it");
  const kept = rowKept || plan.some(p => p.kept);
  if (!changed) return result(kept ? "kept" : "unchanged", "no Code button placed");
  return result("removed", "removed the Code button" + (deleted ? " and the layout \"" + TITLE + "\"" : "") + (deleted && active === LAYOUT ? "; the window shows main again" : ""));
}

/** Read-only summary for status. */
export function buttonStatus(home) {
  const active = activeLayout(home);
  let receipt;
  try { receipt = readReceipt(home); } catch { receipt = empty(); }
  const rowHasLine = () => { try { return (readText(join(rowDir(home), "main.js")) ?? "").split(/\r?\n/).some(isOwn); } catch { return false; } };
  const placed = [];
  let left = false;
  for (const name of layoutNames(home)) {
    const layout = readLayout(home, name);
    if (!layout) continue;
    if (hasLeft(layout.tree)) left = true;
    const mods = blocks(layout.tree).map(node => node.content.mod);
    const shows = mods.some(mod => mod === ROW ? rowHasLine() : receipt.schema === 2 && (receipt.lines["mods/" + mod + "/main.js"] ?? []).length > 0 &&
      (() => { try { return (readText(join(home, "mods", mod, "main.js")) ?? "").split(/\r?\n/).some(isOwn); } catch { return false; } })());
    if (shows) placed.push(name);
  }
  return { active, placed, shown: placed.includes(active), stale: receipt.schema === 2 && rowStale(home, receipt.row), left };
}
