# Changelog

## [Unreleased]

## [0.2.3] - 2026-12-22

- The installer places and removes only its own button and keeps everything else in the window untouched. On Herdr's main layout it works in a personal copy, "Herdr + Code" (`layouts/herdr-code.json`); in a layout of your own it adds a block of its own beside Herdr's tab row. The button now sits at the left end of the tab row.
- An update retires the unchanged layout written by an earlier version of this package and places only the Code button; an edited one is kept and reported.
- `uninstall` is the documented way to remove Herdr Code, with `remove` kept as its alias. It removes the button, the mod, its receipts and the editor files Herdr writes into the mod folder, deletes the copy when it holds nothing else and shows main again, and says what it keeps on purpose. Repeating it is harmless.

## [0.2.2] - 2026-12-22

- The first version on npm. 0.2.0 and 0.2.1 were tagged but never published to npm; the package contents are those of 0.2.0.
- The release workflow publishes through npm trusted publishing (OIDC) only, with provenance; no npm token is stored anywhere. A refused publication fails the job with a message about the trusted publisher. The registry starts with an empty placeholder `0.0.0-placeholder` that is not a usable version (RELEASING.md).

## [0.2.1] - 2026-12-22 - not published

- Tagged with a release workflow that took a token from a repository secret; withdrawn before any publication.

## [0.2.0] - 2026-12-22 - not published

- Publishable on npm as `@ainova-systems/herdr-code`: install with `npx --yes @ainova-systems/herdr-code@latest install`, no Git access needed.
- A Code button before Files: left click opens the active terminal's folder in VS Code, right click in a remote space opens the SSH host settings. A person's own layout is never replaced, and an unsafe placement prints the manual step instead.
- A failed button placement rolls the mod change back; removal takes the button away before the mod.
- `install` upgrades an older install, including the palette-only 0.1.0, and never downgrades; `repair` restores missing or unchanged shipped files and adopts an unowned 0.1.0 copy; `status` shows the installed and available versions.
- A settings request in a local space explains that no SSH host is needed and starts nothing.
- Tests on Linux (Node 20, 22, 24) and Windows with the real `herdr-app check`, a release workflow with npm trusted publishing; MIT license.

## [0.1.0]

- Open in VS Code from the command palette, locally or over Remote - SSH, with the SSH host chosen per machine.
