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

// A minimal stand-in for Herdr's locally installed main layout, written by the test: the real
// file comes from the person's Herdr and is never shipped.
const stockMain = () => ({ id: "root", type: "row", children: [
  { id: "sidebar", type: "column", size: { px: 268 }, children: [{ id: "spaces", type: "block", content: { mod: "sheet-side" } }] },
  { id: "work", type: "column", children: [
    { id: "tabs", type: "block", size: { px: 46 }, window_drag: true, content: { mod: "sheet-tabs" } },
    { id: "main", type: "block", content: { tab: "active" } },
  ] },
] });
const pretty = value => JSON.stringify(value, null, 2) + "\n";
const read = (home, name) => JSON.parse(text(join(home, "layouts", name + ".json")));
const shown = home => JSON.parse(text(join(home, "shared.json"))).layout;
const nodeIds = tree => { const ids = []; const walk = n => { ids.push(n.id); (n.children ?? []).forEach(walk); }; walk(tree); return ids; };
// Another mod's block, as a neutral fictional example.
const otherBlock = { id: "desk-clock", type: "block", size: { px: 72 }, content: { mod: "desk-clock", props: { tz: "UTC" } } };

function stockProfile(home) {
  mkdirSync(join(home, "layouts"), { recursive: true });
  writeFileSync(join(home, "layouts", "main.json"), pretty(stockMain()));
  writeFileSync(join(home, "settings.json"), pretty({ layouts: { main: { pane_gaps: "8" } }, font_size: 15 }));
  writeFileSync(join(home, "code-hosts.json"), JSON.stringify({ "build-box": "build-box" }));
  writeFileSync(join(home, "keys.json"), JSON.stringify({ global: { "ctrl-alt-e": "app.palette" } }));
}

const personal = home => ["layouts/main.json", "code-hosts.json", "keys.json"].map(name => text(join(home, name)));

