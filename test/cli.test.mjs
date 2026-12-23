import assert from "node:assert/strict";
import { run as execute } from "./process.mjs";
import {
  appendFileSync, chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = ["code.js", "main.js", "mod.json"];
const source = join(root, "mods", "herdr-code");
const receipt = ".herdr-code.json";
const cli = join(root, "bin", "herdr-code.js");
const text = path => readFileSync(path, "utf8");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

function profile(t) {
  const temp = mkdtempSync(join(tmpdir(), "herdr test "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, "profile");
  const mods = join(home, "mods"), dir = join(mods, "herdr-code");
  // Exercise the real CLI with a controlled stand-in for the desktop process.
  const hook = join(temp, "check.mjs");
  writeFileSync(hook, `
    import child from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    import assert from "node:assert/strict";
    import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
    import { join } from "node:path";
    child.spawnSync = (command, args, { env }) => {
      const stage = join(env.HERDR_APP_HOME, "mods", "herdr-code");
      assert.equal(command, "herdr-app");
      assert.deepEqual(args, ["check", stage]);
      assert.notEqual(env.HERDR_APP_HOME, process.env.HERDR_APP_HOME);
      assert.deepEqual(readdirSync(stage).sort(), ["code.js", "main.js", "mod.json"]);
      writeFileSync(join(stage, "jsconfig.json"), "{}");
      writeFileSync(join(env.LOG, "checked"), env.HERDR_APP_HOME);
      if (env.MODE === "fail") return { status: 1, stderr: "rejected" };
      if (env.MODE === "tamper") appendFileSync(join(stage, "main.js"), "changed");
      if (env.MODE === "edit") appendFileSync(join(env.LIVE, "main.js"), "edit");
      return { status: 0 };
    };
    // The window as the installer sees it through herdr-app: closed unless WINDOW=open,
    // in which case a layout switch lands in shared.json as the window would write it.
    child.execFileSync = (command, args, options) => {
      assert.equal(command, "herdr-app");
      if (args[0] === "--version") return "herdr-app 0.1.21";
      if (args[0] === "status") {
        if (process.env.WINDOW === "open") return "{}";
        if (process.env.WINDOW === "unknown") throw Object.assign(new Error("timed out"), { status: 1, stderr: "" });
        throw Object.assign(new Error("exit 2"), { status: 2, stderr: "herdr-app: no Herdr window at x" });
      }
      if (args[0] === "do" && args[1] === "layout.switch" && process.env.WINDOW === "open") {
        const path = join(options.env.HERDR_APP_HOME, "shared.json");
        let shared = {};
        try { shared = JSON.parse(readFileSync(path, "utf8")); } catch {}
        writeFileSync(path, JSON.stringify({ ...shared, layout: args[3] }));
        return "{}";
      }
      throw new Error("unexpected herdr-app " + args.join(" "));
    };
    syncBuiltinESMExports();
  `);
  function run(action, { fail = false, mode, bin = cli, layout, window } = {}) {
    const env = { ...process.env, HERDR_APP_HOME: home, TMPDIR: temp, TEMP: temp, TMP: temp,
      MODE: mode, LIVE: dir, LOG: temp, LAYOUT: layout, WINDOW: window };
    return execute(temp, process.execPath, ["--import", pathToFileURL(hook).href, bin, action], env, fail ? 1 : 0);
  }
  return { temp, home, mods, dir, run };
}

test("status is read-only and a failed or altered check leaves no installed files", t => {
  const { temp, home, run } = profile(t);
  assert.match(run("status"), /absent/);
  assert.match(run("update", { fail: true }), /install first/);
  assert.match(run("install", { mode: "fail", fail: true }), /rejected/);
  assert.match(run("install", { mode: "tamper", fail: true }), /changed during check/);
  assert.equal(existsSync(home), false);
  assert.equal(existsSync(text(join(temp, "checked"))), false);
});

test("install adopts only an exact manual copy and does not rewrite it", t => {
  const { dir, run } = profile(t);
  mkdirSync(dir, { recursive: true });
  for (const name of files) copyFileSync(join(source, name), join(dir, name));
  const mod = join(dir, "mod.json");
  const original = text(mod);
  assert.equal(original, JSON.stringify(JSON.parse(original), null, 2) + "\n");
  writeFileSync(mod, JSON.stringify(JSON.parse(original)));
  for (const action of ["install", "update", "remove"])
    assert.match(run(action, { fail: true }), /Unowned/);
  assert.equal(text(mod), JSON.stringify(JSON.parse(original)));
  writeFileSync(mod, original);
  const oldTime = statSync(mod).mtimeMs;
  assert.match(run("status"), /adoptable/);
  assert.match(run("remove", { fail: true }), /Unowned/);
  assert.match(run("install", { mode: "fail", fail: true }), /rejected/);
  assert.equal(existsSync(join(dir, receipt)), false);
  assert.match(run("install"), /adopted/);
  assert.match(run("install"), /installed/);
  assert.equal(statSync(mod).mtimeMs, oldTime);
});

test("edited files, missing files and damaged receipts block all replacements and removal", t => {
  const { dir, run } = profile(t);
  run("install");
  for (const name of ["code.js", receipt]) {
    const path = join(dir, name), before = text(path);
    appendFileSync(path, "edit");
    for (const action of ["status", "install", "update", "remove"])
      assert.match(run(action, { fail: true }), /Modified/);
    assert.equal(text(path), before + "edit");
    writeFileSync(path, before);
  }
  renameSync(join(dir, "main.js"), join(dir, "saved"));
  assert.match(run("remove", { fail: true }), /Damaged install. Run herdr-code repair/);
  assert.equal(text(join(dir, "saved")), text(join(source, "main.js")));
});

test("update checks the new package, re-reads the live files, and preserves unrelated data", t => {
  const { temp, dir, home, run } = profile(t);
  const bin = join(temp, "bin", "herdr-code.js"), next = join(temp, "mods", "herdr-code");
  mkdirSync(join(temp, "bin"));
  mkdirSync(next, { recursive: true });
  copyFileSync(cli, bin);
  mkdirSync(join(temp, "lib"));
  copyFileSync(join(root, "lib", "herdr-code-button.js"), join(temp, "lib", "herdr-code-button.js"));
  copyFileSync(join(root, "package.json"), join(temp, "package.json"));
  for (const name of files) copyFileSync(join(source, name), join(next, name));
  appendFileSync(join(next, "main.js"), "\n// new version\n");
  run("install");
  const other = join(dir, "other.txt"), main = join(dir, "main.js");
  writeFileSync(other, "unmanaged");
  const old = text(main);
  assert.match(run("status", { bin }), /different/);
  assert.match(run("install", { bin, fail: true }), /Run update/);
  assert.match(run("update", { bin, mode: "fail", fail: true }), /rejected/);
  assert.equal(text(main), old);
  assert.match(run("update", { bin, mode: "edit", fail: true }), /Modified/);
  assert.equal(text(main), old + "edit");
  writeFileSync(main, old);
  run("update", { bin });
  assert.equal(text(main), text(join(next, "main.js")));
  assert.match(run("status", { bin }), /installed/);
  run("remove", { bin });
  assert.equal(text(other), "unmanaged");
  assert.deepEqual(readdirSync(dir), ["other.txt"]);
  assert.equal(existsSync(join(home, ".herdr-code.lock")), false);
});

test("refuse linked directories, linked files and conflicting locks", t => {
  const { temp, home, mods, dir, run } = profile(t);
  const elsewhere = join(temp, "elsewhere");
  mkdirSync(elsewhere);
  for (const path of [home, mods, dir]) {
    symlinkSync(elsewhere, path, "junction");
    assert.match(run("install", { fail: true }), /symlinks/);
    assert.deepEqual(readdirSync(elsewhere), []);
    rmSync(path);
    if (path !== dir) mkdirSync(path);
  }
  run("install");
  const lock = join(home, ".herdr-code.lock");
  mkdirSync(lock);
  assert.match(run("remove", { fail: true }), /EEXIST/);
  assert.ok(existsSync(lock));
  linkSync(join(dir, "code.js"), join(elsewhere, "copy"));
  assert.match(run("remove", { fail: true }), /linked file/);
  assert.equal(text(join(elsewhere, "copy")), text(join(source, "code.js")));
});

test("uninstall deletes Herdr's editor files with the folder, also when left by an earlier uninstall", t => {
  const { dir, run } = profile(t);
  const generated = ["gpui-kit.d.ts", "jsconfig.json"];
  run("install");
  for (const name of generated) writeFileSync(join(dir, name), "written by Herdr " + name);
  assert.match(run("uninstall"), /uninstalled[\s\S]*deleted the folder .*herdr-code with the editor files Herdr wrote there/);
  assert.equal(existsSync(dir), false);
  assert.match(run("status"), /absent/);
  // A folder an earlier version left behind with only these files goes on the next uninstall.
  mkdirSync(dir, { recursive: true });
  for (const name of generated) writeFileSync(join(dir, name), "left behind");
  assert.match(run("status"), /absent/);
  assert.match(run("uninstall"), /not installed, nothing to uninstall[\s\S]*deleted the folder/);
  assert.equal(existsSync(dir), false);
  assert.match(run("uninstall"), /not installed, nothing to uninstall/);
  assert.doesNotMatch(run("uninstall"), /deleted the folder/);
  // Anything else in the folder keeps it, and the uninstall says so.
  run("install");
  writeFileSync(join(dir, "jsconfig.json"), "{}");
  writeFileSync(join(dir, "notes.txt"), "mine");
  assert.match(run("uninstall"), /kept the folder .*herdr-code, because it holds other files: notes\.txt/);
  assert.deepEqual(readdirSync(dir).sort(), ["jsconfig.json", "notes.txt"]);
  // Reinstalling over Herdr's files works as before.
  rmSync(join(dir, "notes.txt"));
  run("install");
  assert.match(run("status"), /installed/);
});

test("a folder that cannot be deleted leaves the uninstall successful and says what to do", { skip: process.platform === "win32" || process.getuid?.() === 0 }, t => {
  const { dir, run } = profile(t);
  run("install");
  writeFileSync(join(dir, "jsconfig.json"), "{}");
  run("uninstall");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "jsconfig.json"), "{}");
  chmodSync(dir, 0o555);
  t.after(() => { try { chmodSync(dir, 0o755); } catch { /* already deleted */ } });
  const out = run("uninstall");
  assert.match(out, /not installed, nothing to uninstall[\s\S]*could not delete the folder .*herdr-code \(EACCES\); close Herdr Desktop and run uninstall once more/);
  chmodSync(dir, 0o755);
  assert.match(run("uninstall"), /deleted the folder/);
});

