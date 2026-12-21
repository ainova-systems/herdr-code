import assert from "node:assert/strict";
import { run as execute } from "./process.mjs";
import {
  appendFileSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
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
    import { appendFileSync, readdirSync, writeFileSync } from "node:fs";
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
    syncBuiltinESMExports();
  `);
  function run(action, { fail = false, mode, bin = cli } = {}) {
    const env = { ...process.env, HERDR_APP_HOME: home, TMPDIR: temp, TEMP: temp, TMP: temp,
      MODE: mode, LIVE: dir, LOG: temp };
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
  assert.match(run("remove", { fail: true }), /Missing/);
  assert.equal(text(join(dir, "saved")), text(join(source, "main.js")));
});

test("update checks the new package, re-reads the live files, and preserves unrelated data", t => {
  const { temp, dir, home, run } = profile(t);
  const bin = join(temp, "bin", "herdr-code.js"), next = join(temp, "mods", "herdr-code");
  mkdirSync(join(temp, "bin"));
  mkdirSync(next, { recursive: true });
  copyFileSync(cli, bin);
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
