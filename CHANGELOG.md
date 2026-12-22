# Changelog

## [Unreleased]

## [0.2.0] - 2026-12-22

- Published on npm as `@ainova-systems/herdr-code`: install with `npx --yes @ainova-systems/herdr-code@latest install`, no Git access needed.
- A Code button before Files: left click opens the active terminal's folder in VS Code, right click in a remote space opens the SSH host settings. It lives in the managed layout "Herdr + extensions", composed by the shared helper `lib/herdr-layout.js` (version 2, also used by Operator + Tasks) from the locally installed main layout; a person's own layout is never replaced, and an unsafe placement prints the manual step instead.
- A failed button placement rolls the mod change back; removal takes the button away before the mod.
- `install` upgrades an older install, including the palette-only 0.1.0, and never downgrades; `repair` restores missing or unchanged shipped files and adopts an unowned 0.1.0 copy; `status` shows the installed and available versions.
- A settings request in a local space explains that no SSH host is needed and starts nothing.
- Tests on Linux (Node 20, 22, 24) and Windows with the real `herdr-app check`, a release workflow with npm trusted publishing; MIT license.

## [0.1.0]

- Open in VS Code from the command palette, locally or over Remote - SSH, with the SSH host chosen per machine.
