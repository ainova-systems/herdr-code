# Releasing

A release is a GitHub Release on `main`; `.github/workflows/release.yml` does the rest.

1. In a pull request, set `version` in `package.json` (`npm version --no-git-tag-version X.Y.Z`), turn `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z]`, and add the digests of the previous release's runtime files to `shipped` in `bin/herdr-code.js` if they changed, so `repair` recognises them.
2. After it merges, publish a GitHub Release tagged `vX.Y.Z` on `main`, or `vX.Y.Z-rc.N` marked as a prerelease.
3. The workflow does the rest in two jobs:
   - `package` checks that the tag matches `package.json` and sits on `main`, runs the tests and both smoke runs with the real `herdr-app check` of Herdr Desktop 0.1.21, and keeps the archive the packed smoke run tested as the workflow artifact `npm-package`.
   - `publish` waits for it and publishes that archive to npm (`latest`, or `next` for a release candidate) with provenance. A version that is already on the registry is not published again.

A pull request that changes the workflow, `package.json` or `test/smoke.mjs` runs `package` only. `publish` runs on the release event only, and it alone has `id-token: write`, the permission npm trusts. It checks out nothing and runs no project code; keep it that way, and give that permission to no job that runs tests or scripts.

Publishing authenticates through npm trusted publishing (GitHub Actions OIDC) only; no npm token is stored in the repository, its secrets or the workflow. It needs this trusted publisher on npmjs.com for `@ainova-systems/herdr-code`: organisation `ainova-systems`, repository `herdr-code`, workflow file `release.yml`, no environment, npm publish, npm stage publish and npm dist-tag allowed. Renaming the workflow file breaks publishing until the configuration names the new file. When npm refuses a publication, the job fails with a message about the trusted publisher.

## Before the first release

npm accepts a trusted publisher only for a package that already exists. The owner therefore publishes, once and from their own npm login, an empty placeholder version `0.0.0-placeholder` with the dist-tag `placeholder`, and adds the trusted publisher. Every real version comes from the workflow; 0.2.0 and 0.2.1 were tagged but never published, and 0.2.2 is the first real version.

1. In an empty directory, create a `package.json` with nothing to install:

   ```json
   {
     "name": "@ainova-systems/herdr-code",
     "version": "0.0.0-placeholder",
     "description": "Placeholder that enables trusted publishing. Not usable; install the latest version.",
     "license": "MIT",
     "repository": { "type": "git", "url": "git+https://github.com/ainova-systems/herdr-code.git" }
   }
   ```

2. Publish it once from your own login: `npm login`, then `npm publish --access public --tag placeholder`. npm reserves `0.0.0-stage` for staged publishing and refuses it as a version. npm accepts the placeholder with 202 and processes it asynchronously; meanwhile the registry shows its own stub `0.0.0-stage` as the only version and as `latest`. Allow a few minutes and read again before calling a version missing. The first real release moves `latest`.
3. Add the trusted publisher on the npmjs.com settings page of the package (Settings, Trusted publishing, GitHub Actions): organisation `ainova-systems`, repository `herdr-code`, workflow file `release.yml`, no environment, with npm publish, npm stage publish and npm dist-tag allowed.
4. Publish the GitHub Release `v0.2.2` within two days: a new trusted publisher configuration expires unless it completes a publish within two days. If it expired, add it again before the release.
5. After the release: check that `npm view @ainova-systems/herdr-code dist-tags` shows `latest: 0.2.2`, mark the placeholder with `npm deprecate @ainova-systems/herdr-code@0.0.0-placeholder "Placeholder, not usable. Install the latest version."`, and set Settings, Publishing access, "Require two-factor authentication and disallow tokens".

The placeholder (and the stub) has no CLI and no mod, so `npx @ainova-systems/herdr-code@latest` fails with "could not determine executable" until the first real release moves `latest`; the docs install `@latest` only.