test("uninstall deletes the editor files again when an open window writes them right after", t => {
  const { temp, dir, run } = profile(t);
  run("install");
  writeFileSync(join(dir, "jsconfig.json"), "{}");
  // Stands in for the window: once the folder is gone it writes both files back, once.
  const writer = join(temp, "writer.mjs");
  writeFileSync(writer, [
    'import { existsSync, mkdirSync, writeFileSync } from "node:fs";',
    'const dir = process.argv[2]; let seen = false;',
    'const stop = Date.now() + 20000;',
    'const timer = setInterval(() => {',
    '  if (existsSync(dir + "/main.js")) seen = true;',
    '  if (seen && !existsSync(dir)) { mkdirSync(dir, { recursive: true }); writeFileSync(dir + "/jsconfig.json", "{}"); writeFileSync(dir + "/gpui-kit.d.ts", ""); clearInterval(timer); }',
    '  if (Date.now() > stop) clearInterval(timer);',
    '}, 20);',
  ].join("\n"));
  const child = spawn(process.execPath, [writer, dir], { stdio: "ignore" });
  t.after(() => child.kill());
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  assert.match(run("uninstall"), /deleted the folder/);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  assert.equal(existsSync(dir), false);
});

test("generated files do not mask partial installs, name collisions or foreign code", t => {
  const { dir, run } = profile(t);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "jsconfig.json"), "{}");
  for (const name of ["code.js", "MOD.JSON", "other.js", "other.MJS", "other.cjs", receipt]) {
    const file = join(dir, name);
    writeFileSync(file, "preserve");
    run("install", { fail: true });
    assert.equal(text(file), "preserve");
    rmSync(file);
  }
  run("install");
  writeFileSync(join(dir, "other.js"), "preserve");
  for (const action of ["install", "update", "remove"])
    assert.match(run(action, { fail: true }), /Foreign/);
  assert.equal(text(join(dir, "other.js")), "preserve");
});

