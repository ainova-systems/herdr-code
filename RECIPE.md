# Open in VS Code - Local & Remote SSH

A **Code** button sits at the left end of Herdr Desktop's tab row, right after the sidebar. Left click opens the active terminal's folder in a new VS Code window, on this computer or, in a space on another machine, over [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh). Right click in a remote space asks which SSH host VS Code should use for that machine. The command palette has the same action as **Open in VS Code**.

![Open in VS Code - Local & Remote SSH](preview.png)

## Use

Install on the computer that runs Herdr Desktop, then check that the button is there:

```sh
npx --yes @ainova-systems/herdr-code@latest install
npx --yes @ainova-systems/herdr-code@latest status
```

Left click **Code** to open the focused terminal's folder. In a remote space, right click **Code**, enter the Host alias from your SSH config and save; left click then opens the folder on that host. A short prompt for an agent:

> Install the Herdr mod "Open in VS Code - Local & Remote SSH" with `npx --yes @ainova-systems/herdr-code@latest install`, then run `npx --yes @ainova-systems/herdr-code@latest status`. Restart Herdr Desktop if needed and confirm that a Code button is visible at the left end of the tab row and that the palette lists "Open in VS Code". Never edit Herdr's shipped layouts or mods; if the installer prints a manual step, show it to me and stop.

To uninstall, run `npx --yes @ainova-systems/herdr-code@latest uninstall`. It removes the button, the mod, its receipts and the copy **Herdr + Code** when that holds nothing else, and shows Herdr's main layout again; your SSH host aliases (`code-hosts.json`) and Look choices (`settings.json`) stay.

## SSH setup

Install the Remote - SSH extension in VS Code, add the machine as a `Host` in your SSH config and connect once from VS Code, as described in [Remote development using SSH](https://code.visualstudio.com/docs/remote/ssh). The alias you give Herdr Code is that `Host` name, for example `build-box`.

![SSH host settings after a right click on Code](docs/ssh-host-settings.png)

## What you see

- **Code button**, at the left end of the tab row in a 96 px block of its own, styled like Files: 28 px high, 7 px corners, 9 px horizontal padding, a 14 px pen icon and the label "Code" in 12.5 px muted text, with the theme's hover color, followed by a 1 px by 16 px divider in the theme's border color before the first tab.
- **Opening**: a 390 px overlay reads "Opening VS Code…" with 16 px padding and closes once VS Code starts.
- **SSH host settings** (390 px overlay): the theme's popover colors, 13 px type, 18 px padding and 12 px gaps. A semibold, truncated title "VS Code · <machine>", two muted lines ("Enter the alias after Host in your SSH config." and "Clear it to disconnect this shortcut."), a 32 px input with an 8 px inset, thin input border and 6 px corners, an accent link "How to add an SSH host in VS Code ↗", and Cancel and Save on the right, 10 px apart, Save with inverted colors. Errors show in the theme's first red.

## How it behaves

- Independent of agent status. The folder comes from the focused terminal, else the zoomed pane, else the terminal the button passes, else the only pane of the active tab.
- Left click in a local space runs `code --new-window <folder>`. In a remote space with a saved alias it runs `code --new-window --remote ssh-remote+<alias> <folder>`. Without an alias it shows the settings instead.
- Right click in a remote space shows the settings for that machine. In a local space it shows a short notice that no SSH host is needed and starts nothing.
- Save trims the alias and changes only the active machine's entry; an empty value removes it. Invalid input or a file changed meanwhile keeps the dialog open with an error. Cancel closes it. The help link opens Microsoft's guide in the browser, only on click.
- Before starting VS Code it checks again that the machine, tab, pane, terminal and folder are unchanged and the machine is ready; otherwise it warns and does nothing. A broken mapping never falls back to opening a remote path locally.

## Built from

- `mods/herdr-code/mod.json`: `place: "none"`, `overlay.width: 390`, a palette entry "Open in VS Code" running `mod.open` with `args.name: "herdr-code"`.
- `mods/herdr-code/main.js`: a GPUI Kit `View` with a loading div or the settings form (GPUI Base `v_flex`, `h_flex`, `InputState`, `Input`). It uses `props()` (`overlay`, optional `settings: true` and `terminal`), `spaces()`, `panes()`, `machines()`, `window().platform`, `appHome()`, `home()`, `readTextFile` and `writeTextFile` (with the original text as the expected value), `exec`, `notify`, `closeOverlay`, `theme()` and the click context's `open_url`.
- `mods/herdr-code/code.js`: pure helpers for parsing `code-hosts.json`, editing it, choosing the pane, revalidating it and building the command.
- The button: the same mod as a layout block, `{ "id": "herdr-code-button", "type": "block", "size": { "px": 96 }, "window_drag": true, "content": { "mod": "herdr-code", "props": { "part": "button" } } }`. Left click runs `mod.open` with `name: "herdr-code"` and no props; right click opens it with `openOverlay` as a 390 px dialog with `props: { settings: true }`. On Herdr's read-only main layout the installer (`lib/herdr-code-button.js`) works in a personal copy `layouts/herdr-code.json` titled "Herdr + Code". Where Herdr's tab row (a `sheet-tabs` block) sits in a column, the button and the tab row go into a row `herdr-code-top` = [button, column `herdr-code-rest` = [tab row]]; where it sits in a row, the button joins that row as a sibling. Herdr's tab row node is never changed.
- Programs: the local VS Code CLI `code` (`code.cmd` on Windows), through `exec` with `on: null`, `cwd: home()` and a 15 second timeout, the folder as its own last argument.

## Watch out

- Return at once during `checking()` and when `props().overlay` is missing, so a check or a stray load starts nothing.
- Never take a folder or SSH destination from props or from the remote machine: the remote terminal supplies only the folder, and only the local `code-hosts.json` names the host. Allow aliases matching `^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$` and read own properties only.
- Reject relative folders, `//` roots, control characters and backslashes in remote folders; on Windows reject `& | ^ % ! " < > ( )`, because `code.cmd` goes through the batch shell.
- Never edit Herdr's shipped layout or `sheet-tabs`: Herdr restores them on the next start and moves the edit aside. Do not patch a copy of the tab row either. Add and remove only the button's own nodes, and leave every other node, including another mod's block, as it is; when the button cannot be placed safely, change nothing and say what to do by hand.
- The tab row draws Files, Changes and, on Windows and Linux, the window buttons at its right end, so the button goes at its left end.
- On macOS with the sidebar hidden completely, the window's traffic lights can cover the button; fold the sidebar to a rail instead, or use the palette entry. Not tested on macOS.
- Tested on Herdr Desktop 0.1.21.

## Done when

- The Code button shows at the left end of the tab row, Files, Changes, the tabs and the window buttons work as before, and the palette lists "Open in VS Code".
- Uninstall takes the button out, returns to Herdr's main layout and leaves another mod's block in the layout exactly as it was.
- A local folder with spaces in its name reaches `code` as one argument.
- In a remote space, right click shows the settings for that machine, and after saving an alias, left click runs `code --new-window --remote ssh-remote+<alias> <folder>`.
- Changing focus or the folder while the settings file is read cancels the launch.
- `herdr-app check mods/herdr-code` passes, and a check starts no program and writes no file.
