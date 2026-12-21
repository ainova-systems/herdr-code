# Herdr Code

Open the focused Herdr Desktop terminal's current folder in a new VS Code window. For remote spaces, VS Code uses Remote - SSH and a host you choose on your workstation. The standalone `herdr-code` mod adds **Open in VS Code** to the command palette. It needs no other mods, layout changes or key bindings.

## Requirements

- [Herdr Desktop](https://github.com/herdrdev/herdr-app/tree/v0.1.21) with `herdr-app` on your local PATH. The CLI and mod check have been tested with 0.1.21 on Linux x86-64.
- Node.js 20+ and npm with npx for the installer. Git is needed for GitHub package references. The mod itself runs inside Herdr.
- [VS Code CLI](https://code.visualstudio.com/docs/configure/command-line) visible to the desktop process as `code` or `code.cmd` on Windows. Check `code --version` locally.
- For a remote folder, configure and test [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh) in VS Code first. You need access to the remote folder and permission for VS Code to run its remote components.

## Install from GitHub

Run on the workstation where Herdr Desktop and VS Code run. Review the code first. Herdr runs mods with your user permissions. The package is named `@ainova-systems/herdr-code` and provides the `herdr-code` executable. It is currently distributed from GitHub only.

```sh
npx --yes --package=github:ainova-systems/herdr-code#main herdr-code install
npx --yes --package=github:ainova-systems/herdr-code#main herdr-code status
```

For reproducible installs, replace `main` after the hash with a reviewed full commit SHA. You can also run `node bin/herdr-code.js install` from a reviewed checkout. No dependency installation is needed.

The complete runtime lives in [mods/herdr-code](mods/herdr-code). The CLI targets `$HERDR_APP_HOME/mods/herdr-code`, defaulting to `~/.config/herdr-app/mods/herdr-code`. Set the same app home as your desktop. Install and update run `herdr-app check` in a temporary profile before changing the target. Restart Herdr if the new palette entry has not appeared.

## Open a folder

1. Focus a terminal with a known absolute working directory.
2. Open the palette with Ctrl+Shift+P or Cmd+Shift+P and choose **Open in VS Code**.
3. On the first use in a remote space, enter the matching SSH Host alias from your local configuration, save and run the command again. The alias must start with an ASCII letter or digit and use at most 128 letters, digits, dots, underscores or hyphens.

Herdr Code rechecks the terminal selection and machine readiness before launching. If the selection changed, focus the desired terminal and retry. Remote folders must use an absolute POSIX path. Windows local folders need a drive letter. UNC paths, control characters and Windows shell metacharacters are rejected.

## Update or remove

```sh
npx --yes --package=github:ainova-systems/herdr-code#main herdr-code update
npx --yes --package=github:ainova-systems/herdr-code#main herdr-code remove
```

| Command | Behavior |
| --- | --- |
| `install` | Installs three runtime files. A manual copy can be adopted if all three match byte for byte. Adoption adds only the ownership receipt. |
| `status` | Reads local state without running the checker. Reports `absent`, `adoptable`, `installed` or `different` relative to the invoked package. Conflicts return a nonzero exit code. |
| `update` | Applies the invoked package to an intact managed copy. Choose the revision you want to run. |
| `remove` | Removes only verified managed files and their receipt. Keeps your mapping and Herdr's editor support files. |

The local `.herdr-code.json` receipt records the package version and a SHA-256 digest. Missing or edited managed files, foreign JavaScript, conflicting paths and invalid receipts block replacement and removal. Back up your work before resolving conflicts. Restore the original copy or move the directory aside yourself. A directory containing only Herdr's `gpui-kit.d.ts` and/or `jsconfig.json` is reusable.

Avoid concurrent edits during installation. Changes are serialized with a temporary `.herdr-code.lock` directory in the app home. If interrupted, inspect that directory for saved originals before recovering. The receipt protects against accidental changes. Anyone able to rewrite both the mod and its receipt can replace them.

## Access and integration

- The CLI reads and writes the local mod and its receipt. It leaves Herdr settings, layouts, keys and SSH configuration alone.
- The mod reads the active space, panes, machine state and platform. It runs the local VS Code CLI with the selected path as a separate argument. The remote terminal supplies the folder. Only the local mapping chooses the SSH destination. Open folders you trust.
- The mapping is a JSON object in `code-hosts.json` under the app home, keyed by Herdr machine name. It stores plain SSH Host aliases. Keep it private. Never enter credentials, commands or connection strings. Saving checks for concurrent edits. To disconnect a shortcut, clear its value in the settings overlay and save. You can also remove the corresponding key locally with the overlay closed.
- The mod makes no direct network requests. VS Code handles SSH. The help link opens Microsoft's documentation in your browser only when clicked.

The palette works on its own. Another mod can optionally call the following from a user action with `openOverlay` imported from `herdr`.

```js
openOverlay({ mod: "herdr-code", props: { settings: true } }) // Configure the active remote machine.
openOverlay({ mod: "herdr-code", props: { terminal } }) // Pass a Herdr terminal ID.
```

A terminal ID is a selection hint. It cannot supply a path or override a conflicting focused pane. Use the settings form only in a remote space.

## Verification

`npm test` exercises the helpers, simulated desktop interactions and installer safeguards. With `herdr-app` on PATH, `npm run smoke` uses a temporary default profile and `npm run smoke:pack` exercises the packed CLI via offline npm exec in a separate custom profile. Both run the real checker on an installed copy, remove it and reinstall with generated files present. Neither opens VS Code or makes an SSH connection.

See [RECIPE.md](RECIPE.md) for the UI, behavior and rebuild checklist.
