#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync,
  rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const source = fileURLToPath(new URL("../mods/herdr-code/", import.meta.url));
const files = ["code.js", "main.js", "mod.json"];
const receipt = ".herdr-code.json";
const generated = ["gpui-kit.d.ts", "jsconfig.json"];
const actions = ["install", "status", "update", "repair", "uninstall"];
// "remove" is the earlier name of uninstall and keeps working.
const aliases = { remove: "uninstall" };
const usage = "Usage: herdr-code <install|update|status|repair|uninstall>";

// SHA-256 of the runtime files of every published release. Repair restores a file only when its
// bytes are one of these or it is missing, so a person's own edits are never overwritten.
export const shipped = {
  "0.1.0": {
    "code.js": "43186be53b89e04239a880506c8e3d253534789fae0ae424693549d6ccd3921a",
    "main.js": "ec019fa5a3bd97b339896f3d0d0b9b441f9cc4ee079831a81f50716d8242cf60",
    "mod.json": "0ea96940771ddfe6c6026f4587dea128a4b0fa88687dd217ec35bcef476d2ac3",
  },
};

const stat = path => lstatSync(path, { throwIfNoEntry: false });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function directory(path) {
  const entry = stat(path);
  if (entry && !entry.isDirectory()) throw Error("Expected a directory without symlinks: " + path);
  return Boolean(entry);
}

function read(path) {
  const entry = stat(path);
  if (!entry?.isFile() || entry.nlink !== 1) throw Error("Missing or linked file: " + path);
  return readFileSync(path);
}

// Only these fixed file names are ever managed. A receipt cannot specify paths.
function payload(dir) {
  return Object.fromEntries(files.map(name => [name, read(join(dir, name))]));
}

function record(version, data) {
  const hash = createHash("sha256").update(pkg.name).update("\0").update(version);
  for (const name of files) hash.update("\0" + name + "\0" + data[name].length + ":").update(data[name]);
  return Buffer.from(JSON.stringify({ owner: pkg.name, version, sha256: hash.digest("hex") }) + "\n");
}

// Entries other than the managed files: Herdr's support files are fine, code is not.
function foreign(dir, names) {
  for (const name of names) {
    if (files.includes(name) || name === receipt) continue;
    if (!stat(join(dir, name))?.isFile() || /\.[cm]?jsx?$/i.test(name) ||
        [...files, receipt].includes(name.toLowerCase()))
      throw Error("Foreign code or conflicting entry in mod directory: " + name +
        ". Move it out of " + dir + " yourself, then run the command again.");
  }
}

// The state of the installed mod relative to the invoked package. Conflicts throw.
function inspect(dir, current) {
  if (!directory(dir)) return "absent";
  const names = readdirSync(dir);
  foreign(dir, names);
  // Herdr creates these files itself, including on Windows. Never claim them.
  if (names.every(name => generated.includes(name))) return "absent";
  if (!names.includes(receipt)) {
    if (files.every(name => names.includes(name)) && record(pkg.version, payload(dir)).equals(current))
      return "adoptable";
    throw Error(diagnose(dir, current) ? "Unowned or older copy. Run herdr-code repair to restore it." :
      "Unowned mod directory. Back it up and move it aside before installing.");
  }
  const bytes = read(join(dir, receipt));
  for (const name of files) if (names.includes(name)) read(join(dir, name)); // refuses linked files
  let version;
  try { version = JSON.parse(bytes).version; } catch { /* reject below */ }
  let valid = false;
  try { valid = typeof version === "string" && bytes.equals(record(version, payload(dir))); }
  catch { /* a missing managed file */ }
  if (!valid) throw Error(diagnose(dir, current) ? "Damaged install. Run herdr-code repair to restore it." :
    "Modified mod or invalid receipt. Back up your changes and restore the original files first.");
  return bytes.equals(current) ? "installed" : "different";
}

