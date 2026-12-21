# Herdr Code

Choose **Open in VS Code** in Herdr Desktop to open the focused terminal's folder in a new editor window. On a remote machine, the first invocation asks which saved SSH host to use. Once configured, the same palette action opens the remote folder directly.

## What you see

The overlay is 390 pixels wide. During launch it shows “Opening VS Code…” with 16 pixels of padding. There is no permanent panel.

The settings dialog uses the theme's popover background and foreground, 13 pixel type, 18 pixels of padding and 12 pixel vertical gaps. A semibold, truncated title names the active machine. Two muted lines explain the Host alias and how to disconnect it. A 32 pixel input has an 8 pixel inset, a thin input border and 6 pixel corners. Errors appear in the theme's first red color. An accent link opens the SSH guide. Cancel and Save sit at the right, 10 pixels apart, with the Save colors inverted.

## How it behaves

- The palette action is independent of agent status. It uses the focused terminal, then the zoomed pane, then a matching terminal hint or an unambiguous single pane.
- A missing remote mapping opens settings. The help link has a pointer cursor and a tooltip explaining that documentation opens in the browser. Clicking it opens the official SSH setup guide.
- Cancel closes the dialog. Save trims the value and changes only the active machine's mapping. Clearing it disconnects the shortcut. Invalid input or a conflicting save leaves the dialog open. Run the palette action again after saving.
- A successful launch closes the overlay. Stale selections, unsafe paths and launch failures show a warning and close it. A broken mapping never falls back to opening a remote path locally.

## Built from

Use three files in `mods/herdr-code/`. In `mod.json`, set `place` to `none`, set the overlay width, and register `mod.open` with `args.name` equal to `herdr-code` in the palette. No layout or key file is required.

In `main.js`, build a GPUI Kit `View` with a loading div or a GPUI Base vertical stack, `InputState`, `Input` and a horizontal button row. Use `theme()`, `notify()`, `closeOverlay()` and the click context's `open_url`. Use `props().overlay` for the overlay ID. Optional `settings: true` requests the active remote machine's form and `terminal` supplies an ID to check against selection.

In `code.js`, keep parsing, edits, selection, revalidation and command construction pure. Read `spaces()`, `panes()`, `machines()` and `window().platform` from Herdr. Use `appHome()` for the local `code-hosts.json` path. Read with `readTextFile` on the desktop and save via `writeTextFile` with the original text or null as the expected value.

Launch `code` or Windows `code.cmd` using `exec` with `on: null`, `cwd: home()` and a 15 second timeout. Start the argument list with `--new-window`. For remote targets append `--remote` and `ssh-remote+` joined to the local alias. Pass one absolute folder as the last argument.

## Watch out

Return immediately during `checking()` and without an overlay ID. Never derive SSH destinations from props or remote folders. Restrict aliases to `^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$` and read only own properties. After the asynchronous profile read, recheck machine, active tab, pane, terminal, folder, conflicting focus or zoom, and ready layout.

Reject relative paths, double-slash roots, control characters and remote backslashes. Reject Windows shell syntax before invoking the batch shim. Keep local mappings, editor support files and machine-specific setup out of the shipped files.

## Done when

- The palette works without adding a panel or modifying any layout.
- A local path containing spaces stays one argument. A remote launch uses only the saved desktop mapping.
- Changing focus or the working directory during profile loading cancels the launch.
- A check or a non-overlay load starts no program and writes no mapping.
- An exact manual copy is adoptable. A modified copy is protected. Removal and reinstallation preserve the two files Herdr can generate in the mod folder.
