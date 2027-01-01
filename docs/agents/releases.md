# Releases

## Cutting a release

Releases run on CI. Push everything first, because CI releases the head of `main`, then start
`gh workflow run release.yml -f bump=<major|minor|patch>` and follow the run it prints with
`gh run watch <run id> --exit-status --interval 30`; a run takes about 15 minutes. It runs the gate, the desktop
integration suite and the Android integration suite, publishes the release, moves `main` to the release commit, and
starts `build-pages.yml` for the docs site. Afterwards run `git pull --ff-only --tags`. `release.yml` names both
suites in `integration-command` and `android-integration-command`.

## Releasing locally

Use the local path when `GitHub Actions` is down, or to pass `--changelog-file`, which the workflow cannot take. The
script is `release`, not `version` (`npm` would run a script named `version` as a hook of `npm version`):
`npm run release -- <major|minor|patch> --no-changelog-editing`. It runs the whole preflight locally, the Android
integration leg on the `obsidian_test` AVD included, then tags, publishes and pushes `main`; a run takes about 15
minutes, so start it detached and watch its log. From `cmd /c`, read its exit code with delayed expansion (`/v:on`),
because the plain variable is filled in before the run and always says 0. The emulator's app can fail to start
(`Obsidian Mobile did not finish starting`), which fails every Android test at once and says nothing about the code,
so run the release again once.