const old = join(root, "test", "fixtures", "0.1.0");
const oldCli = join(old, "bin", "herdr-code.js");
const digest = path => createHash("sha256").update(readFileSync(path)).digest("hex");

test("the shipped digests match the 0.1.0 release files", async () => {
  const { shipped } = await import(pathToFileURL(cli).href);
  for (const name of files) assert.equal(shipped["0.1.0"][name], digest(join(old, "mods", "herdr-code", name)));
});

test("install and update upgrade a palette-only 0.1.0 install, then repeat harmlessly", t => {
  for (const action of ["install", "update"]) {
    const { dir, run } = profile(t);
    assert.match(run("install", { bin: oldCli }), /installed/);
    assert.match(run("status"), /different \(0\.1\.0 installed/);
    writeFileSync(join(dir, "jsconfig.json"), "{}");
    assert.match(run(action), /updated to/);
    for (const name of files) assert.equal(text(join(dir, name)), text(join(source, name)));
    assert.equal(JSON.parse(text(join(dir, receipt))).version, version);
    assert.match(run("install"), /installed/);
    assert.match(run("update"), /up to date/);
    assert.match(run("repair"), /nothing to repair/);
    assert.equal(text(join(dir, "jsconfig.json")), "{}");
    assert.match(run("remove"), /uninstalled[\s\S]*deleted the folder/);
    assert.equal(existsSync(dir), false);
  }
});

test("repair restores missing or shipped files and keeps a person's edits", t => {
  const { dir, home, run } = profile(t);
  run("install", { bin: oldCli });
  rmSync(join(dir, "main.js"));
  assert.match(run("status", { fail: true }), /run herdr-code repair/i);
  for (const action of ["install", "update", "remove"]) assert.match(run(action, { fail: true }), /repair/);
  assert.match(run("repair", { mode: "fail", fail: true }), /rejected/);
  assert.deepEqual(readdirSync(dir).sort(), [receipt, "code.js", "mod.json"]);
  assert.match(run("repair"), /repaired/);
  assert.match(run("status"), /installed/);
  appendFileSync(join(dir, "code.js"), "// mine\n");
  assert.match(run("repair", { fail: true }), /Modified/);
  assert.match(text(join(dir, "code.js")), /\/\/ mine/);
  assert.equal(existsSync(join(home, ".herdr-code.lock")), false);
});

test("repair adopts a receiptless 0.1.0 copy but never foreign code", t => {
  const { dir, run } = profile(t);
  mkdirSync(dir, { recursive: true });
  for (const name of files) copyFileSync(join(old, "mods", "herdr-code", name), join(dir, name));
  assert.match(run("install", { fail: true }), /older copy. Run herdr-code repair/);
  writeFileSync(join(dir, "extra.js"), "keep");
  assert.match(run("repair", { fail: true }), /Foreign/);
  rmSync(join(dir, "extra.js"));
  assert.match(run("repair"), /repaired/);
  assert.match(run("status"), /installed/);
});

test("install never downgrades a newer install", t => {
  const { temp, run } = profile(t);
  const newer = join(temp, "newer");
  mkdirSync(join(newer, "bin"), { recursive: true });
  mkdirSync(join(newer, "mods", "herdr-code"), { recursive: true });
  copyFileSync(cli, join(newer, "bin", "herdr-code.js"));
  mkdirSync(join(newer, "lib"));
  copyFileSync(join(root, "lib", "herdr-code-button.js"), join(newer, "lib", "herdr-code-button.js"));
  for (const name of files) copyFileSync(join(source, name), join(newer, "mods", "herdr-code", name));
  writeFileSync(join(newer, "package.json"), JSON.stringify({ ...JSON.parse(text(join(root, "package.json"))), version: "99.0.0" }));
  run("install", { bin: join(newer, "bin", "herdr-code.js") });
  assert.match(run("install", { fail: true }), /99\.0\.0 is installed. Run update/);
  assert.match(run("update"), /updated to/);
});

// A copy of this package whose button module is replaced by a stand-in.
function withButton(temp, module) {
  const pack = join(temp, "pack");
  for (const sub of ["bin", "lib", join("mods", "herdr-code")]) mkdirSync(join(pack, sub), { recursive: true });
  copyFileSync(cli, join(pack, "bin", "herdr-code.js"));
  copyFileSync(join(root, "package.json"), join(pack, "package.json"));
  for (const name of files) copyFileSync(join(source, name), join(pack, "mods", "herdr-code", name));
  writeFileSync(join(pack, "lib", "herdr-code-button.js"), module);
  return join(pack, "bin", "herdr-code.js");
}

const standIn = String.raw`
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const log = (home, call) => appendFileSync(join(home, "..", "button.log"), JSON.stringify({ call, installed: existsSync(join(home, "mods", "herdr-code", "main.js")) }) + "\n");
export async function place({ home }) {
  log(home, "place");
  const mode = process.env.LAYOUT;
  if (mode === "throw") throw new Error("disk full");
  if (mode === "manual") return { state: "manual", message: "unsafe", manual: "Do exactly this by hand.", notes: [] };
  return { state: "placed", message: "placed the button", notes: [] };
}
export async function unplace({ home }) {
  log(home, "unplace");
  const mode = process.env.LAYOUT;
  if (mode === "throw") throw new Error("disk full");
  if (mode === "manual") return { state: "manual", message: "unsafe", manual: "Do exactly this by hand.", notes: [] };
  return { state: "removed", message: "removed the button", notes: [] };
}
export function buttonStatus() { return { active: "herdr-code", placed: ["herdr-code"], shown: true }; }
`;

test("the button follows every mod change and a failed placement rolls the mod back", t => {
  const { temp, home, dir, run } = profile(t);
  const bin = withButton(temp, standIn);
  const calls = () => text(join(temp, "button.log")).trim().split("\n").map(line => JSON.parse(line));
  const lock = join(home, ".herdr-code.lock");

  assert.match(run("install", { bin, layout: "throw", fail: true }), /could not be placed.*disk full/);
  assert.match(run("status", { bin }), /absent/);
  assert.equal(existsSync(lock), false);
  assert.deepEqual(calls().at(-1), { call: "place", installed: true });

  const out = run("install", { bin, layout: "manual" });
  assert.match(out, /herdr-code: installed/);
  assert.ok(out.includes("Manual step:\nDo exactly this by hand.\n"), out);
  assert.match(run("install", { bin }), /installed[\s\S]*placed the button/);
  assert.match(run("status", { bin }), /installed, button shown/);

  // Uninstall keeps the mod when its button stays, and takes the button away first.
  assert.match(run("uninstall", { bin, layout: "manual", fail: true }), /button was not removed[\s\S]*Do exactly this by hand\./);
  assert.match(run("status", { bin }), /installed/);
  assert.match(run("uninstall", { bin, layout: "throw", fail: true }), /disk full/);
  assert.match(run("status", { bin }), /installed/);
  const start = calls().length;
  assert.match(run("uninstall", { bin }), /uninstalled[\s\S]*removed the button[\s\S]*kept on purpose/);
  assert.deepEqual(calls().slice(start), [{ call: "unplace", installed: true }]);
  assert.equal(existsSync(join(dir, "main.js")), false);
  assert.equal(existsSync(lock), false);
});

test("a failed placement during an upgrade restores the 0.1.0 files", t => {
  const { temp, dir, run } = profile(t);
  const bin = withButton(temp, standIn);
  run("install", { bin: oldCli });
  const before = files.map(name => text(join(dir, name))).concat(text(join(dir, receipt)));
  assert.match(run("install", { bin, layout: "throw", fail: true }), /disk full/);
  assert.deepEqual(files.map(name => text(join(dir, name))).concat(text(join(dir, receipt))), before);
  assert.match(run("status", { bin }), /0\.1\.0 installed/);
});

// Minimal stand-ins for Herdr's locally installed main layout and tab row mod, written for the
// tests: the real files come from the person's Herdr and are never shipped.
const stockMain = () => ({ id: "root", type: "row", children: [
  { id: "sidebar", type: "column", size: { px: 268 }, children: [{ id: "spaces", type: "block", content: { mod: "sheet-side" } }] },
  { id: "work", type: "column", children: [
    { id: "tabs", type: "block", size: { px: 46 }, window_drag: true, content: { mod: "sheet-tabs" } },
    { id: "main", type: "block", content: { tab: "active" } },
  ] },
] });
const fixture = join(root, "test", "fixtures", "sheet-tabs");
const stockRow = { "main.js": text(join(fixture, "main.js")), "sidebar.js": text(join(fixture, "sidebar.js")) };
const ANCHOR = '.when(panelIcons && enabled.includes("files")';
const MARK = "// herdr-code: Code button";
const pretty = value => JSON.stringify(value, null, 2) + "\n";
const read = (home, name) => JSON.parse(text(join(home, "layouts", name + ".json")));
const shown = home => JSON.parse(text(join(home, "shared.json"))).layout;
const rowDir = home => join(home, "mods", "herdr-code-tabs");
const ownLines = body => body.split("\n").filter(line => line.endsWith(MARK));
// Another mod's line in a tab row, as a neutral fictional example.
const otherLine = '        .when(true, el => el.child(div().id("desk-clock"))) // desk-clock';
const putBefore = (body, line) => body.replace(/^(.*)\.when\(panelIcons && enabled\.includes\("files"\)/m, (all) => line + "\n" + all);
const drop = (body, line) => body.split("\n").filter(l => l !== line).join("\n");

function stockProfile(home) {
  mkdirSync(join(home, "layouts"), { recursive: true });
  writeFileSync(join(home, "layouts", "main.json"), pretty(stockMain()));
  writeFileSync(join(home, "settings.json"), pretty({ layouts: { main: { pane_gaps: "8" } }, font_size: 15 }));
  writeFileSync(join(home, "code-hosts.json"), JSON.stringify({ "build-box": "build-box" }));
  writeFileSync(join(home, "keys.json"), JSON.stringify({ global: { "ctrl-alt-e": "app.palette" } }));
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "main", "workspace.panels": ["files"] }));
  const stock = join(home, "mods", "sheet-tabs");
  mkdirSync(stock, { recursive: true });
  for (const [name, body] of Object.entries(stockRow)) writeFileSync(join(stock, name), body);
  writeFileSync(join(stock, "mod.json"), '{ "place": "none", "title": "Sheet tabs" }');
  writeFileSync(join(stock, "jsconfig.json"), "{}");
}

