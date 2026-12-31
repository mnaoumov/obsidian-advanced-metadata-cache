# Releases

## Cutting a release

The release script is `release`, not `version` (`npm` would run a script named `version` as a hook of `npm version`):
`npm run release -- <major|minor|patch> --no-changelog-editing`. It runs the whole preflight locally, the Android
integration leg on the `obsidian_test` AVD included, then tags, publishes and pushes `main`; a run takes about 15
minutes, so start it detached and watch its log. From `cmd /c`, read its exit code with delayed expansion (`/v:on`),
because the plain variable is filled in before the run and always says 0. The emulator's app can fail to start (`Obsidian Mobile did not
finish starting`), which fails every Android test at once and says nothing about the code, so run the release again once. `.github/workflows/release.yml` can cut the same release on CI
(`gh workflow run release.yml -f bump=<bump>`), without the desktop integration suite.

Use the CI path when the local Android leg cannot run (the emulator refuses to boot, for example when the drive holding
the `obsidian_test` AVD is full). Before you dispatch it, run `npm run test:integration:desktop` locally on the same
commit, since CI skips that suite. The CI run publishes the release with the workflow token, and `GitHub` starts no
workflow for a release published with that token, so `build-pages.yml` does not deploy the docs site on its own. After
the release, dispatch `gh workflow run build-pages.yml --ref main` and wait for it to finish (2.18.0 needed that).
