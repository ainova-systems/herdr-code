import assert from "node:assert/strict";
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./process.mjs";

const packed = process.argv.includes("--pack");
const root = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "herdr code "));
const env = {
  ...process.env, HOME: temp, USERPROFILE: temp, TMPDIR: temp, TMP: temp, TEMP: temp,
  XDG_CONFIG_HOME: join(temp, ".config"), XDG_CACHE_HOME: join(temp, "cache"),
  XDG_DATA_HOME: join(temp, "data"), XDG_STATE_HOME: join(temp, "state"),
  npm_config_cache: join(temp, "npm-cache"), npm_config_offline: "true",
  npm_config_update_notifier: "false", npm_config_audit: "false",
};
delete env.HERDR_APP_HOME;
if (packed) env.HERDR_APP_HOME = join(temp, "custom profile");
const home = env.HERDR_APP_HOME ?? join(temp, ".config", "herdr-app");
const dir = join(home, "mods", "herdr-code");
const runtime = ["code.js", "main.js", "mod.json"];

try {
  let args = [join(root, "bin", "herdr-code.js")];
  if (packed) {
    const npm = env.npm_execpath;
    assert.ok(npm, "Use npm run smoke:pack");
    // The release workflow sets the folder to keep and publish the archive tested here.
    const packDir = env.HERDR_CODE_PACK_DIR || temp;
    const result = run(temp, process.execPath,
      [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", packDir], env, 0, root);
    const [archive] = JSON.parse(result);
    assert.deepEqual(archive.files.map(file => file.path).sort(), [
      "LICENSE", "README.md", "RECIPE.md", "bin/herdr-code.js", "lib/herdr-code-button.js", "package.json",
      ...runtime.map(name => "mods/herdr-code/" + name),
    ].sort());
    // npm exec is the npx entry point. Use the actual archive and an empty offline cache.
    args = [npm, "exec", "--yes", "--offline", "--ignore-scripts", "--package=" + join(packDir, archive.filename), "--", "herdr-code"];
  }
  const cli = action => run(temp, process.execPath, [...args, action], env);
  assert.match(cli("status"), /herdr-code: absent/);
  assert.equal(existsSync(home), false);
  assert.match(cli("install"), /herdr-code: installed/);
  assert.deepEqual(readdirSync(dir).sort(), [".herdr-code.json", ...runtime]);
  for (const name of runtime)
    assert.deepEqual(readFileSync(join(dir, name)), readFileSync(join(root, "mods", "herdr-code", name)));
  assert.deepEqual(readdirSync(home), ["mods"]);
  for (const name of ["settings.json", "code-hosts.json", "keys.json"])
    writeFileSync(join(home, name), "{}\n");

  run(temp, "herdr-app", ["check", dir], env);
  const generated = ["gpui-kit.d.ts", "jsconfig.json"].filter(name => existsSync(join(dir, name)));
  assert.match(cli("uninstall"), /herdr-code: uninstalled[\s\S]*deleted the folder/);
  assert.match(cli("uninstall"), /not installed, nothing to uninstall/);
  assert.match(cli("remove"), /not installed, nothing to uninstall/);
  assert.match(cli("status"), /herdr-code: absent/);
  assert.equal(existsSync(dir), false);
  assert.match(cli("install"), /herdr-code: installed/);
  assert.match(cli("update"), /herdr-code: up to date/);
  assert.match(cli("status"), /herdr-code: installed/);
  cli("remove");
  for (const name of ["settings.json", "code-hosts.json", "keys.json"])
    assert.equal(readFileSync(join(home, name), "utf8"), "{}\n");
  console.log(`${packed ? "Packed CLI" : "Clean profile"} passed; uninstall deleted ${generated.length} Herdr editor files with the folder.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
