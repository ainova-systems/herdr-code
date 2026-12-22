# Releasing

A release is a GitHub Release on `main`; `.github/workflows/release.yml` does the rest.

1. In a pull request, set `version` in `package.json` (`npm version --no-git-tag-version X.Y.Z`), turn `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z]`, and add the digests of the previous release's runtime files to `shipped` in `bin/herdr-code.js` if they changed, so `repair` recognises them.
2. After it merges, publish a GitHub Release tagged `vX.Y.Z` on `main`, or `vX.Y.Z-rc.N` marked as a prerelease.
3. The workflow checks that the tag matches `package.json` and sits on `main`, runs the tests and both smoke runs with the real `herdr-app check` of Herdr Desktop 0.1.21, and publishes to npm (`latest`, or `next` for a release candidate) with provenance. A version that is already on the registry is not published again.

After the first publication, publishing authenticates through npm trusted publishing (GitHub Actions OIDC) and no npm token is stored anywhere. It needs this trusted publisher on npmjs.com for `@ainova-systems/herdr-code`: organisation `ainova-systems`, repository `herdr-code`, workflow file `release.yml`, no environment, `npm publish` allowed. Renaming the workflow file breaks publishing until the configuration names the new file.

## The first publication

npm configures a trusted publisher only for a package that already exists on the registry. The first version (0.2.1) is therefore published by the release workflow with a token, never from a workstation; 0.2.0 was tagged but never published to npm.

1. The owner creates a granular access token on npmjs.com with read and write access to `@ainova-systems/herdr-code` (or the `@ainova-systems` scope), allowed to publish without an interactive 2FA prompt and with a short expiry, and stores it as the repository secret `NPM_TOKEN`. Nobody else handles its value.
2. Publish the GitHub Release `v0.2.1`. Only the Publish step receives the secret; pull request dry runs never need or see it. A missing secret, or a token npm rejects, fails the job with a message saying so.
3. Once `@ainova-systems/herdr-code` is on npm, add the trusted publisher (package, Settings, Trusted publishing, GitHub Actions: organisation `ainova-systems`, repository `herdr-code`, workflow file `release.yml`, no environment, `npm publish` allowed), or with npm 11.15 or later:

   ```sh
   npm trust github @ainova-systems/herdr-code --repo ainova-systems/herdr-code --file release.yml --allow-publish
   ```

   A new trusted publisher configuration expires unless it completes a publish within two days, so add it close to the next release, or add it again then.
4. In a pull request, remove the `NODE_AUTH_TOKEN` line and the token block from the Publish step in `release.yml`. Then delete the `NPM_TOKEN` secret and revoke the token on npmjs.com. Afterwards npm recommends Settings, Publishing access, "Require two-factor authentication and disallow tokens".

Do not keep publishing with the token: npm is ending direct publishing with granular tokens that bypass 2FA and will expire such tokens when the change takes effect, announced for February 28, 2027 ([GitHub changelog, 2026-12-14](https://blog.github.com/changelog/2026-12-14-npm-ending-bypass-2fa-direct-publishing-feb-28-2027-whats-next-ga/)).
