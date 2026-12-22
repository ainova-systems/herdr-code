import assert from "node:assert/strict";
import { run as execute } from "./process.mjs";
import {
  appendFileSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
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
    // The window as the layout helper sees it through herdr-app: closed unless WINDOW=open,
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
  copyFileSync(join(root, "lib", "herdr-layout.js"), join(temp, "lib", "herdr-layout.js"));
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

test("Herdr support files alone count as absent across removal and reinstall", t => {
  const { dir, run } = profile(t);
  run("install");
  const generated = ["gpui-kit.d.ts", "jsconfig.json"];
  for (const name of generated) writeFileSync(join(dir, name), "preserve " + name);
  run("remove");
  assert.match(run("status"), /absent/);
  assert.deepEqual(readdirSync(dir).sort(), generated);
  run("install");
  assert.match(run("status"), /installed/);
  for (const name of generated) assert.equal(text(join(dir, name)), "preserve " + name);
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
    assert.match(run("remove"), /removed/);
    assert.deepEqual(readdirSync(dir), ["jsconfig.json"]);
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
  copyFileSync(join(root, "lib", "herdr-layout.js"), join(newer, "lib", "herdr-layout.js"));
  for (const name of files) copyFileSync(join(source, name), join(newer, "mods", "herdr-code", name));
  writeFileSync(join(newer, "package.json"), JSON.stringify({ ...JSON.parse(text(join(root, "package.json"))), version: "99.0.0" }));
  run("install", { bin: join(newer, "bin", "herdr-code.js") });
  assert.match(run("install", { fail: true }), /99\.0\.0 is installed. Run update/);
  assert.match(run("update"), /updated to/);
});

// A copy of this package whose layout helper is replaced by a stand-in.
function withHelper(temp, helper) {
  const pack = join(temp, "pack");
  for (const sub of ["bin", "lib", join("mods", "herdr-code")]) mkdirSync(join(pack, sub), { recursive: true });
  copyFileSync(cli, join(pack, "bin", "herdr-code.js"));
  copyFileSync(join(root, "package.json"), join(pack, "package.json"));
  for (const name of files) copyFileSync(join(source, name), join(pack, "mods", "herdr-code", name));
  writeFileSync(join(pack, "lib", "herdr-layout.js"), helper);
  return join(pack, "bin", "herdr-code.js");
}

const standIn = String.raw`
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
export async function syncLayout({ home, herdrApp, exclude, dryRun }) {
  const present = existsSync(join(home, "mods", "herdr-code", "main.js")) && !exclude.includes("code");
  const installed = existsSync(join(home, "mods", "herdr-code", "main.js"));
  appendFileSync(join(home, "..", "sync.log"), JSON.stringify({ herdrApp, exclude, dryRun, present, installed }) + "\n");
  const mode = process.env.LAYOUT;
  if (mode === "throw") throw new Error("disk full");
  if (mode === "manual") return { state: "manual", message: "unsafe", extensions: [], manual: "Do exactly this by hand." };
  return { state: present ? "placed" : "removed", message: present ? "placed the button" : "removed the button", extensions: present ? ["code"] : [] };
}
export function layoutStatus() { return { placed: true, shown: true, active: "herdr-extensions", extensions: ["code"], modified: [] }; }
`;

test("the button follows every mod change and a failed placement rolls the mod back", t => {
  const { temp, home, dir, run } = profile(t);
  const bin = withHelper(temp, standIn);
  const calls = () => text(join(temp, "sync.log")).trim().split("\n").map(line => JSON.parse(line));
  const lock = join(home, ".herdr-code.lock");

  assert.match(run("install", { bin, layout: "throw", fail: true }), /could not be placed.*disk full/);
  assert.match(run("status", { bin }), /absent/);
  assert.equal(existsSync(lock), false);
  assert.deepEqual(calls().at(-1), { herdrApp: "herdr-app", exclude: [], present: true, installed: true });

  const out = run("install", { bin, layout: "manual" });
  assert.match(out, /herdr-code: installed/);
  assert.ok(out.includes("Manual step:\nDo exactly this by hand.\n"), out);
  assert.match(run("install", { bin }), /installed[\s\S]*placed the button/);
  assert.match(run("status", { bin }), /installed, button shown/);

  // Removal keeps the mod when its button stays.
  assert.match(run("remove", { bin, layout: "manual", fail: true }), /button was not removed[\s\S]*Do exactly this by hand\./);
  assert.match(run("status", { bin }), /installed/);
  assert.deepEqual(calls().at(-1), { herdrApp: "herdr-app", exclude: ["code"], present: false, installed: true });
  assert.match(run("remove", { bin, layout: "throw", fail: true }), /disk full/);
  assert.match(run("status", { bin }), /installed/);
  const start = calls().length;
  assert.match(run("remove", { bin }), /removed[\s\S]*removed the button/);
  // First without the button while the mod still exists, then once more without the mod.
  assert.deepEqual(calls().slice(start).map(c => [c.exclude, c.installed]), [[["code"], true], [[], false]]);
  assert.equal(existsSync(join(dir, "main.js")), false);
  // A removal with the mod already gone still takes a leftover button away.
  assert.match(run("remove", { bin }), /absent[\s\S]*removed the button/);
  assert.equal(existsSync(lock), false);
});

test("a failed placement during an upgrade restores the 0.1.0 files", t => {
  const { temp, dir, run } = profile(t);
  const bin = withHelper(temp, standIn);
  run("install", { bin: oldCli });
  const before = files.map(name => text(join(dir, name))).concat(text(join(dir, receipt)));
  assert.match(run("install", { bin, layout: "throw", fail: true }), /disk full/);
  assert.deepEqual(files.map(name => text(join(dir, name))).concat(text(join(dir, receipt))), before);
  assert.match(run("status", { bin }), /0\.1\.0 installed/);
});

// A minimal stand-in for Herdr's locally installed main layout and tab row, written by the
// test: the real files come from the person's Herdr and are never shipped.
function stockProfile(home) {
  mkdirSync(join(home, "layouts"), { recursive: true });
  mkdirSync(join(home, "mods", "sheet-tabs"), { recursive: true });
  writeFileSync(join(home, "layouts", "main.json"), JSON.stringify({ id: "root", type: "column", children: [
    { id: "tabs", type: "block", content: { mod: "sheet-tabs" } },
    { id: "panel", type: "column", children: [{ id: "panel-body", type: "stack", active: "files",
      children: [{ id: "files", type: "block", content: { mod: "files" } }] }] },
  ] }));
  writeFileSync(join(home, "mods", "sheet-tabs", "mod.json"), JSON.stringify({ place: "none", title: "Sheet tabs" }));
  writeFileSync(join(home, "mods", "sheet-tabs", "main.js"), [
    'import { View, svg } from "gpui-kit";',
    'export default class Tabs extends View {',
    '  render() {',
    '    const enabled = shared("workspace.panels") ?? ["files", "changes"];',
    '    const panelWidths = (enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0);',
    '    const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;',
    '    openOverlay({ mod: "sheet-tabs", kind: "popup", width: 220 });',
    '    return h_flex()',
    '        .when(panelIcons && enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))',
    '        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")));',
    '  }',
    '}',
  ].join("\n"));
}

test("with the shared helper the Code button goes before Files and leaves with the mod", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  const stock = text(join(home, "layouts", "main.json"));
  assert.match(run("install"), /managed layout "Herdr \+ extensions" with code/);
  const layout = JSON.parse(text(join(home, "layouts", "herdr-extensions.json")));
  assert.equal(layout.children[0].content.mod, "herdr-extensions-tabs");
  const tabs = text(join(home, "mods", "herdr-extensions-tabs", "main.js"));
  const code = tabs.indexOf('extensionButtons("before-files"'), files_ = tabs.indexOf('panelButton("files", "Files"');
  assert.ok(code > 0 && code < files_, "the Code button comes before Files");
  assert.match(tabs, /"open":"herdr-code"/);
  assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "herdr-extensions");
  assert.match(run("status"), /installed, button shown/);
  assert.doesNotMatch(run("install"), /managed layout/);
  assert.equal(text(join(home, "layouts", "main.json")), stock);
  assert.match(run("remove"), /removed the managed layout/);
  assert.equal(existsSync(join(home, "layouts", "herdr-extensions.json")), false);
  assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "main");
  assert.equal(text(join(home, "layouts", "main.json")), stock);
});