const personal = home => ["layouts/main.json", "code-hosts.json", "keys.json", "mods/sheet-tabs/main.js", "mods/sheet-tabs/sidebar.js"].map(name => text(join(home, name)));
const panels = home => JSON.parse(text(join(home, "shared.json")))["workspace.panels"];

test("install shows a personal copy of main whose tab row has the button; uninstall deletes both and shows main", t => {
  for (const window of [undefined, "open"]) {
    const { home, dir, run } = profile(t);
    stockProfile(home);
    const before = personal(home);
    assert.match(run("install", { window }), /showed the layout "Herdr \+ Code" with the Code button at the right end of the tab row/);
    assert.equal(shown(home), "herdr-code");
    const copy = read(home, "herdr-code");
    assert.equal(copy.title, "Herdr + Code");
    assert.deepEqual(copy.cloned_from, { name: "main", version: "0.1.21" });
    // Only the tab row node changed: it uses this package's copy of the tab row.
    const expected = stockMain();
    expected.children[1].children[0].content.mod = "herdr-code-tabs";
    const { title, cloned_from, ...rest } = copy;
    assert.equal(JSON.stringify(rest), JSON.stringify(expected));
    // The copy is the installed tab row with its own popup name and one marked line before Files.
    const row = text(join(rowDir(home), "main.js"));
    const lines = ownLines(row);
    assert.equal(lines.length, 1);
    assert.equal(row.split("\n")[row.split("\n").findIndex(l => l.includes(ANCHOR)) - 1], lines[0]);
    assert.equal(drop(row, lines[0]), stockRow["main.js"].replace('mod: "sheet-tabs", kind: "popup"', 'mod: "herdr-code-tabs", kind: "popup"'));
    assert.equal(text(join(rowDir(home), "sidebar.js")), stockRow["sidebar.js"]);
    assert.deepEqual(JSON.parse(text(join(home, "settings.json"))).layouts["herdr-code"], { pane_gaps: "8" });
    assert.deepEqual(panels(home), ["files"]);
    assert.match(run("status", { window }), /installed, button shown/);
    assert.doesNotMatch(run("status", { window }), /older/);
    const placed = text(join(rowDir(home), "main.js"));
    assert.doesNotMatch(run("install", { window }), /showed|added/);
    assert.match(run("update", { window }), /up to date/);
    assert.equal(text(join(rowDir(home), "main.js")), placed);
    assert.deepEqual(personal(home), before);

    // Herdr writes its editor files into the copy too; they go with it.
    writeFileSync(join(rowDir(home), "jsconfig.json"), "{}");
    const out = run("uninstall", { window });
    assert.match(out, /uninstalled[\s\S]*removed the Code button and the layout "Herdr \+ Code"; the window shows main again/);
    assert.match(out, /kept on purpose: your SSH host aliases in .*code-hosts\.json and any Look choices .* in .*settings\.json/);
    assert.equal(shown(home), "main");
    assert.deepEqual(panels(home), ["files"]);
    for (const gone of ["layouts/herdr-code.json", ".herdr-code-layout.json", "mods/herdr-code-tabs", "mods/herdr-code"])
      assert.equal(existsSync(join(home, gone)), false, gone);
    assert.deepEqual(personal(home), before);
    // Repeating it, and the earlier name remove, are harmless.
    assert.match(run("uninstall", { window }), /not installed, nothing to uninstall/);
    assert.match(run("remove", { window }), /not installed, nothing to uninstall/);
    assert.match(run("--help"), /install\|update\|status\|repair\|uninstall/);
  }
});