test("install places the button in a personal copy of main; uninstall deletes it and shows main", t => {
  for (const window of [undefined, "open"]) {
    const { home, dir, run } = profile(t);
    stockProfile(home);
    const before = personal(home);
    assert.match(run("install", { window }), /showed the layout "Herdr \+ Code" with the Code button/);
    assert.equal(shown(home), "herdr-code");
    const copy = read(home, "herdr-code");
    assert.equal(copy.title, "Herdr + Code");
    assert.deepEqual(copy.cloned_from, { name: "main", version: "0.1.21" });
    const top = copy.children[1].children[0];
    assert.deepEqual(top.children.map(c => c.id), ["herdr-code-button", "herdr-code-rest"]);
    assert.equal(JSON.stringify(top.children[1].children[0]), JSON.stringify(stockMain().children[1].children[0]));
    assert.deepEqual(JSON.parse(text(join(home, "settings.json"))).layouts["herdr-code"], { pane_gaps: "8" });
    assert.match(run("status", { window }), /installed, button shown/);
    assert.doesNotMatch(run("install", { window }), /showed|added/);
    assert.match(run("update", { window }), /up to date/);
    assert.deepEqual(personal(home), before);

    const out = run("uninstall", { window });
    assert.match(out, /uninstalled[\s\S]*removed the Code button and the layout "Herdr \+ Code"; the window shows main again/);
    assert.match(out, /kept on purpose: your SSH host aliases in .*code-hosts\.json and any Look choices .* in .*settings\.json/);
    assert.equal(shown(home), "main");
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
    assert.equal(existsSync(join(dir, "main.js")), false);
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

// The other mod takes its block away again, with the row and column it wrapped around things.
function takeBack(tree) {
  const walk = n => {
    if (!n.children) return n;
    n.children = n.children.filter(c => c.id !== "desk-clock").map(c => {
      if (c.id === "desk-row") { const inner = c.children.filter(x => x.id !== "desk-clock")[0]; return walk(inner.id === "desk-col" ? inner.children[0] : inner); }
      return walk(c);
    });
    return n;
  };
  return walk(tree);
}

// Another mod's block put inside or around the button's nodes after install.
const placements = {
  "inside the button row": copy => { copy.children[1].children[0].children.push(structuredClone(otherBlock)); },
  "inside the column that holds the tab row": copy => { copy.children[1].children[0].children[1].children.push(structuredClone(otherBlock)); },
  "around the button row": copy => {
    const work = copy.children[1];
    work.children[0] = { id: "desk-row", type: "row", size: { px: 46 }, children: [structuredClone(otherBlock), { id: "desk-col", type: "column", children: [work.children[0]] }] };
  },
  "around the tab row": copy => {
    const rest = copy.children[1].children[0].children[1];
    rest.children[0] = { id: "desk-row", type: "row", children: [structuredClone(otherBlock), rest.children[0]] };
  },
  "elsewhere in the layout": copy => { copy.children[0].children.push(structuredClone(otherBlock)); },
};

test("another mod's block inside or around the button survives install, update and uninstall, in either removal order", t => {
  for (const [where, put] of Object.entries(placements)) {
    for (const order of ["mine first", "other first"]) {
      const { home, run } = profile(t);
      stockProfile(home);
      run("install");
      const path = join(home, "layouts", "herdr-code.json");
      const copy = read(home, "herdr-code");
      put(copy);
      writeFileSync(path, pretty(copy));
      const theirs = JSON.stringify(otherBlock);
      // Install and update leave the layout as it is.
      const placed = text(path);
      run("install");
      run("update");
      assert.equal(text(path), placed, where);
      if (order === "other first") {
        writeFileSync(path, pretty(takeBack(JSON.parse(text(path)))));
        assert.match(run("uninstall"), /removed the Code button and the layout "Herdr \+ Code"/, where);
        assert.equal(existsSync(path), false, where);
        assert.equal(shown(home), "main");
        continue;
      }
      const out = run("uninstall");
      assert.match(out, /kept the layout "Herdr \+ Code" without the button, because it holds other content/, where);
      const after = JSON.parse(text(path));
      const found = [];
      const walk = n => { if (n.id === "desk-clock") found.push(JSON.stringify(n)); (n.children ?? []).forEach(walk); };
      walk(after);
      assert.deepEqual(found, [theirs], where);
      const ids = nodeIds(after);
      assert.ok(ids.includes("tabs") && !ids.includes("herdr-code-button"), where + ": " + ids);
      assert.doesNotMatch(text(path), /"mod": "herdr-code"/, where);
      assert.equal(shown(home), "herdr-code", where);
      // Later the other block goes; any later uninstall, with the mod already gone, cleans the copy up.
      writeFileSync(path, pretty(takeBack(after)));
      assert.match(run("uninstall"), /not installed, nothing to uninstall[\s\S]*removed[\s\S]*layout "Herdr \+ Code"; the window shows main again/, where);
      assert.equal(existsSync(path), false, where);
      assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false, where);
      assert.equal(shown(home), "main", where);
    }
  }
});

test("a kept copy is cleaned up by a later install and uninstall once the other block is gone", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  run("install");
  const path = join(home, "layouts", "herdr-code.json");
  const copy = read(home, "herdr-code");
  copy.children[0].children.push(structuredClone(otherBlock));
  writeFileSync(path, pretty(copy));
  assert.match(run("uninstall"), /because it holds other content/);
  const kept = read(home, "herdr-code");
  kept.children[0].children = kept.children[0].children.filter(c => c.id !== "desk-clock");
  writeFileSync(path, pretty(kept));
  assert.match(run("install"), /added the Code button to the layout "herdr-code"/);
  assert.match(run("uninstall"), /removed the Code button and the layout "Herdr \+ Code"; the window shows main again/);
  assert.equal(existsSync(path), false);
  assert.equal(shown(home), "main");
  assert.match(run("uninstall"), /not installed, nothing to uninstall/);
});

test("in a personal layout the button joins beside the tab row, in a column or a row, and leaves it byte for byte", t => {
  const parents = {
    column: stockMain(),
    row: (() => { const tree = stockMain(); const work = tree.children[1];
      work.children[0] = { id: "desk-row", type: "row", size: { px: 46 }, children: [structuredClone(otherBlock), { ...work.children[0], size: { weight: 1 } }] };
      return tree; })(),
  };
  for (const [kind, tree] of Object.entries(parents)) {
    for (const window of [undefined, "open"]) {
      const { home, run } = profile(t);
      stockProfile(home);
      const path = join(home, "layouts", "my-desk.json");
      // Formatted differently from the installer on purpose: untouched, it comes back byte for byte.
      const original = JSON.stringify(tree, null, 4) + "\n";
      writeFileSync(path, original);
      writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "my-desk" }));
      assert.match(run("install", { window }), /added the Code button to the layout "my-desk"/, kind);
      const ids = nodeIds(read(home, "my-desk"));
      assert.ok(ids.includes("herdr-code-button"), kind);
      if (kind === "row") assert.deepEqual(read(home, "my-desk").children[1].children[0].children.map(c => c.id), ["desk-clock", "herdr-code-button", "tabs"]);
      assert.match(run("status", { window }), /button shown/);
      assert.equal(shown(home), "my-desk");
      assert.match(run("uninstall", { window }), /removed the Code button/);
      assert.equal(text(path), original, kind);
      assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
    }
    // Edited after install: the button goes structurally and the rest stays as it is.
    const { home, run } = profile(t);
    stockProfile(home);
    const path = join(home, "layouts", "my-desk.json");
    writeFileSync(path, pretty(tree));
    writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "my-desk" }));
    run("install");
    const edited = read(home, "my-desk");
    edited.children[0].children.push({ id: "notes", type: "block", content: { mod: "notes" } });
    writeFileSync(path, pretty(edited));
    run("uninstall");
    const expected = structuredClone(tree);
    expected.children[0].children.push({ id: "notes", type: "block", content: { mod: "notes" } });
    assert.equal(text(path), pretty(expected), kind);
  }
});

