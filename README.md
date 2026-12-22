# Open in VS Code - Local & Remote SSH

A **Code** button at the right end of the tab row in [Herdr Desktop](https://herdr.dev), next to Files and Changes. Left click opens the active terminal's folder in a new VS Code window. In a space on a remote machine, the folder opens over [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh); right click there sets which SSH host VS Code uses for that machine. The same action is in the command palette as **Open in VS Code**.

![Open in VS Code](preview.png)

## Requirements

- Herdr Desktop 0.1.21 with `herdr-app` on your PATH. Tested on Linux x86-64.
- Node.js 20 or newer with npm and npx, on the computer that runs Herdr Desktop.
- The [VS Code command line](https://code.visualstudio.com/docs/configure/command-line) as `code` (`code.cmd` on Windows), visible to Herdr Desktop. Check with `code --version`.
- For remote machines: the [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh) extension, with the machine in your SSH config and a connection that already works from VS Code.

## Install

Run as the person who uses Herdr Desktop, from any folder:

```sh
npx --yes @ainova-systems/herdr-code@latest install
npx --yes @ainova-systems/herdr-code@latest status
```

The package comes from the public npm registry; no Git access is needed. Herdr runs mods with your permissions, so read the files first if you like: [mods/herdr-code](mods/herdr-code) and [bin/herdr-code.js](bin/herdr-code.js).

The installer uses `HERDR_APP_HOME` when it is set, otherwise `~/.config/herdr-app`. Use the same profile as your Herdr Desktop. Each change is checked with `herdr-app check` in a temporary profile first. If the Code button or the palette entry has not appeared, restart Herdr Desktop.

### The button

Herdr draws the right end of its tab row (Files, Changes and, on Windows and Linux, the window buttons) inside its own tab row mod, so the button is one line of Herdr Code's own in a copy of that mod. At install time the installer copies the tab row installed in your profile (`mods/sheet-tabs`) to `mods/herdr-code-tabs`, gives the copy's popup the copy's name, and inserts one line marked `// herdr-code: Code button` directly before the line that draws Files. This package ships none of Herdr's files.

- Herdr's own layouts are read-only. When the window shows Herdr's main layout, the installer makes a personal copy of it, **Herdr + Code** (`layouts/herdr-code.json`), whose tab row uses that copy, and shows it, carrying over your Look choices for main.
- When the window shows a layout of your own on Herdr's tab row, only that tab row node points to the copy. Uninstall points it back, byte for byte when nobody changed the file since.
- When the shown layout already uses some other copy of the tab row, with the Files line exactly once, the installer inserts only its marked line there and records it. Uninstall removes exactly that line; every other line stays byte for byte.

The button follows Herdr's Files and Changes setting without changing it: right before Files and Changes when they are shown, right before the window buttons when both are hidden. Like them it shows its label when the row has room and only its icon with a tooltip when it is tighter; in a narrow row it steps aside before the active tab does.

After a Herdr update, `status` says when the copy is older than the installed tab row, and `update` refreshes it, keeping lines of others right before the Files line. When the copy holds other changes, `update` leaves it as it is and says so.

When placement is not safe, for example in Herdr's Terminals layout, in a layout without exactly one tab row, or when the tab row has no single Files line this installer knows, the tab row is not changed and the installer prints the manual step; the palette entry works anyway. `status` reports whether the button is shown. To go back to Herdr's layout at any time, choose it in Settings > Look.

## Use

- **Left click Code**, or choose **Open in VS Code** in the palette (Ctrl+Shift+P, Cmd+Shift+P on macOS): the active terminal's folder opens in a new VS Code window.
- **Right click Code** in a space on a remote machine: enter the Host alias from your SSH config for that machine and save. Left click then opens the remote folder over Remote - SSH. Clear the alias and save to disconnect.
- The first left click in a remote space without an alias opens the same settings.

The terminal must have a known absolute folder. If the selection changes while VS Code starts, nothing opens; focus the terminal and try again.

## SSH setup

1. In VS Code, install **Remote - SSH** and follow [Connect to a remote host](https://code.visualstudio.com/docs/remote/ssh#_connect-to-a-remote-host).
2. Add the machine to your SSH config, for example:

   ```
   Host build-box
       HostName build-box.example.com
       User dev
   ```

   See [Remember hosts and advanced settings](https://code.visualstudio.com/docs/remote/ssh#_remember-hosts-and-advanced-settings).
3. Connect once from VS Code so the host key is accepted and the VS Code server is installed.
4. In Herdr, right click **Code** in a space on that machine and enter `build-box`.

   ![SSH host settings for the machine build-box](docs/ssh-host-settings.png)

The alias must start with a letter or digit and use at most 128 letters, digits, dots, underscores or hyphens. Herdr Code stores only the alias, in `code-hosts.json` in your Herdr profile, keyed by Herdr's machine name. Never put passwords, keys or commands there.

## Update, repair

```sh
npx --yes @ainova-systems/herdr-code@latest update
npx --yes @ainova-systems/herdr-code@latest repair
```

| Command | What it does |
| --- | --- |
| `install` | Installs the mod, or upgrades an older install (including the palette-only 0.1.0). Running it again changes nothing. It never downgrades. |
| `status` | Reports `absent`, `adoptable`, `installed` or `different` without changing anything. A conflict exits nonzero and says what to do. |
| `update` | Switches an intact install to the version you run, newer or older. For a rollback, run `npx @ainova-systems/herdr-code@<version> update`. |
| `repair` | Restores managed files that are missing or still hold bytes of a published release, and adopts an unowned 0.1.0 copy. It refuses when a file holds your own edits. |
| `uninstall` | Removes the button, then the mod and its receipts; see [Uninstall](#uninstall). `remove` is the earlier name and does the same. |

The receipt `.herdr-code.json` in the mod folder records the version and a SHA-256 digest of the managed files. Edited files, foreign JavaScript, linked files or a damaged receipt stop every change: back up your edits, restore the original files or move the folder aside, then run the command again. A failed step rolls back what it wrote. Changes are serialized with a temporary `.herdr-code.lock` folder in the profile; if a run was interrupted, look there for the saved originals before you remove it.

## Uninstall

```sh
npx --yes @ainova-systems/herdr-code@latest uninstall
```

It works with Herdr Desktop open or closed, and after an install by any earlier version.

1. It takes the Code button out before the mod goes, so the window never names a missing mod: its line in the copy of the tab row, or exactly the recorded line in another copy. Every other line stays byte for byte. A layout of your own that pointed to the copy gets Herdr's tab row back, byte for byte when nobody changed the file since.
2. When the copy **Herdr + Code** and the tab row copy `mods/herdr-code-tabs` hold nothing else, both are deleted, with the editor files Herdr writes there, and the window shows Herdr's main layout again. When something else was added, for example another mod's line in the tab row copy or another mod's block in the layout, they stay without the button and keep working, and the uninstall says so. A later uninstall deletes them once that content is gone, even after the mod itself is gone.
3. It removes the mod folder `mods/herdr-code`, including the editor files `jsconfig.json` and `gpui-kit.d.ts` Herdr writes there (also when an earlier uninstall left them behind, and again if the open window writes them right after), and the receipts `.herdr-code.json` and `.herdr-code-layout.json`. If the folder holds any other file, it stays and the uninstall names those files. The button of version 0.2.3, left of the tabs, goes too. An unchanged layout written by an earlier version of this package is removed; an edited one is kept and reported.

Kept on purpose: your SSH host aliases in `code-hosts.json` and your Look choices for the layout `herdr-code` under `layouts` in `settings.json`, both in your Herdr profile, so a later install picks them up again. Delete them by hand if you no longer want them.

If the button cannot be taken away safely, nothing is removed, the mod stays and the manual step is printed. Running `uninstall` again when nothing is installed says "not installed, nothing to uninstall" and changes nothing.

## Ask your agent

> Install the Herdr Desktop extension "Open in VS Code - Local & Remote SSH" from the npm package @ainova-systems/herdr-code. Read https://github.com/ainova-systems/herdr-code first. On the computer that runs Herdr Desktop, run `npx --yes @ainova-systems/herdr-code@latest install` and then `npx --yes @ainova-systems/herdr-code@latest status`; both must succeed. Restart Herdr Desktop if needed and check that a Code button is visible at the right end of the tab row, next to Files and Changes when they are shown, and that the command palette has "Open in VS Code". Do not edit Herdr's own layouts or mods. If the installer prints a manual step instead of placing the button, show it to me and stop.

## What it touches

- The mod reads the active space, its panes, the machines and the platform, and runs the local VS Code CLI with the folder as one separate argument. For remote spaces, the remote terminal supplies only the folder; the SSH host comes only from your local `code-hosts.json`.
- It makes no network requests itself. VS Code makes the SSH connection. The help link opens Microsoft's documentation only when you click it.
- The installer writes its mod folder, its copy of the tab row `mods/herdr-code-tabs` (or one marked line in the copy of the tab row the shown layout already uses), the copy `layouts/herdr-code.json` or the tab row node of the shown layout, and the receipt `.herdr-code-layout.json`. It may switch the shown layout (`shared.json`) and copy your main layout choices to the copy once (`settings.json`). It never edits Herdr's own layouts and mods, other nodes of a layout, other lines of a tab row, other mods' files, the Files and Changes setting, your SSH config or key bindings.

## Development

`npm test` runs the unit tests. With `herdr-app` on PATH, `npm run smoke` installs into a temporary profile and runs the real checker, and `npm run smoke:pack` does the same with the packed package through `npm exec`. See [RELEASING.md](RELEASING.md) for releases and [RECIPE.md](RECIPE.md) for the build brief.

## License

[MIT](LICENSE)