test("another mod present in the profile but not placed stays unplaced and unmentioned", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  const other = join(home, "mods", "desk-clock");
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, "mod.json"), JSON.stringify({ place: "none" }));
  writeFileSync(join(other, "main.js"), "export default class Clock {}\n");
  const outputs = [run("install"), run("status"), run("update"), run("uninstall")];
  for (const out of outputs) assert.doesNotMatch(out, /desk-clock/);
  assert.equal(text(join(other, "main.js")), "export default class Clock {}\n");
});

test("another mod's line added to the copy survives uninstall byte for byte, and the window keeps the copy", t => {
  for (const window of [undefined, "open"]) {
    for (const where of ["before", "after"]) {
      const { home, run } = profile(t);
      stockProfile(home);
      run("install", { window });
      const path = join(rowDir(home), "main.js");
      const placed = text(path);
      const own = ownLines(placed)[0];
      // The other line lands right before this package's line, or between it and Files.
      const withOther = where === "before" ? placed.replace(own, otherLine + "\n" + own) : putBefore(placed, otherLine);
      writeFileSync(path, withOther);
      const out = run("uninstall", { window });
      assert.match(out, /kept the tab row copy .*herdr-code-tabs without the button, because it holds other content; a later uninstall deletes it once that content is gone/);
      assert.equal(text(path), drop(withOther, own));
      assert.ok(text(path).includes(otherLine));
      assert.equal(shown(home), "herdr-code");
      assert.equal(read(home, "herdr-code").children[1].children[0].content.mod, "herdr-code-tabs");
      // A repeat changes nothing.
      const kept = text(path);
      assert.match(run("uninstall", { window }), /not installed, nothing to uninstall/);
      assert.equal(text(path), kept);
      // Once the other line is gone, a later uninstall cleans up and shows main.
      writeFileSync(path, drop(kept, otherLine));
      assert.match(run("uninstall", { window }), /removed the Code button and the layout "Herdr \+ Code"; the window shows main again/);
      assert.equal(existsSync(rowDir(home)), false);
      assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
      assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
      assert.equal(shown(home), "main");
    }
  }
});

test("when the other line goes first, uninstall removes everything", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  run("install");
  const path = join(rowDir(home), "main.js");
  const placed = text(path);
  writeFileSync(path, putBefore(placed, otherLine));
  writeFileSync(path, drop(text(path), otherLine));
  assert.equal(text(path), placed);
  assert.match(run("uninstall"), /removed the Code button and the layout/);
  assert.equal(existsSync(rowDir(home)), false);
});

// A layout of another mod that shows its own copy of the tab row, with a line of its own.
function otherCopy(home) {
  const mod = join(home, "mods", "desk-tabs");
  mkdirSync(mod, { recursive: true });
  const body = putBefore(stockRow["main.js"], otherLine);
  writeFileSync(join(mod, "main.js"), body);
  writeFileSync(join(mod, "sidebar.js"), stockRow["sidebar.js"]);
  writeFileSync(join(mod, "mod.json"), "{}\n");
  const layout = stockMain();
  layout.children[1].children[0].content.mod = "desk-tabs";
  writeFileSync(join(home, "layouts", "desk.json"), pretty(layout));
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "desk" }));
  return { path: join(mod, "main.js"), body, layout: pretty(layout) };
}

