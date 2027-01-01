# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code
in this repository.

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## Topic Files: Read One Before the Work It Names

This file holds only what every edit here needs. The rest is in `docs/agents/`, which the documentation site does not include. When a line below matches your work, read its file before you start:

1. **`src/modules/backlinks/`, or anything that decides when a note is resolved or refreshed**: [backlinks.md](docs/agents/backlinks.md)
2. **A canvas: its cache entry, its links, or a `getCache` patch**: [canvas.md](docs/agents/canvas.md)
3. **`src/modules/names/`, or `getLinkSuggestions`**: [names.md](docs/agents/names.md)
4. **`src/modules/titles/`, `src/name-patterns.ts`, the common aliases, the Quick switcher patch, or a note whose frontmatter does not parse**: [titles.md](docs/agents/titles.md)
5. **`src/modules/headings/`, the heading times and their display, or an id written into a note**: [headings.md](docs/agents/headings.md)
6. **`src/modules/properties/`, or dates and time zones in a property**: [properties.md](docs/agents/properties.md)
7. **`src/modules/unlinked-mentions/`, or the Unlinked mentions section of the Backlinks pane**: [unlinked-mentions.md](docs/agents/unlinked-mentions.md)
8. **`src/modules/link-texts/`**: [link-texts.md](docs/agents/link-texts.md)
9. **`src/modules/code-block-links/`**: [code-block-links.md](docs/agents/code-block-links.md)
10. **`src/modules/tags/`**: [tags.md](docs/agents/tags.md)
11. **`src/modules/block-metadata/`, `src/note-fold-state.ts`, or the `advanced-metadata-cache` fence**: [block-metadata.md](docs/agents/block-metadata.md)
12. **`src/modules/external-links/`**: [external-links.md](docs/agents/external-links.md)
13. **`src/modules/html/`**: [html-module.md](docs/agents/html-module.md)
14. **`src/modules/non-markdown/`, or a parser another plugin registers**: [non-markdown.md](docs/agents/non-markdown.md)
15. **`api.d.ts`, `api-contract.ts`, `src/plugin-api*.ts`, a patch of a core method, or a new API member**: [public-api.md](docs/agents/public-api.md)
16. **`src/persistence/`, a stored record or its version, the shared folder, or synchronization between devices**: [persistence.md](docs/agents/persistence.md)
17. **A freeze blamed on this plugin by `Advanced Debug Mode`**: [freeze-trails.md](docs/agents/freeze-trails.md)
18. **A demo vault note or button, or the documentation site**: [docs-site.md](docs/agents/docs-site.md)
19. **A release**: [releases.md](docs/agents/releases.md)

**New text goes into a topic file, never here.** A new topic gets a line above in the same commit. AI coding tools load this whole file into every session, so it stays under 40000 characters.

## Every index is a module, and a module is a component

`src/modules/` holds one folder per index. Each is declared to `ModulesComponent`
(`src/modules/modules-component.ts`) as a `ModuleDefinition`: how to build its component, and which
`PluginSettings` toggle decides whether it runs. `ModulesComponent` adds the component as a child when
the toggle goes on and removes it when it goes off, live, on each settings change — so a module's whole footprint (its index, its listeners, its patches, its commands) is tied to
one component's lifecycle and nothing survives it being switched off.

That is why a module registers its own commands rather than letting the plugin do it: see
`BacklinksModuleComponent`, which passes itself as the `lifetimeOwner`. A command registered by the
plugin would stay in the palette calling into a torn-down index.

Adding a module means adding its folder, its toggle to `PluginSettings`, its row to
`getSettingDefinitionItems`, and one entry to the array in `Plugin.onloadImpl`. Nothing else knows how
many modules there are. The `backlinks` module defaults **on**, because it is the behavior this plugin
inherited wholesale from `Backlink Cache`; a module added later defaults **off**, except `properties`, `link-texts` and `code-block-links`,
which other plugins read or feed, as their topic files say. The `non-markdown` module also defaults on: its extension list is empty and it reads nothing until configured or a consumer registers a parser.

**Follow the settings with `registerSettingsChangeHandler`** (`src/settings-change.ts`), never with
`pluginSettingsComponent.on('saveSettings')`. `saveSettings` is raised for a change made on this device only. When
Obsidian Sync or another tool brings another device's `data.json`, the library reads it again and raises
`loadSettings` alone, so a listener of `saveSettings` keeps the old settings until the plugin is loaded again.
Only `saveSettings` carries the old settings, so the handler compares what it uses with what it used before. The
helper also skips the handler of a component unloaded earlier in the same event, which a direct listener would not.
`src/external-settings-change.desktop.integration.test.ts` changes the file from outside Obsidian.

Every `PluginSettings` field, a module's toggle or any other option, also needs its key named in
`demo-vault/04 Settings.md`, with a line on what it does. `src/demo-vault.no-app.integration.test.ts`
looks for each key in the demo vault's text and fails without it. That suite runs in the release
preflight, not in the commit hooks, so a forgotten key stops the release rather than the feature's
own commit (2.14.0 stopped on `headingCreatedTimeFormat` this way). Run
`npx vitest run src/demo-vault.no-app.integration.test.ts --project integration-tests:no-app` after
adding a setting.

**A background pass reads notes through `NoteReaderComponent`** (`src/note-reader-component.ts`), never through
`vault.cachedRead`. Obsidian rejects a read with `File system operation timed out.` when the vault is too busy, and one
such rejection used to end a module's whole start-up pass. The reader retries it, answers `null` for a note that keeps
timing out, and hands that note back to the module a minute later. The library's `IncrementalFileIndexComponent` does
its own reads, with the same retry and second read a minute later, so the modules built on it do not use the reader. Until then such a note
has no record: `html` answers `null` for it, `external-links` lists nothing for it, and `unlinked-mentions` reads it at each query. `PluginIndexStorage` retries its opening for about a
minute, because a module whose index does not open stays off until the plugin is loaded again. A test that needs a
skipped note uses `scripts/helpers/skipped-note.ts`.

## Rules that hold in every edit

The reasons and the measurements are in the topic file each rule links.

1. A patched core method keeps Obsidian's own signature, and nothing of this plugin is ever hung on an Obsidian function or object. What goes beyond core's answer is an API member ([public-api.md](docs/agents/public-api.md)).
2. `api.d.ts` imports from `obsidian` and nothing else ([public-api.md](docs/agents/public-api.md)).
3. A `getCache` patch never answers `null` where core answers an object ([canvas.md](docs/agents/canvas.md)).
4. A canvas entry is never saved with `saveFileCache` or `saveMetaCache` ([canvas.md](docs/agents/canvas.md)).
5. A backlink refresh stays synchronous and never calls `getCacheSafe`, which saves the open editor ([backlinks.md](docs/agents/backlinks.md)).
6. A self-link is a backlink, and never a source to resolve again ([backlinks.md](docs/agents/backlinks.md)).
7. A save writes only the records that changed, and a missing record in a stale snapshot is never read as a deletion ([persistence.md](docs/agents/persistence.md)).
8. A synced setting never turns synchronization on for another device ([persistence.md](docs/agents/persistence.md)).
9. `CachedMetadata.frontmatter` can be `null`, whatever the typings say: read it with `frontmatter ?? {}` or a falsy check, never with a default parameter ([properties.md](docs/agents/properties.md)).
