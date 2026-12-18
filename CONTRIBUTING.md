# Contributing

## Development

```sh
npm install
npm run build
npm run typecheck
npm run lint
npm run prettier
npm run mocha
npm run test:release
```

To run the Cypress component tests interactively:

```sh
npm run cypress:open
```

## Releasing

To release a new version:

1. Update `CHANGELOG.md`: rename the `## Unreleased` heading to `## <version>` (or `## [<version>] - YYYY-MM-DD`) and add a new `## Unreleased` section above it. The release workflow uses that section for the GitHub release notes (falling back to auto-generated notes if absent).
2. Bump the version in `package.json` and `package-lock.json`, e.g.:
   ```sh
   npm version <version> --no-git-tag-version
   ```
   Versions must be `X.Y.Z` or `X.Y.Z-<channel>.n`.
3. Open a PR and merge it to `main`.

When `package.json`'s `version` changes on `main`, `.github/workflows/create-release-tag.yaml` creates and pushes the `v<version>` tag and triggers `.github/workflows/release.yaml`, which runs checks and Cypress tests, publishes to npm via Trusted Publishing with provenance, and creates the GitHub Release.

### npm dist-tags

- Stable versions (`X.Y.Z`) publish under `latest`.
- `-alpha.n`, `-beta.n`, and `-rc.n` versions publish under `next`.
- Other `-<channel>.n` versions publish under `<channel>`.

For a release from a branch other than `main`, commit the version and changelog changes, create the tag with `node scripts/release.mjs tag`, and push the tag manually.
