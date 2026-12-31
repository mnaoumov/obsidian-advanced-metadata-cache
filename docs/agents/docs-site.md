# The documentation site and the demo vault buttons

## The documentation site is the demo vault

`https://mnaoumov.dev/obsidian-advanced-metadata-cache/` is built from `demo-vault/` by `npm run docs:build`
(`buildPluginDocsSite` from `@mnaoumov/obsidian-dev-toolkit/docs-site/plugin-docs-site`, configured in
`scripts/docs-site-config.ts`), and deployed by `.github/workflows/build-pages.yml` on each release or a dispatch on
`main`. A numbered vault-root note becomes `guides/<slug>/` with its number dropped (`16 Block metadata.md` is
`guides/block-metadata/`), `00 Start.md` is the home page, and other notes are pages under `vault/`. Renaming a
numbered note therefore moves its URL, which the README, other plugins and release notes link to. The generated pages
under `docs/src/content/docs/` are gitignored. A note the site cannot carry, such as `Materials/13 External links/Typo.md`
whose misspelled host fails the site's link check, sets `obsidian-dev-toolkit: docs-site: publish: false` in its
frontmatter. The build also refuses text that works only inside the vault (a welcome to the demo vault, a code button
calling `demoSetup.ts`): wrap such lines in `%% docs-site: vault-only %%` and `%% docs-site: end %%`, as `00 Start.md`
does with its welcome sentence. `docs/api.md`, `docs/html.md` and `docs/storage.md` sit outside `docs/src` and are not on the site.

**`.github/workflows/ci.yml` runs the gate, then `npm run docs:build`, on every push to `main` and every pull
request**, so a documentation page that does not build fails there and not after a release. It calls the toolkit's
`obsidian-plugin-ci.yml`.

Every button of a note needs its own caption, because the buttons suite finds a button by it. A plain `npm run gate`
and the desktop project skip that suite, and the local release preflight stops on it, so after adding a button run
`npx vitest run src/demo-vault-buttons.demo-vault.integration.test.ts --project integration-tests:demo-vault`.

A demo button must finish moving the focus before it returns, because the buttons suite clicks the next button as
soon as one reports. So a button that shows the core Backlinks pane reveals it in the right sidebar through the awaited
`hasRevealedBacklinksPane` in `demoSetup.ts`, and never runs `backlink:open-backlinks`: that command splits the active
leaf and activates a main-area pane through a promise it does not return, which flaked `04 Settings.md`. A button that
opens another note opens it in a new tab, so its own note stays where it was.
