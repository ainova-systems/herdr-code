import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

// File descriptors also work on restricted runners without IPC sockets.
export function run(temp, command, args, env, expected = 0, cwd = temp) {
  const out = join(temp, "out.log"), err = join(temp, "err.log");
  const stdout = openSync(out, "w"), stderr = openSync(err, "w");
  try {
    const result = spawnSync(command, args, {
      cwd, env, timeout: 90000, stdio: ["ignore", stdout, stderr],
    });
    assert.ifError(result.error);
    const output = readFileSync(out, "utf8"), error = readFileSync(err, "utf8");
    assert.equal(result.status, expected, error + output);
    return expected ? error : output;
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
}
