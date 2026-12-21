#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync,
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
const usage = "Usage: herdr-code <install|status|update|remove>";
const stat = path => lstatSync(path, { throwIfNoEntry: false });

function directory(path) {
  const entry = stat(path);
  if (entry && !entry.isDirectory()) throw Error(`Expected a directory without symlinks: ${path}`);
  return Boolean(entry);
}

function read(path) {
  const entry = stat(path);
  if (!entry?.isFile() || entry.nlink !== 1) throw Error(`Missing or linked file: ${path}`);
  return readFileSync(path);
}

// Only these fixed file names are ever managed. A receipt cannot specify paths.
function payload(dir) {
  return Object.fromEntries(files.map(name => [name, read(join(dir, name))]));
}

function record(version, data) {
  const hash = createHash("sha256").update(pkg.name).update("\0").update(version);
  for (const name of files) hash.update(`\0${name}\0${data[name].length}:`).update(data[name]);
  return Buffer.from(JSON.stringify({ owner: pkg.name, version, sha256: hash.digest("hex") }) + "\n");
}

function inspect(dir, current) {
  if (!directory(dir)) return "absent";
  const names = readdirSync(dir);
  for (const name of names) {
    if (files.includes(name) || name === receipt) continue;
    if (!stat(join(dir, name))?.isFile() || /\.[cm]?jsx?$/i.test(name) ||
        [...files, receipt].includes(name.toLowerCase()))
      throw Error(`Foreign code or conflicting entry in mod directory: ${name}`);
  }
  // Herdr creates these files itself, including on Windows. Never claim them.
  if (names.every(name => generated.includes(name))) return "absent";
  const marker = join(dir, receipt);
  if (!names.includes(receipt)) {
    if (files.every(name => names.includes(name)) && record(pkg.version, payload(dir)).equals(current))
      return "adoptable";
    throw Error("Unowned mod directory. Back it up and move it aside before installing.");
  }
  const bytes = read(marker);
  let version;
  try { version = JSON.parse(bytes).version; } catch { /* reject below */ }
  if (typeof version !== "string" || !bytes.equals(record(version, payload(dir))))
    throw Error("Modified mod or invalid receipt. Back up your changes and restore the original files first.");
  return bytes.equals(current) ? "installed" : "different";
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
    if (result.error) throw Error(`Cannot run herdr-app check: ${result.error.message}`);
    if (result.status !== 0)
      throw Error(`herdr-app check failed. ${result.stderr || result.stdout || result.signal}`.trim());
    // Herdr can generate editor support files. Only deploy the bytes it checked.
    if (!record(pkg.version, payload(stage)).equals(current)) throw Error("Staged mod changed during check.");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function deploy(home, mods, dir, action, before, data, current) {
  mkdirSync(home, { recursive: true });
  directory(home);
  const backup = join(home, ".herdr-code.lock");
  mkdirSync(backup, { mode: 0o700 });
  const moved = [], written = [];
  let created = false;
  try {
    if (!directory(mods)) mkdirSync(mods);
    const state = inspect(dir, current);
    if (state !== before) throw Error("Mod changed during check. Try again.");
    if (state === "absent" && !directory(dir)) {
      mkdirSync(dir);
      created = true;
    }
    if (action === "remove" || state === "different") {
      // Detach the manifest first. Leave unrelated files where they are.
      for (const name of [receipt, ...files].reverse()) {
        renameSync(join(dir, name), join(backup, name));
        moved.push(name);
      }
      inspect(backup, current);
    }
    if (action !== "remove" && state !== "installed") {
      if (state !== "adoptable") {
        for (const name of files) {
          writeFileSync(join(dir, name), data[name], { flag: "wx" });
          written.push(name);
        }
      }
      writeFileSync(join(dir, receipt), current, { flag: "wx" });
      written.push(receipt);
    }
  } catch (error) {
    // Roll back only our own bytes. Keep the backup on any conflict.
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
    } catch (rollback) {
      throw Error(`${error.message}. Recovery incomplete (${rollback.message}). Inspect ${backup}`);
    }
    throw error;
  }
  for (const name of moved) unlinkSync(join(backup, name));
  rmdirSync(backup);
  if (action === "remove") {
    try { rmdirSync(dir); }
    catch (error) { if (error.code !== "ENOTEMPTY") throw error; }
  }
}

function main(action, ...extra) {
  if (!action || ["--help", "-h"].includes(action)) return console.log(usage);
  if (extra.length || !["install", "status", "update", "remove"].includes(action)) throw Error(usage);
  if (process.env.HERDR_APP_HOME === "") throw Error("HERDR_APP_HOME is empty.");
  const home = resolve(process.env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app"));
  const mods = join(home, "mods"), dir = join(mods, "herdr-code");
  const data = payload(source), current = record(pkg.version, data);
  const state = directory(home) && directory(mods) ? inspect(dir, current) : "absent";
  const report = message => console.log(`herdr-code: ${message} (${dir})`);
  if (action === "status" || (state === "absent" && action === "remove")) return report(state);
  if (state === "absent" && action === "update") throw Error("Mod absent. Run install first.");
  if (state === "adoptable" && action !== "install") throw Error("Unowned copy. Run install to adopt it first.");
  if (state === "different" && action === "install") throw Error("Different version installed. Run update.");
  if (action !== "remove") check(data, current);
  deploy(home, mods, dir, action, state, data, current);
  report(action === "remove" ? "removed" : state === "adoptable" ? "adopted" :
    action === "update" ? "up to date" : "installed");
}

try { main(...process.argv.slice(2)); }
catch (error) {
  console.error(`herdr-code: ${error.message}`);
  process.exitCode = 1;
}
