# Releasing

A release is a GitHub Release on `main`; `.github/workflows/release.yml` does the rest.

1. In a pull request, set `version` in `package.json` (`npm version --no-git-tag-version X.Y.Z`), turn `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z]`, and add the digests of the previous release's runtime files to `shipped` in `bin/herdr-code.js` if they changed, so `repair` recognises them.
2. After it merges, publish a GitHub Release tagged `vX.Y.Z` on `main`, or `vX.Y.Z-rc.N` marked as a prerelease.
3. The workflow checks that the tag matches `package.json` and sits on `main`, runs the tests and both smoke runs with the real `herdr-app check` of Herdr Desktop 0.1.21, and publishes to npm (`latest`, or `next` for a release candidate) with provenance. A version that is already on the registry is not published again.

Publishing authenticates through npm trusted publishing (GitHub Actions OIDC); no npm token is stored anywhere. It needs this trusted publisher on npmjs.com for `@ainova-systems/herdr-code`: organisation `ainova-systems`, repository `herdr-code`, workflow file `release.yml`, no environment, `npm publish` allowed. Renaming the workflow file breaks publishing until the configuration names the new file.

## The first publication

npm configures a trusted publisher only for a package that already exists on the registry, so the first version is published once by hand by an npm account that may publish in the `@ainova-systems` scope (npm 11.15 or later for `npm trust`). Publish the tarball packed from the `v0.2.0` tag (`npm pack` in a checkout of the tag), after checking its sha256:

```sh
npm login
npm publish ./ainova-systems-herdr-code-0.2.0.tgz --access public
npm trust github @ainova-systems/herdr-code --repo ainova-systems/herdr-code --file release.yml --allow-publish
```

The same trusted publisher can be added on npmjs.com instead: package, Settings, Trusted publishing, GitHub Actions, with the values above. npm expires a new trusted publisher configuration that has not published within two days, so add it close to the next release (or add it again then). Afterwards npm recommends Settings, Publishing access, "Require two-factor authentication and disallow tokens".

The GitHub Release for `v0.2.0` still runs every check; its publish step skips the version that is already on the registry.
