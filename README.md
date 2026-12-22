# Open in VS Code - Local & Remote SSH

A **Code** button before **Files** in [Herdr Desktop](https://herdr.dev). Left click opens the active terminal's folder in a new VS Code window. In a space on a remote machine, the folder opens over [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh); right click there sets which SSH host VS Code uses for that machine. The same action is in the command palette as **Open in VS Code**.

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

Herdr's own layouts and mods are read-only, so the button lives in a managed copy: the layout **Herdr + extensions** (`layouts/herdr-extensions.json`) with its tab row `mods/herdr-extensions-tabs/`, composed from the main layout and tab row your Herdr installed. When the window shows Herdr's main layout, the installer switches it to the copy, carrying over your Look choices for main. The same managed layout also carries the buttons of [Operator + Tasks](https://github.com/ainova-systems/operator-autopilot) when that extension is installed; either can be installed or removed first.

When placement is not safe, for example when you use a layout of your own or the managed files were edited by hand, the installer changes no layout and prints the manual step; the palette entry works anyway. `status` reports whether the button is shown. To go back to Herdr's layout at any time, choose it in Settings > Look.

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

## Update, repair, remove

```sh
npx --yes @ainova-systems/herdr-code@latest update
npx --yes @ainova-systems/herdr-code@latest repair
npx --yes @ainova-systems/herdr-code@latest remove
```

| Command | What it does |
| --- | --- |
| `install` | Installs the mod, or upgrades an older install (including the palette-only 0.1.0). Running it again changes nothing. It never downgrades. |
| `status` | Reports `absent`, `adoptable`, `installed` or `different` without changing anything. A conflict exits nonzero and says what to do. |
| `update` | Switches an intact install to the version you run, newer or older. For a rollback, run `npx @ainova-systems/herdr-code@<version> update`. |
| `repair` | Restores managed files that are missing or still hold bytes of a published release, and adopts an unowned 0.1.0 copy. It refuses when a file holds your own edits. |
| `remove` | Removes the button, then only verified managed files and the receipt. Keeps `code-hosts.json` and Herdr's `jsconfig.json` and `gpui-kit.d.ts`. If the button cannot be taken away safely, the mod stays and the manual step is printed. |

The receipt `.herdr-code.json` in the mod folder records the version and a SHA-256 digest of the managed files. Edited files, foreign JavaScript, linked files or a damaged receipt stop every change: back up your edits, restore the original files or move the folder aside, then run the command again. A failed step rolls back what it wrote. Changes are serialized with a temporary `.herdr-code.lock` folder in the profile; if a run was interrupted, look there for the saved originals before you remove it.

## Ask your agent

> Install the Herdr Desktop extension "Open in VS Code - Local & Remote SSH" from the npm package @ainova-systems/herdr-code. Read https://github.com/ainova-systems/herdr-code first. On the computer that runs Herdr Desktop, run `npx --yes @ainova-systems/herdr-code@latest install` and then `npx --yes @ainova-systems/herdr-code@latest status`; both must succeed. Restart Herdr Desktop if needed and check that a Code button is visible directly before Files at the top right of the window and that the command palette has "Open in VS Code". Do not edit Herdr's own layouts or mods. If the installer prints a manual step instead of placing the button, show it to me and stop.

## What it touches

- The mod reads the active space, its panes, the machines and the platform, and runs the local VS Code CLI with the folder as one separate argument. For remote spaces, the remote terminal supplies only the folder; the SSH host comes only from your local `code-hosts.json`.
- It makes no network requests itself. VS Code makes the SSH connection. The help link opens Microsoft's documentation only when you click it.
- The installer writes its mod folder and, for the button, the managed layout files listed above with their receipt `.herdr-extensions-layout.json`. It may switch the shown layout (`shared.json`) and copy your main layout choices to the managed layout once (`settings.json`). It never edits Herdr's own layouts and mods, a layout of your own, your SSH config or key bindings.

## Development

`npm test` runs the unit tests. With `herdr-app` on PATH, `npm run smoke` installs into a temporary profile and runs the real checker, and `npm run smoke:pack` does the same with the packed package through `npm exec`. See [RELEASING.md](RELEASING.md) for releases and [RECIPE.md](RECIPE.md) for the build brief.

## License

[MIT](LICENSE)