test("next to Operator, either can be installed and removed first", t => {
  for (const order of [["code", "operator"], ["operator", "code"]]) {
    const { home, run } = profile(t);
    stockProfile(home);
    const operator = present => {
      for (const mod of ["operator-panel", "task-board"]) {
        const folder = join(home, "mods", mod);
        if (present) {
          mkdirSync(folder, { recursive: true });
          writeFileSync(join(folder, "mod.json"), "{}");
          writeFileSync(join(folder, "main.js"), "export default class {}");
        } else rmSync(folder, { recursive: true, force: true });
      }
    };
    const tabs = () => text(join(home, "mods", "herdr-extensions-tabs", "main.js"));
    // Operator's installer calls the same helper; here its mods appear before or after ours.
    if (order[0] === "operator") operator(true);
    run("install");
    if (order[0] === "code") { operator(true); run("install"); }
    assert.match(tabs(), /"open":"herdr-code"/);
    assert.match(tabs(), /"id":"operator-panel"/);
    run("remove");
    assert.doesNotMatch(tabs(), /herdr-code/);
    assert.match(tabs(), /"id":"operator-panel"/);
    assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "herdr-extensions");
    operator(false);
    run("remove");
    assert.equal(existsSync(join(home, "layouts", "herdr-extensions.json")), false);
  }
});

test("a hand-edited managed layout is kept and the manual step is printed", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  run("install");
  const path = join(home, "layouts", "herdr-extensions.json");
  appendFileSync(path, " ");
  const edited = text(path);
  const out = run("update");
  assert.match(out, /Manual step:\nThe managed layout files/);
  assert.match(run("status"), /edited by hand/);
  assert.match(run("remove", { fail: true }), /button was not removed/);
  assert.equal(text(path), edited);
  assert.match(run("status"), /installed/);
});

test("a person's own layout is not replaced", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: "mine" }));
  const out = run("install");
  assert.match(out, /installed[\s\S]*Manual step:\nThe buttons were not placed/);
  assert.equal(existsSync(join(home, "layouts", "herdr-extensions.json")), false);
  assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "mine");
});

test("with the window open the layout switches through herdr-app, on install and on removal", t => {
  const { home, run } = profile(t);
  stockProfile(home);
  assert.match(run("install", { window: "open" }), /managed layout "Herdr \+ extensions" with code/);
  assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "herdr-extensions");
  assert.match(run("status", { window: "open" }), /button shown/);
  assert.match(run("remove", { window: "open" }), /removed the managed layout/);
  assert.equal(JSON.parse(text(join(home, "shared.json"))).layout, "main");
});