test("in another copy of the tab row, only the recorded line goes in and comes out, in either order", t => {
  for (const order of ["mine-first", "other-first", "other-deleted"]) {
    const { home, run } = profile(t);
    stockProfile(home);
    const { path, body, layout } = otherCopy(home);
    assert.match(run("install"), /added the Code button to the tab row of the layout "desk" \(mods\/desk-tabs\/main\.js\)/);
    const placed = text(path);
    const own = ownLines(placed)[0];
    assert.equal(drop(placed, own), body);
    assert.equal(existsSync(rowDir(home)), false);
    assert.equal(text(join(home, "layouts", "desk.json")), layout);
    assert.match(run("status"), /button shown/);
    assert.doesNotMatch(run("install"), /added/);
    if (order === "other-first") writeFileSync(path, drop(placed, otherLine));
    if (order === "other-deleted") { rmSync(join(home, "mods", "desk-tabs"), { recursive: true }); rmSync(join(home, "layouts", "desk.json")); }
    const out = run("uninstall");
    assert.match(out, /uninstalled/);
    if (order === "mine-first") { assert.match(out, /removed the Code button/); assert.equal(text(path), body); }
    if (order === "other-first") assert.equal(text(path), stockRow["main.js"]);
    if (order === "other-deleted") assert.equal(existsSync(path), false);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
    assert.equal(shown(home), "desk");
    assert.match(run("uninstall"), /not installed, nothing to uninstall/);
  }
});

test("a person's own layout on Herdr's tab row points only that node to the copy, and gets it back byte for byte", t => {
  for (const name of ["desk", "My Layout"]) {
    const { home, run } = profile(t);
    stockProfile(home);
    const path = join(home, "layouts", name + ".json");
    const original = JSON.stringify(stockMain(), null, 4);
    writeFileSync(path, original);
    writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: name }));
    assert.match(run("install"), new RegExp('added the Code button to the tab row of the layout "' + name + '"'));
    const expected = stockMain();
    expected.children[1].children[0].content.mod = "herdr-code-tabs";
    assert.equal(JSON.stringify(read(home, name)), JSON.stringify(expected));
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
    assert.match(run("status"), /button shown/);
    assert.match(run("uninstall"), /removed the Code button/);
    assert.equal(text(path), original);
    assert.equal(existsSync(rowDir(home)), false);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
  }
  // Edited after install: the node is pointed back and the edit stays.
  const { home, run } = profile(t);
  stockProfile(home);
  writeFileSync(join(home, "layouts", "desk.json"), pretty(stockMain()));
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "desk" }));
  run("install");
  const edited = read(home, "desk");
  edited.children[0].size = { px: 300 };
  writeFileSync(join(home, "layouts", "desk.json"), pretty(edited));
  run("uninstall");
  const back = read(home, "desk");
  assert.equal(back.children[1].children[0].content.mod, "sheet-tabs");
  assert.deepEqual(back.children[0].size, { px: 300 });
});

test("without a safe place the tab row is not changed and the manual step is printed", t => {
  const cases = {
    "no single Files line": home => writeFileSync(join(home, "mods", "sheet-tabs", "main.js"), stockRow["main.js"].replace(ANCHOR, ".when(false")),
    "two tab rows": home => {
      const layout = stockMain();
      layout.children[1].children.push({ id: "tabs-2", type: "block", content: { mod: "sheet-tabs" } });
      writeFileSync(join(home, "layouts", "desk.json"), pretty(layout));
      writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "desk" }));
    },
    "shipped layout": home => writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "terminals" })),
    "no tab row mod": home => rmSync(join(home, "mods", "sheet-tabs"), { recursive: true }),
    "foreign folder of the same name": home => { mkdirSync(rowDir(home), { recursive: true }); writeFileSync(join(rowDir(home), "main.js"), "// someone else's\n"); },
  };
  for (const [label, setup] of Object.entries(cases)) {
    const { home, run } = profile(t);
    stockProfile(home);
    setup(home);
    const snapshot = () => readdirSync(home, { recursive: true }).filter(n => !n.startsWith("mods" + (process.platform === "win32" ? "\\" : "/") + "herdr-code" + (process.platform === "win32" ? "\\" : "/")) && n !== join("mods", "herdr-code"))
      .sort().map(n => { const p = join(home, n); return statSync(p).isFile() ? n + "=" + text(p) : n; });
    const before = snapshot();
    const out = run("install");
    assert.match(out, /installed[\s\S]*the Code button was not placed[\s\S]*Manual step:[\s\S]*The tab row was not changed/, label);
    assert.ok(out.includes("// herdr-code: Code button"), label);
    assert.deepEqual(snapshot(), before, label);
    assert.match(run("uninstall"), /uninstalled/, label);
  }
});