// A plan for repair: every managed file is missing or holds bytes a release shipped.
// Returns the names to move aside with their digests, or null when anything is a person's edit.
function diagnose(dir, current) {
  const names = readdirSync(dir);
  const known = new Set(Object.values(shipped).flatMap(Object.values));
  for (const name of files) known.add(sha(readFileSync(join(source, name))));
  const plan = {};
  for (const name of files) {
    if (!names.includes(name)) continue;
    const entry = stat(join(dir, name));
    if (!entry?.isFile() || entry.nlink !== 1) return null;
    const digest = sha(readFileSync(join(dir, name)));
    if (!known.has(digest)) return null;
    plan[name] = digest;
  }
  if (names.includes(receipt)) {
    const entry = stat(join(dir, receipt));
    if (!entry?.isFile() || entry.nlink !== 1) return null;
    const bytes = readFileSync(join(dir, receipt));
    let owner;
    try { owner = JSON.parse(bytes).owner; } catch { /* not ours */ }
    if (owner !== pkg.name) return null;
    plan[receipt] = sha(bytes);
  }
  return plan;
}

function check(data, current) {
  const temp = mkdtempSync(join(tmpdir(), "herdr-code-"));
  try {
    const stage = join(temp, "mods", "herdr-code");
    mkdirSync(stage, { recursive: true });
    for (const name of files) writeFileSync(join(stage, name), data[name], { flag: "wx" });
    const result = spawnSync("herdr-app", ["check", stage], {
      env: { ...process.env, HERDR_APP_HOME: temp }, encoding: "utf8", timeout: 60000,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.error) throw Error("Cannot run herdr-app check: " + result.error.message);
    if (result.status !== 0)
      throw Error(("herdr-app check failed. " + (result.stderr || result.stdout || result.signal)).trim());
    // Herdr can generate editor support files. Only deploy the bytes it checked.
    if (!record(pkg.version, payload(stage)).equals(current)) throw Error("Staged mod changed during check.");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// The files a step moves aside (with their digests) and whether it writes the package.
function planFor(dir, action, state, current) {
  if (action === "repair") {
    const plan = diagnose(dir, current);
    if (!plan) throw Error("Mod changed during check. Try again.");
    return { move: plan, write: "all" };
  }
  const present = directory(dir) ? readdirSync(dir) : [];
  const move = {};
  if (action === "uninstall" || state === "different")
    for (const name of [receipt, ...files]) if (present.includes(name)) move[name] = sha(read(join(dir, name)));
  const write = action === "uninstall" || state === "installed" ? "none" : state === "adoptable" ? "receipt" : "all";
  return { move, write };
}

// Applies a step and returns { commit, rollback }. The lock folder holds the originals until then.
function deploy(home, mods, dir, action, before, data, current) {
  mkdirSync(home, { recursive: true });
  directory(home);
  const backup = join(home, ".herdr-code.lock");
  mkdirSync(backup, { mode: 0o700 });
  const moved = [], written = [];
  let created = false;
  try {
    if (!directory(mods)) mkdirSync(mods);
    const state = action === "repair" ? before.state : inspect(dir, current);
    if (state !== before.state) throw Error("Mod changed during check. Try again.");
    const { move, write } = planFor(dir, action, state, current);
    if (JSON.stringify(move) !== JSON.stringify(before.move)) throw Error("Mod changed during check. Try again.");
    if (!directory(dir)) {
      mkdirSync(dir);
      created = true;
    }
    // Detach the manifest first and the receipt last. Leave unrelated files where they are.
    for (const name of [receipt, ...files].filter(name => name in move).reverse()) {
      renameSync(join(dir, name), join(backup, name));
      moved.push(name);
      if (sha(read(join(backup, name))) !== move[name]) throw Error("Mod changed during the operation.");
    }
    if (write === "all") {
      for (const name of files) {
        writeFileSync(join(dir, name), data[name], { flag: "wx" });
        written.push(name);
      }
    }
    if (write !== "none") {
      writeFileSync(join(dir, receipt), current, { flag: "wx" });
      written.push(receipt);
    }
  } catch (error) {
    rollback(error);
  }
  // Roll back only our own bytes. Keep the backup on any conflict.
  function rollback(error) {
    try {
      for (const name of written.reverse()) {
        const path = join(dir, name);
        if (!read(path).equals(name === receipt ? current : data[name])) throw Error("Concurrent edit");
        unlinkSync(path);
      }
      for (const name of moved.reverse()) {
        const path = join(backup, name);
        writeFileSync(join(dir, name), read(path), { flag: "wx" });
        unlinkSync(path);
      }
      if (created) rmdirSync(dir);
      rmdirSync(backup);
    } catch (failure) {
      throw Error(error.message + ". Recovery incomplete (" + failure.message + "). Inspect " + backup);
    }
    throw error;
  }
  return {
    rollback,
    commit() {
      for (const name of moved) unlinkSync(join(backup, name));
      rmdirSync(backup);
      if (action === "uninstall" && directory(dir)) {
        try { rmdirSync(dir); }
        catch (error) { if (error.code !== "ENOTEMPTY") throw error; }
      }
    },
  };
}

const older = (a, b) => {
  const parse = v => (v.match(/^(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

// Places the Code button in the shown layout, after the mod changed. Resolves a result whose
// state "manual" means nothing was changed and "manual" holds the step for the person.
async function placeButton(home) {
  const { place } = await import("../lib/herdr-code-button.js");
  return place({ home, herdrApp: "herdr-app" });
}

async function describeButton(home) {
  const { buttonStatus } = await import("../lib/herdr-code-button.js");
  const { active, placed, shown, stale, left } = buttonStatus(home);
  let text = shown ? "button shown" : placed.length
    ? "button placed in " + placed.map(n => "\"" + n + "\"").join(", ") + ", the window shows \"" + active + "\""
    : "button not placed";
  if (stale) text += "; its copy of the tab row is older than Herdr's installed tab row, run update";
  if (left) text += "; the button of an earlier version is still left of the tabs, run update";
  return text;
}

// Removal: take the button away while the mod is still there, so the window never names a
// missing mod, then remove the mod. A button that cannot be taken away keeps the mod; a mod
// that cannot be removed gets its button back.
// Herdr writes these editor files into every mod folder it sees. Uninstall deletes them with the
// folder when nothing else is in it. An open window can write them again right after, so the
// folder is checked a few times. Returns "none", "removed", "kept" (with the other names) or "again".
// A failure here never turns the finished uninstall into an error: it is reported as "failed".
function cleanFolder(dir) {
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
  const gone = error => { if (error.code !== "ENOENT") throw error; };
  try {
    for (let round = 0; round < 4; round++) {
      if (!directory(dir)) return { state: round ? "removed" : "none" };
      const names = readdirSync(dir);
      const other = names.filter(name => !generated.includes(name) || !stat(join(dir, name))?.isFile());
      if (other.length) return { state: "kept", other };
      for (const name of names) try { unlinkSync(join(dir, name)); } catch (error) { gone(error); }
      try { rmdirSync(dir); } catch (error) { if (error.code !== "ENOTEMPTY") gone(error); }
      pause();
    }
    return { state: directory(dir) ? "again" : "removed" };
  } catch (error) {
    return { state: "failed", error: error.code ?? error.message };
  }
}

async function removeAll(home, mods, dir, step, data, current, report, done) {
  if (!directory(home)) return report(done);
  const { unplace } = await import("../lib/herdr-code-button.js");
  const before = await unplace({ home, herdrApp: "herdr-app" });
  if (before.state === "manual") throw Error("The button was not removed, so the mod was kept. " + before.manual);
  if (step) {
    let change;
    try { change = deploy(home, mods, dir, "uninstall", step, data, current); }
    catch (error) {
      await placeButton(home).catch(() => {});
      throw error;
    }
    change.commit();
  }
  const folder = cleanFolder(dir);
  report(done);
  announce(before);
  if (folder.state === "removed") console.log("herdr-code: deleted the folder " + dir + " with the editor files Herdr wrote there");
  if (folder.state === "kept") console.log("herdr-code: kept the folder " + dir + ", because it holds other files: " + folder.other.join(", "));
  if (folder.state === "again") console.log("herdr-code: Herdr wrote its editor files into " + dir + " again; close Herdr Desktop and run uninstall once more to delete the folder");
  if (folder.state === "failed") console.log("herdr-code: could not delete the folder " + dir + " (" + folder.error + "); close Herdr Desktop and run uninstall once more");
  if (step) console.log("herdr-code: kept on purpose: your SSH host aliases in " + join(home, "code-hosts.json") +
    " and any Look choices for the layout \"" + "herdr-code" + "\" in " + join(home, "settings.json") + ".");
}

async function main(action, ...extra) {
  if (!action || ["--help", "-h"].includes(action)) return console.log(usage);
  action = aliases[action] ?? action;
  if (action === "--version") return console.log(pkg.version);
  if (extra.length || !actions.includes(action)) throw Error(usage);
  if (process.env.HERDR_APP_HOME === "") throw Error("HERDR_APP_HOME is empty.");
  const home = resolve(process.env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app"));
  const mods = join(home, "mods"), dir = join(mods, "herdr-code");
  const data = payload(source), current = record(pkg.version, data);
  const report = message => console.log("herdr-code: " + message + " (" + dir + ")");
  const present = directory(home) && directory(mods);

  // Decide the mod step: null when the mod already matches.
  let step = null, done;
  if (action === "repair") {
    let state;
    try { state = present ? inspect(dir, current) : "absent"; }
    catch (error) {
      const plan = directory(dir) && (foreign(dir, readdirSync(dir)), diagnose(dir, current));
      if (!plan) throw error;
      step = { state: "repair", move: plan };
      done = "repaired";
    }
    if (!step) {
      if (state === "absent") throw Error("Mod absent. Run install.");
      if (state === "adoptable") throw Error("Unowned copy. Run install to adopt it.");
      if (state === "different") throw Error("Installed copy is intact at another version. Run update.");
      done = "installed, nothing to repair";
    }
  } else {
    const state = present ? inspect(dir, current) : "absent";
    if (action === "status") {
      let text = state;
      if (state === "different") {
        const version = JSON.parse(read(join(dir, receipt))).version;
        text = "different (" + version + " installed, " + pkg.version + " available; run update)";
      }
      if (present) text += ", " + await describeButton(home);
      return report(text);
    }
    if (state === "absent" && action === "update") throw Error("Mod absent. Run install first.");
    if (state === "adoptable" && action !== "install") throw Error("Unowned copy. Run install to adopt it first.");
    if (state === "different" && action === "install") {
      const version = JSON.parse(read(join(dir, receipt))).version;
      if (!older(version, pkg.version))
        throw Error("Version " + version + " is installed. Run update to switch to " + pkg.version + ".");
    }
    if (action === "uninstall") {
      if (state !== "absent") step = { state, move: planFor(dir, action, state, current).move };
      done = state === "absent" ? "not installed, nothing to uninstall" : "uninstalled";
    } else if (state === "installed") {
      done = action === "update" ? "up to date" : "installed";
    } else {
      step = { state, move: planFor(dir, action, state, current).move };
      done = state === "adoptable" ? "adopted" : state === "different" ? "updated to " + pkg.version : "installed";
    }
  }
  if (step && action !== "uninstall") check(data, current);

  if (action === "uninstall") return removeAll(home, mods, dir, step, data, current, report, done);

  // The mod step stays revertible until the button follows it. Without a profile there is no layout.
  const change = step ? deploy(home, mods, dir, action, step, data, current) : null;
  let layout;
  try {
    layout = directory(home) ? await placeButton(home) : { state: "unchanged", message: "no Herdr profile" };
  } catch (error) {
    const failure = Error("The button could not be placed, so the mod was left as it was: " + error.message);
    if (change) change.rollback(failure);
    throw failure;
  }
  change?.commit();
  report(done);
  announce(layout);
}

function announce(layout) {
  if (layout.state === "manual") {
    console.log("herdr-code: the Code button was not placed; the palette entry Open in VS Code works. Manual step:");
    console.log(layout.manual);
  } else if (!["unchanged", "kept"].includes(layout.state)) {
    console.log("herdr-code: " + layout.message);
  }
  for (const note of layout.notes ?? []) console.log("herdr-code: " + note);
}

// npx runs this file through a link in node_modules/.bin. Tests import it without running it.
const invoked = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invoked) {
  main(...process.argv.slice(2)).catch(error => {
    console.error("herdr-code: " + error.message);
    process.exitCode = 1;
  });
}
