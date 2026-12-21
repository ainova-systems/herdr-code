// A remote terminal supplies a folder only. The desktop owns every SSH destination.
const alias = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
export function profiles(raw) {
  const values = JSON.parse(raw ?? "{}");
  if (!values || typeof values !== "object" || Array.isArray(values) ||
      !Object.values(values).every(alias)) throw new Error("Invalid code-hosts.json");
  return values;
}

export function editProfile(values, machine, value) {
  const next = { ...values, [machine]: value };
  if (!value) delete next[machine];
  else if (!alias(value)) throw new Error("Enter an SSH host alias, without a command or credentials.");
  return JSON.stringify(next, null, 2) + "\n";
}

// The toolbar may remember the last focused terminal. Never accept a folder or SSH alias from it.
export function selection(space, panes, terminal) {
  const tab = space?.tabs.find(item => item.active)?.id;
  if (!tab) return;
  const list = panes.filter(p => p.tab === tab);
  const lead = list.find(p => p.focused) ?? list.find(p => p.zoomed) ??
    (terminal ? list.find(p => p.terminal === terminal) : list.length === 1 ? list[0] : null);
  if (!lead?.terminal || !lead.cwd || (terminal && terminal !== lead.terminal)) return;
  return { lead, cwd: lead.cwd, place: { on: space.machine } };
}

export function codeTarget(space, row, panes) {
  const machine = space?.machine, tab = space?.tabs.find(item => item.active)?.id;
  const pane = row?.lead;
  if (!tab || !row?.cwd || !pane?.terminal || pane.tab !== tab || !row.place ||
      machine !== row.place.on || !panes.some(p => p.tab === tab && p.pane === pane.pane &&
        p.terminal === pane.terminal && p.cwd === row.cwd) ||
      panes.some(p => p.tab === tab && p.pane !== pane.pane && (p.focused || p.zoomed))) return;
  return { machine, tab, terminal: pane.terminal, cwd: row.cwd };
}

export function codeCommand({ machine, cwd }, hosts, windows) {
  const remote = typeof machine === "string" && machine.length > 0;
  if (!remote && machine !== null) return;
  const absolute = remote || !windows ? /^\/(?!\/)/ : /^[a-z]:[\\/]/i;
  // Windows resolves Code through a batch shim. Keep shell syntax out of its arguments.
  if (typeof cwd !== "string" || !absolute.test(cwd) || /[\u0000-\u001f\u007f]/.test(cwd) ||
      (windows && /[&|^%!"<>()]/.test(cwd)) || (remote && cwd.includes("\\"))) return;
  const args = ["--new-window"];
  if (remote) {
    if (!Object.hasOwn(hosts, machine) || !alias(hosts[machine])) return;
    args.push("--remote", "ssh-remote+" + hosts[machine]);
  }
  return { program: windows ? "code.cmd" : "code", args: [...args, cwd] };
}