test("after a Herdr update, status says the copy is older and update refreshes it, keeping other lines", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  run("install");
  const stockPath = join(home, "mods", "sheet-tabs", "main.js");
  const newer = stockRow["main.js"].replace("const captions = w?.buttons ? 100 : 0;", "const captions = w?.buttons ? 104 : 0;");
  writeFileSync(stockPath, newer);
  assert.match(run("status"), /button shown; its copy of the tab row is older than Herdr's installed tab row, run update/);
  // Another mod's line right before Files moves along.
  const path = join(rowDir(home), "main.js");
  writeFileSync(path, putBefore(text(path), otherLine));
  const out = run("update");
  assert.match(out, /refreshed the tab row copy from Herdr's installed tab row/);
  assert.match(out, /kept 1 other line\(s\) of the tab row copy in place/);
  const body = text(path);
  assert.ok(body.includes("? 104 : 0"));
  assert.ok(body.includes(otherLine));
  assert.equal(ownLines(body).length, 1);
  assert.equal(drop(drop(body, ownLines(body)[0]), otherLine), newer.replace('mod: "sheet-tabs", kind: "popup"', 'mod: "herdr-code-tabs", kind: "popup"'));
  assert.doesNotMatch(run("status"), /older/);
  // A change elsewhere in the copy keeps the file as it is, and says so.
  writeFileSync(path, body.replace("const t = theme();", "const t = theme(); // tuned"));
  writeFileSync(stockPath, newer.replace("? 104 : 0", "? 108 : 0"));
  const edited = text(path);
  assert.match(run("update"), /kept the tab row copy .* as it is, because main\.js holds other changes; it is older than Herdr's installed tab row/);
  assert.equal(text(path), edited);
  assert.match(run("status"), /older than Herdr's installed tab row/);
  assert.match(run("uninstall"), /kept the tab row copy/);
  assert.ok(text(path).includes("// tuned"));
  assert.equal(ownLines(text(path)).length, 0);
});

// The button of version 0.2.3: a block left of the tabs in the personal copy.
function leftButton(home) {
  const tree = stockMain();
  const { id, type, children } = tree;
  const button = { id: "herdr-code-button", type: "block", size: { px: 96 }, window_drag: true, content: { mod: "herdr-code", props: { part: "button" } } };
  const wrap = layout => {
    const work = layout.children[1];
    const tabs = work.children[0];
    work.children[0] = { id: "herdr-code-top", type: "row", size: tabs.size, children: [button, { id: "herdr-code-rest", type: "column", size: { weight: 1 }, children: [tabs] }] };
    return layout;
  };
  const receiptData = { schema: 1, copy: null, layouts: {} };
  const copy = { id, type, title: "Herdr + Code", cloned_from: { name: "main", version: "0.1.21" }, children };
  receiptData.copy = { base: createHash("sha256").update(pretty(copy)).digest("hex") };
  const placed = pretty(wrap(JSON.parse(JSON.stringify(copy))));
  writeFileSync(join(home, "layouts", "herdr-code.json"), placed);
  receiptData.layouts["herdr-code"] = { written: createHash("sha256").update(placed).digest("hex") };
  writeFileSync(join(home, ".herdr-code-layout.json"), pretty(receiptData));
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "herdr-code" }));
}

test("update and uninstall move or remove the button of the released version, with no leftovers", t => {
  for (const window of [undefined, "open"]) {
    // Update: the left block goes, the copy's tab row gets the button.
    let { home, run } = profile(t);
    stockProfile(home);
    run("install");
    run("uninstall");
    leftButton(home);
    assert.match(run("status"), /the button of an earlier version is still left of the tabs, run update/);
    let out = run("install", { window });
    assert.match(out, /took the Code button of an earlier version away from the left of the tabs/);
    const ids = JSON.stringify(read(home, "herdr-code"));
    assert.doesNotMatch(ids, /herdr-code-top|herdr-code-rest|"part"/);
    assert.equal(read(home, "herdr-code").children[1].children[0].content.mod, "herdr-code-tabs");
    assert.equal(shown(home), "herdr-code");
    assert.match(run("status"), /button shown/);
    assert.doesNotMatch(run("status"), /earlier version/);
    assert.match(run("uninstall", { window }), /removed the Code button and the layout "Herdr \+ Code"/);
    for (const gone of ["layouts/herdr-code.json", ".herdr-code-layout.json", "mods/herdr-code-tabs"]) assert.equal(existsSync(join(home, gone)), false, gone);
    assert.equal(shown(home), "main");

    // Uninstall straight from the released version.
    ({ home, run } = profile(t));
    stockProfile(home);
    leftButton(home);
    out = run("uninstall", { window });
    assert.match(out, /removed the Code button and the layout "Herdr \+ Code"; the window shows main again/);
    for (const gone of ["layouts/herdr-code.json", ".herdr-code-layout.json", "mods/herdr-code-tabs"]) assert.equal(existsSync(join(home, gone)), false, gone);

  }
});

test("a person's layout with the released left button gets its own text back on uninstall", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  const original = pretty(stockMain());
  const placed = pretty({ ...stockMain(), children: [stockMain().children[0], { id: "work", type: "column", children: [
    { id: "herdr-code-top", type: "row", size: { px: 46 }, children: [
      { id: "herdr-code-button", type: "block", size: { px: 96 }, window_drag: true, content: { mod: "herdr-code", props: { part: "button" } } },
      { id: "herdr-code-rest", type: "column", size: { weight: 1 }, children: [stockMain().children[1].children[0]] }] },
    stockMain().children[1].children[1]] }] });
  writeFileSync(join(home, "layouts", "desk.json"), placed);
  writeFileSync(join(home, ".herdr-code-layout.json"), pretty({ schema: 1, copy: null, layouts: { desk: { original, written: createHash("sha256").update(placed).digest("hex") } } }));
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "desk" }));
  assert.match(run("uninstall"), /took the Code button of an earlier version away from the left of the tabs/);
  assert.equal(text(join(home, "layouts", "desk.json")), original);
  assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
  // Install instead: the left block goes and the node points to the copy.
  writeFileSync(join(home, "layouts", "desk.json"), placed);
  writeFileSync(join(home, ".herdr-code-layout.json"), pretty({ schema: 1, copy: null, layouts: { desk: { original, written: createHash("sha256").update(placed).digest("hex") } } }));
  assert.match(run("install"), /added the Code button to the tab row of the layout "desk"[\s\S]*took the Code button of an earlier version away/);
  assert.doesNotMatch(text(join(home, "layouts", "desk.json")), /herdr-code-top|"part"/);
  run("uninstall");
  assert.equal(text(join(home, "layouts", "desk.json")), original);
});

function earlierLayout(home, { edit = false } = {}) {
  const layout = stockMain();
  layout.children[1].children[0].content = { mod: "herdr-extensions-tabs" };
  const files = {
    "layouts/herdr-extensions.json": pretty(layout),
    "mods/herdr-extensions-tabs/mod.json": "{}\n",
    "mods/herdr-extensions-tabs/main.js": "export default class Tabs {}\n",
  };
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(home, name, ".."), { recursive: true });
    writeFileSync(join(home, name), body);
  }
  const hashes = Object.fromEntries(Object.entries(files).map(([n, b]) => [n, createHash("sha256").update(b).digest("hex")]));
  writeFileSync(join(home, ".herdr-extensions-layout.json"), JSON.stringify({ schema: 1, helper: 2, extensions: [], files: hashes, show: "done" }));
  writeFileSync(join(home, "mods", "herdr-extensions-tabs", "jsconfig.json"), "{}");
  if (edit) appendFileSync(join(home, "mods", "herdr-extensions-tabs", "main.js"), "// mine\n");
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "herdr-extensions" }));
}