test("layouts without a safe place get the manual step and stay unchanged", t => {
  for (const [name, tree] of [["terminals", null], ["mine", { id: "root", type: "column", children: [{ id: "body", type: "block", content: { tab: "active" } }] }]]) {
    const { home, run } = profile(t);
    stockProfile(home);
    if (tree) writeFileSync(join(home, "layouts", name + ".json"), pretty(tree));
    writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: name }));
    const before = tree ? text(join(home, "layouts", name + ".json")) : undefined;
    const out = run("install");
    assert.match(out, /installed[\s\S]*Manual step:\nThe Code button was not placed:/);
    assert.match(out, /"id":"herdr-code-button"/);
    if (tree) assert.equal(text(join(home, "layouts", name + ".json")), before);
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false);
    assert.equal(shown(home), name);
    assert.match(run("uninstall"), /uninstalled/);
  }
});

// The layout of an earlier version of this package: a copy of main whose tab row used a mod of
// its own, with a receipt of its files.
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

test("after a kept uninstall, install puts the button back into the own row and a repeat uninstall changes nothing", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  run("install");
  const path = join(home, "layouts", "herdr-code.json");
  // Another mod's block inside the button row, with a number written in its own way.
  const placed = text(path).replace('"id": "herdr-code-rest"', '"id": "herdr-code-rest"');
  const tree = JSON.parse(placed);
  tree.children[1].children[0].children.push(structuredClone(otherBlock));
  writeFileSync(path, pretty(tree));
  assert.match(run("uninstall"), /because it holds other content/);
  const kept = text(path).replace('"tz": "UTC"', '"tz": "UTC", "scale": 1.50');
  writeFileSync(path, kept);
  // A repeated uninstall leaves the kept copy exactly as it is.
  const again = run("uninstall");
  assert.doesNotMatch(again, /removed the Code button/);
  assert.match(again, /not installed, nothing to uninstall/);
  assert.equal(text(path), kept);
  // Install takes the own row back instead of refusing it.
  assert.match(run("install"), /added the Code button to the layout "herdr-code"/);
  const ids = nodeIds(read(home, "herdr-code"));
  assert.ok(ids.includes("herdr-code-button") && ids.includes("desk-clock"));
  assert.match(run("status"), /button shown/);
  assert.match(run("uninstall"), /because it holds other content/);
  assert.ok(text(path).includes('"desk-clock"'));
});

test("a layout name with spaces is placed and removed", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  const path = join(home, "layouts", "My Layout.json");
  const original = pretty(stockMain());
  writeFileSync(path, original);
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "My Layout" }));
  assert.match(run("install"), /added the Code button to the layout "My Layout"/);
  assert.match(run("uninstall"), /removed the Code button/);
  assert.equal(text(path), original);
  assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false);
});

test("a failed write puts every file back and rolls the mod back", t => {
  for (const blocked of [".herdr-code-layout.json.herdr-code-tmp", "layouts/herdr-code.json.herdr-code-tmp"]) {
    const { home, dir, run } = profile(t);
    stockProfile(home);
    writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "main" }));
    const before = text(join(home, "settings.json"));
    mkdirSync(join(home, blocked), { recursive: true });
    assert.match(run("install", { fail: true }), /could not be placed/);
    assert.equal(existsSync(join(home, "layouts", "herdr-code.json")), false, blocked);
    assert.equal(existsSync(join(home, ".herdr-code-layout.json")), false, blocked);
    assert.equal(shown(home), "main");
    assert.equal(text(join(home, "settings.json")), before);
    assert.equal(existsSync(join(dir, "main.js")), false);
    rmSync(join(home, blocked), { recursive: true });
    assert.match(run("install"), /showed the layout "Herdr \+ Code"/);
  }
});
