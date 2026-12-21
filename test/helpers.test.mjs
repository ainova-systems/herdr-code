import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { codeCommand, codeTarget, selection, editProfile, profiles } from "../mods/herdr-code/code.js";


const target = { machine: "vm", cwd: "/work/project folder" };
const aliases = { vm: "dev-account" };

test("the setup link opens the official SSH host instructions only on click", () => {
  const source = readFileSync(new URL("../mods/herdr-code/main.js", import.meta.url), "utf8")
    .replace(/^import [^;]+;/gm, "").replace(/^export /gm, "");
  const handlers = new Map(), opened = [];
  function element() {
    let id;
    const node = new Proxy({}, { get: (_, method) => value => {
      if (method === "id") id = value;
      if (method === "on_click") handlers.set(id, value);
      return node;
    } });
    return node;
  }
  const Settings = runInNewContext(source.split("default class")[0] + "\nCodeSettings", { div: element, v_flex: element, h_flex: element });
  Settings.prototype.render.call({ machine: "example" }, {});
  assert.deepEqual(opened, []);
  handlers.get("code-ssh-guide")(null, { open_url: url => opened.push(url) });
  assert.deepEqual(opened, ["https://code.visualstudio.com/docs/remote/ssh#_remember-hosts-and-advanced-settings"]);
});

test("Code opens exactly one folder in a new local editor window", () => {
  assert.deepEqual(codeCommand(target, aliases, true), {
    program: "code.cmd", args: ["--new-window", "--remote", "ssh-remote+dev-account", target.cwd],
  });
  const cwd = "C:\\work\\two words";
  assert.deepEqual(codeCommand({ machine: null, cwd }, aliases, true),
    { program: "code.cmd", args: ["--new-window", cwd] });
  assert.deepEqual(codeCommand({ machine: null, cwd: "/work" }, {}, false),
    { program: "code", args: ["--new-window", "/work"] });
});

test("unknown machines, stale profiles and command syntax never become local launches", () => {
  for (const bad of [null, 1, "--foo", "a & b", "foo@vm", "ssh vm", "a/b", "foo\nbar"]) {
    assert.equal(codeCommand(target, { vm: bad }, true), undefined);
    assert.throws(() => profiles(JSON.stringify({ vm: bad })));
  }
  for (const cwd of ["--help", "/a&b", "/a|b", "/a(b)", "/%VAR%", "/a\nb", "/a\\b", "//server", "/a\"b", "C:\\other"]) {
    assert.equal(codeCommand({ ...target, cwd }, aliases, true), undefined);
  }
  assert.equal(codeCommand(target, {}, true), undefined);
  assert.equal(codeCommand(target, Object.create(aliases), true), undefined);
  assert.equal(codeCommand({ machine: undefined, cwd: "/tmp" }, {}, false), undefined);
  assert.equal(codeCommand({ machine: null, cwd: "\\\\host\\path" }, {}, true), undefined);
});

test("an alias edit leaves other machines alone and can be reversed", () => {
  assert.deepEqual(profiles(null), {});
  assert.throws(() => profiles("[]"));
  assert.throws(() => editProfile(aliases, "other", "code --remote"));
  const both = profiles(editProfile(aliases, "other", "dev-two"));
  assert.deepEqual(both, { ...aliases, other: "dev-two" });
  assert.deepEqual(profiles(editProfile(both, "other", "")), aliases);
});

test("only the selected terminal's current folder on the same machine can open", () => {
  const tabs = [{ id: "x", active: true }];
  const space = { tabs, machine: "vm", folder: "/wrong" };
  const panes = ["a","b"].map(id => ({ tab: "x", pane: id, terminal: "vm/" + id, cwd: "/work/" + id }));
  assert.equal(selection(space, panes), undefined);
  assert.equal(selection(space, panes, "vm/missing"), undefined);
  assert.equal(selection(space, panes, "vm/b").cwd, "/work/b");
  panes[1].focused = true;
  assert.equal(selection(space, panes, "vm/a"), undefined);
  const row = selection(space, panes);
  assert.equal(codeTarget(space, row, panes).cwd, "/work/b");
  assert.equal(codeTarget({ ...space, machine: "other" }, row, panes), undefined);
  assert.equal(codeTarget(space, row, [{ ...panes[1], cwd: "/changed" }]), undefined);
  assert.equal(codeTarget(space, row, [{ ...panes[1], terminal: "vm/new" }]), undefined);
  assert.equal(codeTarget(space, row, [...panes, { tab: "x", pane: "mod", focused: true }]), undefined);
  tabs[0].active = false;
  assert.equal(codeTarget(space, row, panes), undefined);
});