test("an update retires the unchanged layout of an earlier version and places only the button", t => {
  for (const window of [undefined, "open"]) {
    const { home, run } = profile(t);
    run("install", { bin: oldCli });
    stockProfile(home);
    earlierLayout(home);
    const out = run("install", { window });
    assert.match(out, /updated to[\s\S]*showed the layout "Herdr \+ Code"[\s\S]*retired the layout of an earlier version/);
    assert.equal(existsSync(join(home, "layouts", "herdr-extensions.json")), false);
    assert.equal(existsSync(join(home, "mods", "herdr-extensions-tabs")), false);
    assert.equal(existsSync(join(home, ".herdr-extensions-layout.json")), false);
    assert.equal(shown(home), "herdr-code");
    assert.deepEqual(JSON.parse(text(join(home, "settings.json"))).font_size, 15);
    assert.match(run("uninstall", { window }), /uninstalled/);
    assert.equal(shown(home), "main");
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
  }
});

test("uninstall right after an earlier version retires its unchanged layout and shows main", t => {
  for (const window of [undefined, "open"]) {
    const { home, run } = profile(t);
    run("install", { bin: oldCli });
    stockProfile(home);
    earlierLayout(home);
    const out = run("uninstall", { window });
    assert.match(out, /uninstalled[\s\S]*retired the layout of an earlier version; the window shows main again/);
    assert.equal(shown(home), "main");
    assert.equal(existsSync(join(home, "layouts", "herdr-extensions.json")), false);
    assert.match(run("uninstall", { window }), /not installed, nothing to uninstall/);
  }
});

test("an edited layout of an earlier version is kept and reported", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  earlierLayout(home, { edit: true });
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "main" }));
  const out = run("install");
  assert.match(out, /kept the layout "herdr-extensions" of an earlier version \(edited: mods\/herdr-extensions-tabs\/main\.js\)/);
  assert.ok(existsSync(join(home, "layouts", "herdr-extensions.json")));
  assert.ok(existsSync(join(home, ".herdr-extensions-layout.json")));
  assert.match(run("uninstall"), /kept the layout "herdr-extensions"/);
});

test("an uninstall that cannot switch the window away changes no file and keeps the mod", t => {
  for (const extra of ["plain", "other copy"]) {
    const { home, dir, run } = profile(t);
    stockProfile(home);
    run("install");
    if (extra === "other copy") {
      // A line in another copy of the tab row, recorded by an earlier install.
      const { path } = otherCopy(home);
      run("install");
      writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "herdr-code" }));
      assert.equal(ownLines(text(path)).length, 1);
    }
    const files = () => readdirSync(home, { recursive: true }).sort().map(n => { const p = join(home, n); return statSync(p).isFile() ? n + "=" + text(p) : n; });
    const before = files();
    assert.match(run("uninstall", { window: "unknown", fail: true }), /button was not removed, so the mod was kept[\s\S]*Nothing was changed/);
    assert.deepEqual(files(), before);
    assert.ok(existsSync(join(dir, "main.js")));
    assert.match(run("uninstall"), /removed the Code button and the layout "Herdr \+ Code"/);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
  }
});

test("a row of the released version kept for another mod's block is reported once, not as a button", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  leftButton(home);
  const copy = read(home, "herdr-code");
  copy.children[1].children[0].children[1].children.push({ id: "desk-clock", type: "block", size: { px: 72 }, content: { mod: "desk-clock" } });
  writeFileSync(join(home, "layouts", "herdr-code.json"), pretty(copy));
  assert.match(run("install"), /left the row "herdr-code-top" in the layout "herdr-code", because it holds other content/);
  assert.doesNotMatch(run("status"), /earlier version/);
  assert.doesNotMatch(run("update"), /left the row/);
  assert.ok(JSON.stringify(read(home, "herdr-code")).includes("desk-clock"));
  assert.match(run("uninstall"), /kept the layout "Herdr \+ Code" with Herdr's own tab row, because it holds other content/);
  assert.ok(JSON.stringify(read(home, "herdr-code")).includes("desk-clock"));
  assert.equal(existsSync(rowDir(home)), false);
});

test("a leftover copy folder with only Herdr's editor files is cleaned by a later uninstall", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  mkdirSync(rowDir(home), { recursive: true });
  writeFileSync(join(rowDir(home), "jsconfig.json"), "{}");
  writeFileSync(join(rowDir(home), "gpui-kit.d.ts"), "");
  assert.match(run("uninstall"), /not installed, nothing to uninstall/);
  assert.equal(existsSync(rowDir(home)), false);
});

test("a failed write puts every file back and rolls the mod back", t => {
  for (const blocked of [".herdr-code-layout.json.herdr-code-tmp", "layouts/herdr-code.json.herdr-code-tmp"]) {
    const { home, dir, run } = profile(t);
    stockProfile(home);
    const before = text(join(home, "settings.json"));
    mkdirSync(join(home, blocked), { recursive: true });
    assert.match(run("install", { fail: true }), /could not be placed/);
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false, blocked);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false, blocked);
    for (const name of ["main.js", "sidebar.js", "mod.json"]) assert.equal(existsSync(join(rowDir(home), name)), false, blocked);
    assert.equal(shown(home), "main");
    assert.equal(text(join(home, "settings.json")), before);
    assert.equal(existsSync(join(dir, "main.js")), false);
    rmSync(join(home, blocked), { recursive: true });
    assert.match(run("install"), /showed the layout "Herdr \+ Code"/);
  }
});
