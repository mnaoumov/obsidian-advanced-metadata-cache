# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code
in this repository.

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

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

## Every index is a module, and a module is a component

`src/modules/` holds one folder per index. Each is declared to `ModulesComponent`
(`src/modules/modules-component.ts`) as a `ModuleDefinition`: how to build its component, and which
`PluginSettings` toggle decides whether it runs. `ModulesComponent` adds the component as a child when
the toggle goes on and removes it when it goes off, live, off the settings component's `saveSettings`
event — so a module's whole footprint (its index, its listeners, its patches, its commands) is tied to
one component's lifecycle and nothing survives it being switched off.

That is why a module registers its own commands rather than letting the plugin do it: see
`BacklinksModuleComponent`, which passes itself as the `lifetimeOwner`. A command registered by the
plugin would stay in the palette calling into a torn-down index.

Adding a module means adding its folder, its toggle to `PluginSettings`, its row to
`getSettingDefinitionItems`, and one entry to the array in `Plugin.onloadImpl`. Nothing else knows how
many modules there are. The `backlinks` module defaults **on**, because it is the behavior this plugin
inherited wholesale from `Backlink Cache`; a module added later defaults **off**, except `properties`, `link-texts` and `code-block-links`,
which other plugins read or feed, as their sections say. The `non-markdown` module also defaults on: its extension list is empty and it reads nothing until configured or a consumer registers a parser.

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

## The `non-markdown` module: core metadata without persistent synthetic hashes

`NonMarkdownComponent` supplies configured extensions through Obsidian's Markdown worker, or a runtime parser from `MetadataParsers`. Registrations belong to the plugin rather than the component, so toggling the module does not revoke a consumer's registration. The newest registration wins; unregister restores the previous registration or the setting. Native `md`, `canvas` and `base` are reserved.

Only `getCache` is patched for direct reads. Core's `iterateAllRefs` and `iterateFileCache` bypass it and read hashes, so their patches append the module's entries too, only while that exact entry is the current answer. Non-empty metadata from another owner wins. `iterateRefsForFile`, core link resolution and Bases already read `getCache`; they need no additional patch. Nothing writes `fileCache`, `metadataCache` or their save methods, so module metadata cannot survive unload or create duplicate native canvas references.

Reads and parses are serial. Each attempt captures a generation, per-path revision, file identity and stat; newer work, rename, delete or unload invalidates the result. Relevant settings and registration changes clear and rebuild. Cleanup announces an empty native cache and queues link resolution again. Parsers must return positions in the original text, because core's rename updater writes through them. Virtual properties must not invent Markdown frontmatter link keys for a different on-disk format. Explicit Markdown-only consumers, including this plugin's other indexes, keep their existing file universe.

## The `names` module: the patch goes in BEFORE the index is built

`NameIndexComponent.onload` installs `MetadataCacheGetLinkSuggestionsPatchComponent`, and the index is built
only later, on layout ready or by the first `Safe` call, and the order is deliberate: while the index is empty the
patch falls through to Obsidian's own `getLinkSuggestions`, so there is no window in which a caller is handed a
half-built answer. The patch reads `isBuilt` on every call to decide. It was installed on layout ready until
`2.2.0`, which let a `Safe` call that started the build settle before the patch was in, so a caller that then
asked core got Obsidian's answer; the on/off tripwire reported exactly 1.0 for it on a vault whose cache settled
quickly.

The cost is that the presence of the patch says nothing about whether the index is ready — which is what
the API's `getLinkSuggestionsSafe()` and `getPathsByNameSafe()` are for, and what `docs/api.md` tells
consumers to use when they may be asked early. A test that waits for the patch to appear and then
measures is measuring Obsidian; the tripwire suite in this module was written that way once and reported
a speedup of exactly 1.0.

What is memoized is the per-file half: a file's display path, its alias entries and its names, keyed by
path and dropped when that path changes. The flat array is rebuilt by walking `vault.getFiles()`, which
costs a map lookup per file and is what keeps the answer in the same order as Obsidian's own.

Measured against the generated performance vault: the built-in call is ~23 ms at 20k files and ~108 ms at
90k, linear in vault size, and the `[[` autocomplete pays it on **every** open because
`FileSuggestManager.close()` nulls its memo. The indexed answer is ~0.005 ms.

## The `titles` module: the one place two modules touch, and why it is not a memo

`TitleIndex` is built by `Plugin.onloadImpl` rather than by either module that uses it, because both
`names` and `titles` read it and each is switched on independently of the other. It gates itself on
`isTitlesModuleEnabled`, so both callers get the same answer whatever the other module is doing, and
`TitleIndexComponent` owns only the invalidation — plus a `clear()` at **both** of its edges, since
nothing invalidates the index while the module is off and a `title` changed in that window has no event
left to replay.

`NameIndex` does **not** read through that memo. It calls the exported `readTitles` with the frontmatter
it has already fetched for `aliases`. Both components listen to `changed`, in whichever order the two
modules happened to be switched on, so a name index reading the memo could be handed a title the memo
had not dropped yet — and that order is a user's toggle history, not something a test can pin. There is
no ordering to get right if there is nothing to invalidate. The memo exists for the published API, whose
callers ask repeatedly about the same note.

**A title becomes a NAME unconditionally, and a `LinkSuggestion` entry only on request.**
`getSuggestions()` replaces `metadataCache.getLinkSuggestions()` and its contract is that it returns
the array Obsidian would; `docs/api.md`, the demo vault and `get-link-suggestions-on-off-tripwire` all
rest on that. The reverse map is this plugin's own answer to a question the built-in flat array cannot
answer at all, so widening it costs no parity — and it is never gated.

Offering titles to the `[[` autocomplete is the user-visible feature that parity claim forbids by
default, so it has a setting of its own, `shouldOfferTitlesInLinkSuggestions`, and that setting is
**off by default**. Three things make it a suffix rather than a rewrite, and each is load-bearing:

- `IndexedFile.titleEntries` is recorded **whatever the setting says**, so flipping it costs a dropped
  memo (`handleTitlesOfferedChange`) rather than a vault walk. Nothing a file contributes has changed;
  only which of two known halves is assembled.
- The entries are appended **after the unresolved-link entries**, i.e. after everything Obsidian's own
  walk would have produced. So Obsidian's array stays a strict PREFIX, and the parity claim survives
  intact as *"with this off"* rather than being abandoned. `titles.cross-platform.integration.test.ts`
  asserts the position, not just the presence.
- An entry is `{ alias: title, path: displayPath }`, so accepting one writes
  `[[Notes/foo|The Real Name]]` — a link Obsidian resolves on its own and updates on a rename. A bare
  `[[The Real Name]]` would resolve only while this plugin is enabled, which is a trap rather than a
  feature.

A title the file already answers to under its own name or an `alias` contributes no entry: that would
be the same note offered twice under the same text.

**The core Quick switcher is a SEPARATE source, patched by `titles` itself.** `FileSuggestModal.getSuggestions`
walks the vault and matches `parseFrontMatterAliases` on its own; it never calls `getLinkSuggestions`, so neither
the `names` patch nor `shouldOfferTitlesInLinkSuggestions` reaches it. `QuickSwitcherGetSuggestionsPatchComponent`,
a child of `TitleIndexComponent`, patches `QuickSwitcherModal.prototype.getSuggestions` (not `FileSuggestModal`,
so the other file choosers keep Obsidian's answer) and adds each title as an `alias`-typed suggestion, under the
same rules as Obsidian's alias matching: nothing for an empty query, `shouldShowAlias` and the file-type filters
honored, excluded files downranked by 10, then the merged list re-sorted. It is ungated by the autocomplete setting:
a switcher only navigates, so offering titles there writes nothing a reader without this plugin would misread. The
modal class is a module constant of Obsidian's, shared by every enable of the core plugin, so one patch survives a
core disable and enable; the integration suite pins that.

**A title has two sources, and every reader takes both as one `TitleSources`.** Title properties are read
as they stand; `titleNamePatterns` (default empty) build names nobody wrote down from name parts
(`[lastName, firstName]`), so a person note stores no derived `aliases`. A part is a plain value, a list
(which multiplies), or a map keyed by the FORM and valued by its languages
(`{Наумов: [ru, uk], Naumov: [en]}`). `buildNames` runs a pattern once per language its parts list,
plain values in every run, and SKIPS a part with nothing in that language rather than borrowing another
language's form: that no-fallback rule is the owner's, so a mixed-language name is a bug, not an edge.
The part `file.basename` is `TFile.basename`, never a property of that path, and only inside a pattern; a note with none of
the pattern's properties builds nothing, because the file name alone is no new name. So titles depend on the path too,
and any new cache of them must also drop on `rename`, which fires no `changed`.
A third source is per note: the note lists its own properties under the `aliasPropertiesPropertyName`
key (default `aliasProperties`), so a document number stays a property yet names the note. A separate
key, never `$documentId` inside `aliases`, so the note degrades cleanly without the plugin; nothing is
written into the cached `aliases` either, and since Obsidian never resolves `[[alias]]` links, the reach
is a title's: names, Quick switcher, opt-in autocomplete. Every property of every source is read by
`getPropertyValue`: a literal key with a dot wins, else each dot steps into a nested mapping.
The memo and the names component key on `getTitleSourcesKey`, so editing any source rebuilds. The
patterns are deliberately NOT an API member: consumers get the names through `getTitles`.

**Common aliases are a SEARCH aid, never a source of titles** (`common-aliases.ts`). The `commonAliases` setting holds groups of words that mean one name, one per line, comma-separated as in a search engine's synonym file, and a form may stand in several. `TitleIndex.getCommonAliasNames` builds what the patterns would give if each property part also held its forms' other forms (`file.basename` excepted). That is a guess (`Саша` is also `Александра`), so it stays out of `getTitles`, `getPathsByName` and the `getLinkSuggestions` array: a consumer resolving a name would take it as fact, and as entries five forms under four patterns list one person twenty times for a last name or an empty `[[`. Only the two searches a person picks from add it, where the query is known: `QuickSwitcherGetSuggestionsPatchComponent` and `LinkSuggesterGetFileSuggestionsPatchComponent`, which patches `getFileSuggestions` on the prototype behind both the editor's and the property values' `[[` suggester. Each adds at most ONE name per note, its best, and only when it beats everything written about that note, 0.09 below its own score so a written name wins a tie. The score alone is not enough, since Obsidian takes off 0.01 for each character between the matched words, so for `Smith John` a derived `Smith Gus John` outscores the written `Smith Konstantinos John`: the match must also touch a word the aliases put in (`isMatchedByWrittenWords`). Obsidian matches words in the order they are typed, so every pattern has to be built, not the first alone. Groups carry no language, because crossing languages is what they are for. The no-mixing rule survives through the note: a form the part lists for another language is not added to a run. The method takes all files at once because it runs at each key press, so the settings are compared once. The vault check that calls a short alias trivial keeps a narrower table of its own on purpose. The mock `prepareFuzzySearch` scores a better match LOWER, the reverse of Obsidian, so a unit test of which score wins needs a stand-in.

**A note whose frontmatter does not parse is REPORTED, never repaired.** Obsidian's worker keeps the block's `yaml`
section and drops `frontmatter` and `frontmatterPosition` when the YAML throws (a key written twice is the usual cause),
silently. The note then loses its titles AND its aliases everywhere, core Quick switcher included.
`TitleIndexComponent` owns an `UnparsedFrontmatterReporterComponent` that, while the module is on, looks at every note's
cache after `ensureMetadataCacheReady` and at each `changed`. It reads a note only when its first section is `yaml` and it
has no `frontmatter`, and re-parses that block with `parseYaml` to get the error. It then `console.warn`s once per note
and error. A console report was chosen over a `Notice` (a burst at startup on a vault with many such notes) and over an
API member (no consumer asked). The integration suite pins Obsidian's half: such a note has a `yaml` first section and no
`frontmatter`.

## The `headings` module: identity is worked out, and nothing is written into the note

Obsidian has no identity for a heading, and the task this module exists for (`Advanced Note Composer`'s
time sorts) forbids writing one into the note. So `matchHeadings` in `heading-snapshot.ts` pairs each
parse with the previous one in four passes: same text, then same non-empty own body (a rename, even
after a move), then same gap between paired neighbors (a rename plus an edit), and only the rest is new.
**Level is never part of identity**, and `modified` is a change in the SUBTREE hash (level, text and
everything under it), so reordering sibling sections, which is what a sort does, stamps nothing. Its two
known blind spots (delete-and-retype reads as a move; same-text headings that swap keep each other's
history) are stated in the file header and the demo vault's `07 Heading times` rather than patched with heuristics.

**A time the plugin did not see is `null`, never guessed.** A note is tracked from its first open,
create or `changed` while the module is on; at that first sight every heading is a baseline with no
`created`/`modified`. A `create` resets the path to EMPTY instead, so every heading a new note gains
is stamped. There is deliberately no vault walk: a vault walk would only produce baselines.

`HeadingTimesIndex` is owned by the plugin (the published API reads it for the plugin's whole life, the
same reason as `TitleIndex`) and persisted through per-device shared observation journals in the plugin data
folder (see "Persistence boundaries"), with device-local IndexedDB replicas. `HeadingTimesComponent` loads it on layout
ready, then catches up on tracked notes whose `mtime` moved while nothing watched, stamping them with
that `mtime`; it re-checks the `mtime` after each read so a `changed` that landed meanwhile wins. It
saves on a non-resetting 5 s debounce and once more on unload, and clears memory at both edges.

`seen` is a 2 s poll of the active editor (`visible-lines.ts`): a heading is seen when its own section
is inside the scrolled area at two consecutive polls. Polling rather than a CodeMirror extension keeps the
module's whole footprint inside its component, which is the module contract above. A `seen` time moves
again only once it is `SEEN_RESOLUTION_IN_MILLISECONDS` (5 min) old: every change is a journal write into
the vault, and moving it at every poll wrote a journal file every few seconds while a note stayed open,
each one a vault event (issue #1). For the same reason the `backlinks` module never refreshes the panels for a
batch of plugin data paths alone. The integration
suite does not drive `seen`, because the window cannot be given focus reliably over the transport.

**`spent` is a grow-only counter per device, and it is written at the same resolution as `seen`** (discussion 13). The same poll, while the user gave input (`keydown`, `pointerdown`, `pointermove`, `wheel`, captured on the main window and every pop-out through `forEachWindow`) within `SPENT_IDLE_THRESHOLD_IN_MILLISECONDS` (3 min), adds the interval since the previous poll, capped at two poll intervals so a wake from sleep adds no hours, to the headings in the overlap of the two ranges, split by the visible lines each section holds (`HeadingTimesIndex.addSpent`), so a note's headings add up to its reading time. It is held in memory (`pendingSpent`, answered live by `getHeadingTimes`) and written into the records only when a note holds `SPENT_RESOLUTION_IN_MILLISECONDS` (5 min) of it, when the screen moves to another note, and before the unload save (`flushSpent`): writing at each poll would be a journal write every 5 s, the issue 1 trap. A record keeps `spent` as `{ <writer id>: ms }`, keyed by `IndexStorage.getWriterId` (the shared store's per-device UUID; `local` for a storage with no writers), and `mergeHeadingNotes` takes the MAXIMUM PER DEVICE: one number merged by max would drop every device but the busiest, and a sum would count a re-imported journal twice. The API answers the total. A pending time moves with a rename and is dropped with a delete, `trackEmpty` and `clear`.

**A created time can be set by hand, and only earlier** (issue #9). `Set created time of the heading at the cursor` (`SetHeadingCreatedTimeCommandHandler`) is registered by `HeadingTimesComponent` with itself as `lifetimeOwner`, so it leaves the palette with the module. It works on the heading whose section holds the cursor (`findHeadingIndexAtLine`, last tracked heading on or above it), asks through `obsidian-lib`'s `prompt` for `YYYY-MM-DD[ HH:mm[:ss]]` in local time (`heading-created-time.ts`), or in the `headingCreatedTimeFormat` setting's `moment` format (discussion 10), read strictly with Obsidian's `moment` BESIDES the built-in forms and used for the prefill, placeholder and messages; the handler reads the setting at each run, and writes through `HeadingTimesIndex.setCreated`, which only fills a `null` or moves a time earlier (`canSetCreatedTime`): `mergeHeadingNotes` keeps the minimum `created`, so a later time would be undone by the next synchronize. The write marks the path changed like a parse, so a synchronize before the next save leaves it alone. The prefill is to the minute, so accepting it unchanged writes nothing rather than dropping the seconds. The note itself is written only when its properties already carry a `created` for that heading id (`readAnchoredCreatedTimes`): a written time wins at every parse, so the command rewrites that one value through `processFrontMatter`, keeping the entry's other keys, or the next parse would put the old time back. A heading of an opted-in note with no written time yet needs nothing: the anchors write copies the index's `created`. No API member: no consumer asked for one.

**Showing the times is a module of its own, `heading-times-display`**, on while both `isHeadingsModuleEnabled` and `shouldShowHeadingTimes` are (off by default, issue #7). `HeadingTimesDisplayComponent` only READS `HeadingTimesIndex`; it writes nothing into the note. Its Reading view post processor and its Live Preview editor extension are registered by the plugin, because neither registration can be taken back: the post processor asks `ModulesComponent` for the loaded component on each call, and the module fills the plugin-owned `ReconfigurableEditorExtensionComponent` on load and empties it on unload. Lines are found in the DOM on a 2 s interval, never kept in a list, because Reading view re-attaches scrolled-out sections without rendering them; each refresh rewrites only a line whose text changed, which keeps the user's fold. A rendered heading is matched to its times by text, nearest line first (`findHeadingTimes`), since Reading view keeps an unchanged section's stale line numbers. The line is labelled `observed` and dashed so it never reads as a block-metadata property. Its fold is remembered like a block metadata panel's (discussion 6): a `NoteFoldState` from `createTextNoteFoldState`, owned by the component, under `advanced-metadata-cache:heading-times-unfolded-v2`, note path to the HEADING IDS of the unfolded lines, carried on rename, dropped on delete, pruned on layout ready. The id is the record's `id` (`heading-ids.ts`), which `advanceHeadingTimes` carries through `matchHeadings` exactly like `created`, so the state survives `Advanced Note Composer`'s heading sorts, edits above the heading and a rename of the heading itself, and same-text headings keep separate states. A line takes its stored state only once it is matched to a heading that has an id, on render or on a later refresh, and a press before that records nothing. Its stated limit is a heading moved to another note, which is a new heading there. `created` is deliberately NOT the key: every heading of a first parse has `created: null`, headings of one paste share one time, and a hand-set created time would re-key it. The 2.12.0 state, keyed by text under `heading-times-unfolded-v1`, is migrated one note at a time on its first matched line (every heading of an unfolded text is unfolded, which is what 2.12.0 showed) and pruned with the rest.

**The id and `created` can be written into the note, opt-in only** (`heading-anchors.ts`, `heading-anchors-component.ts`), for notes in the `headingAnchorFolders` setting or carrying `advanced-metadata-cache.headings` in their properties. The id goes on the line AFTER the heading as a block id (`^charlie-delta`), never on the heading line: Obsidian resolves `[[note#text]]` against the whole heading text, so anything there breaks every heading link. `created` goes into the properties under `advanced-metadata-cache.headings.<id>.created` as local `YYYY-MM-DDTHH:mm:ss`; `modified` and `seen` are never written, because they change while the user types and looks. Reading an anchor is not opt-in: `readHeadingSnapshots` leaves the anchor line and the blank lines after it out of both hashes (so writing one stamps nothing as modified), `advanceHeadingTimes` pairs an anchored heading with the record of that id BEFORE `matchHeadings` and keeps the anchor as its id (a duplicate from a copy-paste is unusable and re-keyed on the next write), and a written `created` wins over the record's, so a hand correction sticks. `HeadingTimesIndex` remembers, in memory only and bounded, the `created` of headings that left a note, so a section pasted into another note with its anchor keeps it. `HeadingAnchorsComponent`, a child of `HeadingTimesComponent`, queues the note after each recorded parse and writes it when it is not open in a Source or Live Preview editor, or after 30 s without a change: first the anchor lines through `vault.process`, only while the text is still the recorded one, then the map through `processFrontMatter`. A note already up to date plans no write, which ends the `changed` cycle a write starts. A user block id under a heading (`^Custom`, not a heading id) is left alone and not adopted. `headingAnchorFolders` takes `@mnaoumov/obsidian-lib`'s `PathSettings` syntax, matched in `heading-anchor-paths.ts` with the list as the `excludePaths` opt-in set (so an invalid list matches nothing, and matching is case-insensitive); `/` alone is the whole vault and is answered before `PathSettings`, which matches nothing for it. Entries saved as plain folder names are converted once by `PluginSettingsComponent.onLoadRecord` (wildcard characters escaped), keyed on `headingAnchorPathSyntaxVersion`.

**A heading id is a readable word handle and a valid Obsidian block id** (`charlie-delta`, lowercase words joined by `-`), unique within its note, so a later opt-in can write it into the note as `^charlie-delta` with no re-keying. It is DERIVED, not random: the seed is the heading text and how many earlier headings of the note share it, stepping on while the handle is taken, so a note first tracked on two devices gets the same ids on both, and a record saved before ids existed (`parsePersistedHeadingTimes` accepts it) gets the same id on every read until the next save writes it. `mergeHeadingNotes` keeps this device's id, because the fold state it keys is this device's.

## The `properties` module: registered names only, durable, answered from disk first

`PropertyValueIndex` indexes only the frontmatter properties a consumer names through the API's
`registerPropertyName`, which is why the module is the one added after `backlinks` that defaults **on**:
with nothing registered it holds nothing, and off would make every consumer send its user here first. Like
`HeadingTimesIndex` it is owned by the plugin, because a registration must outlive the module being
switched off, and it gates itself on `isPropertiesModuleEnabled`.

A registration is **durable and shared**: names use grow-only shared registers, while values stay in per-record local IndexedDB. The next
startup indexes and answers them before the consumer has loaded. `PropertyValueIndexComponent` loads that
store on layout ready, then rebuilds from `metadataCache.getFileCache` (never a file read) once
`ensureMetadataCacheReady` resolves, and only then resolves the promise the `Safe` members wait on. Two
guards keep the local checkpoint from being overwritten with a names-only state: a registration before the build
requests no save, and the unload save is skipped until the load has finished.

Matching is exact, name and value. A scalar string, number or boolean is one value in its string form, a
list contributes each such member, and `null` or an object contributes nothing — while the note still
counts as CARRYING the property, which is what `getPathsWithProperty` answers.

**`CachedMetadata.frontmatter` can be `null`, though the typings say only `undefined`.** When Obsidian reads a cache entry
saved by an old version whose frontmatter was a YAML list, its upgrade step writes `frontmatter = null` and keeps the
entry until the note is edited. So a reader of `getFileCache(...)?.frontmatter` takes both: `frontmatter ?? {}` or a
falsy check, never a default parameter, which covers `undefined` alone.

**Dates are a second, ordered view of the same values, never a second index to keep in step.**
`DatedValueIndex` (`dated-value-index.ts`) is fed only by `PropertyValues.set` and `delete`, so a value is in
it exactly while the property-value index holds it; every rename, delete, `retain`, `clear` and `load` goes
through those two and needs nothing of its own. Its wall-clock views are two sorted arrays (by value, and by month-day for
`isRecurring`), updated by binary search and `splice`. A value enters it when it is shaped
`YYYY-MM-DD[THH:mm[:ss[.sss]]]`, and a value with a time may add an ISO 8601 offset (`Z`, `±HH:MM`, `±HHMM`)
and an RFC 9557 zone annotation (`[Europe/Kyiv]`). **The wall-clock arrays key on the LOCAL part** (`getLocalDateValue`:
the date and time as written, zone dropped), worked out once per entry; that is what keeps plain string order
the date order, and it is a decision, not a shortcut: a query by calendar day must match the
day the note names, and a value without a zone has no instant to sort by. Ties on the local part break on the full
value. Do not key those arrays on the instant: `2026-10-26T23:00-06:00` would move to the 27th and every prefix bound would
stop meaning what it says. A time alone (`14:30`) is not a date, and neither is a space-separated
datetime or a bare zone name; `getNonDateValues` lists such values of the date properties, computed on
demand by `PropertyValueIndex`, never kept in step.

**A reduced-precision value (`2019`, `2019-05`) is a PERIOD, keyed as written and never padded.** Plain
string order already puts it at the start of its period, and the prefix upper bound already matches it by
overlap; the lower bound gets it through `SortedDatedEntries.getRange`'s extra exact-key slices for the
prefixes of `from` at the reduced key lengths. A year alone stays out of `byMonthDay` (its key would be
empty and match every recurring range). It enters the arrays from ANY property but counts only in a date
property, and `DatedValueIndex.getDatedValues` asks that per query through its `isDateProperty` callback: a
bare `1500` in a registered `pages` is not a year, and a check at query time needs no re-index when a type
or the setting changes. Obsidian's `date` widget shows such a value padded (`2019-01-01`), which the
integration suite pins and `docs/api.md` warns about.

A **date property** is one whose ASSIGNED type (`metadataTypeManager.getAssignedWidget`, i.e. `types.json`) is
`date` or `datetime`, OR whose name matches the `datePropertyNames` setting (exact names or `*` patterns,
whole name, case-sensitive; default `date` and `*Date`): `isDatePropertyName` in `date-properties.ts` is the
one predicate, read by the component to register and by the index to list non-date values. Every date property
is registered by `PropertyValueIndexComponent` itself, in each casing a note spells it: in a
pre-pass of every rebuild, on a note `changed` that carries a new one (which then triggers a full refresh,
since other notes carry it too), on a `saveSettings` that changed `datePropertyNames`, and on
`metadataTypeManager`'s own `changed`, which the typings do not
declare but Obsidian fires from `setType`, `unsetType` and a `types.json` reload — the integration suite
pins that. So "with nothing registered it holds nothing" now reads "nothing registered and no date
property". Such a registration is as durable as any other: retyping the property away from a date leaves
it indexed, the same cost the missing unregister already accepts.

**UTC is an additional query view, never a replacement for wall-clock ordering.** Contract `1.8.0` adds
`timeBasis: 'utc'` with complete offset-bearing bounds and no recurring mode. A third sorted array holds
only zoned values, keyed by a fixed-width shifted epoch (so offsets crossing year 0 or 10000 still sort
chronologically); mutations feed it alongside the other two. A written
offset wins over a zone annotation. `instant-date.ts` uses the host's `Intl` database for named zones,
with compatible DST disambiguation (earlier for overlaps, forward for gaps). Zone-free candidates come
from a two-day-widened slice of the existing wall-clock view, including overlapping reduced periods;
they are converted exactly in the query's zone and filtered before merging into instant order.
`missingTimeZone` chooses the setting `defaultTimeZone` (empty follows the device), UTC, a specific zone,
skip, or fail. Fail uses the default zone to decide range overlap, then throws with the offending value,
property and path. Date-only values span a whole calendar day; months and years span their whole period.
No zone change requires rebuilding or another persisted representation.

## The `unlinked-mentions` module: a candidate index, confirmed by Obsidian's own expression

Obsidian 1.14.4's `BacklinkComponent.recomputeUnlinked` reads every markdown note and runs one `RegExp(VA(name),
'gi')` per name (basename, then each `parseFrontMatterAliases` alias), dropping a match wholly inside a `links` or
`embeds` entry or the frontmatter. `VA` adds a word boundary only on a side where the name's own character is in a
fixed letters-and-digits table, provided by `@mnaoumov/obsidian-lib/obsidian-word-characters`: CJK ideographs, kana and Hangul syllables
are NOT in it, there is no `u` flag (so case folds per UTF-16 code unit, by ECMAScript's `Canonicalize`) and code is
NOT excluded. `unlinked-mention-ranges.ts` is that algorithm, and nothing else may decide what a match is.

**The index only narrows; it never decides.** `UnlinkedMentionIndex` keys every basename and alias in the vault by its
canonical word tokens, scans a changed note's text once against all of them through a token trie, and records which
keys it holds. Every exact match covers consecutive whole tokens of the text, so the notes holding a key are a SUPERSET
of the notes Obsidian lists; each candidate is then read and matched with Obsidian's expression. That superset claim is
what `word-characters.test.ts`'s randomized case pins, and it holds only because a name containing a character whose
case folding crosses word-ness (`ͅ` folds to the word character `Ι`) is refused by `getObsidianNameTokens`, like a name
with no word character at all: both are answered by reading every note.

**A name that appears after a full scan is DIRTY**, because the notes scanned before it were not looked at for it.
Asking about one returns `null` from the index, and the component runs one more full scan, which cleans every name that
was dirty when that scan began (`beginFullScan` / `completeFullScan`, by scan number, so a name added DURING a scan
stays dirty). That is deferred on purpose: a vault gains a note every day, and a full scan per creation would cost more than
the queries it serves.

The pane is answered by patching `recomputeUnlinked` and `onFileChanged` on the `BacklinkComponent` prototype, through
`UnlinkedMentionsCorePluginComponent`, a subclass of the `backlinks` module's `BacklinksCorePluginComponent` that
inherits its moments of installation and overrides only which patch it installs. The replacement never creates the
original's `unlinkedQueue`, so `onFileChanged` re-checks a changed note itself; it sets `unlinkedAliases` the way the
original does, because the original `onMetadataChanged` compares it to decide on a recompute. Until the first full scan
ends, both methods fall through to Obsidian's.

**The index is persisted, and a saved entry is trusted only as far as its `mtime` and `size`.** `UnlinkedMentionsComponent`
saves per-note records to device-local IndexedDB on a non-resetting 5 s debounce and on unload,
and only once built, so a half-built index never overwrites a whole one. Per note it holds the `mtime`/`size` the text had
WHEN IT WAS SCANNED (the record of `files`, not the file's current stat, which may already be ahead of a pending `changed`) and
the keys found; at top level, the CLEAN keys (`getCleanKeys`), because a key dirty at save time was never looked for in
the notes scanned before it. The next build sets every name from the metadata cache (all dirty), restores each note whose
stat matches, reads the rest, then `markClean`s the saved clean keys: every other name stays dirty and the first query
about it runs the full scan as before. A note `changed` already scanned during the load is skipped, since it is newer
than anything saved.

**Reading and stat-checking the notes is `@mnaoumov/obsidian-lib`'s `IncrementalFileIndexComponent`**, the `files` child,
built with `shouldAwaitMetadataChange` for Markdown (a `create` or `modify` drops the note's record and the following
`changed` supplies its text, so it is not read twice) and `shouldMoveRecordsOnRename` (the keys depend on text alone).
Its `load`/`save` are this component's checkpoint, so the schema and store id stay here. Two consequences are load-bearing:

- **A Markdown note with no record holds no keys yet, so every query adds it to the candidates** and reads it. That is
  what keeps the superset claim true while a `changed` is pending or the startup reads have not reached the note.
- **The child is unloaded before `onunload` runs**, so its flush usually saves first. The component's own unload save is
  still needed for a change only the names saw, such as an attachment's rename, which leaves the child clean.
  `build` returns when unloaded straight after `addChild(this.files)`, because the child starts loading inside
  `addChild` and a second `loadWithPromises()` after an unload restarts it. Bump the `mentions-cache-v1` store id and the legacy `PERSISTED_VERSION` whenever what a key means changes (`obsidian-word-characters` above all).

`unlinked-mentions-build.real-vault.integration.test.ts` measures it on a notes-only copy of a real vault:
`npm run test:integration:real-vault` (desktop) and `npm run test:integration:real-vault:android` (the `obsidian_test`
AVD), both with `AMC_REAL_VAULT_PATH` set. Both projects are opt-in and in no gate, because the vault they copy is
private. Every timing below follows a read of every note, so the notes are in the OS file cache: it is not cold disk
I/O. One run each, 2026-10-28, 35,548 notes, 78 MB, local IndexedDB records:

| Step | Desktop (Windows) | Android emulator (2 cores, 8 GB, API 37 x86_64) |
| --- | --- | --- |
| Read every note once (`cachedRead`, batches of 20) | 29.8 s (first read after the copy) | 3.8 s |
| Cold build, no saved records (switch-on to built) | 3.5 s | 6.0 s |
| IndexedDB commit of the index (9.3 MB payload, 12.1 MB of records) | 1.9 s | 12.5 s |
| Restore from saved records (switch-on to built) | 1.7 s | 9.8 s |
| of which reading the saved records | 1.3 s | 9.1 s |
| First `getUnlinkedMentions` (one note, after cold / restore) | 2.7 s / 2.8 s | 10.4 s / 7.1 s |

**On the emulator, restoring from IndexedDB is SLOWER than rebuilding with the notes in the file cache** (9.8 s against
6.0 s). Nearly all of it is the record read. The restore pays off only where reading the notes is slow, such as a first
start after a reboot. On desktop the first read right after the copy took 29.8 s here and 231 s in an earlier run. The
emulator's cold-disk case was not measured: Obsidian's own startup parse had already read every note there. These are
emulator numbers, not phone numbers. Before the IndexedDB migration the JSON saved file (9.2 MB) loaded in 1.2 s on
desktop, which is history, not a baseline for the records. The table also predates the shared file index, which reads
the notes of a cold build one at a time instead of 20 at once, so its cold-build rows are not a baseline either until
the real-vault suite is run again.

Getting the vault onto the emulator needed two local patches to `obsidian-integration-testing` 17.7.2 (tracked
upstream). The device's `tar` rejects a header checksum that does not start with `0`, which a long Cyrillic path produces.
And unpacking 35k notes into `/sdcard` took 7.8 min, past Appium's 300 s idle timeout. Obsidian's own startup parse of
the copy then took about 8 min on the emulator.

The word-character class, mention expression and canonical word tokenization come from
`@mnaoumov/obsidian-lib/obsidian-word-characters`; AMC retains its candidate trie, names and clean scan markers.
The file reads, stat checks and record moves come from its `IncrementalFileIndexComponent`; the component owns the
name events and the checkpoint schema.

The pane falls through until the build ends. `unlinked-mentions-parity.desktop.integration.test.ts` compares the section filled both ways in a real
Obsidian, and `unlinked-mentions-on-off.desktop-performance.integration.test.ts` times them. Read its numbers with the
vault in mind: these historical measurements used EMPTY filler notes, the cheapest case for Obsidian's scan,
so most of the indexed section's time was rendering, which both sides pay (40k notes: 0.58 s against 0.18 s for the section, ~10 ms for the
lookup). A first measurement taken while Obsidian's own startup parse was still running read 11 s against 0.1 s, which
is why `waitForPerformanceVaultScan` now also waits for `inProgressTaskCount` to reach 0; do not quote such numbers.

The performance setup and readiness poll now use `@mnaoumov/obsidian-dev-toolkit/test-runners/performance-vault*`.
AMC supplies scenario counts in `scripts/helpers/generate-performance-vault.ts`: `BC_PERF_VAULT_SIZE` still
counts filler notes; the shared generator receives the total including both targets, 50 linkers, 1,000 mention
notes and both deletion folders. The corpus now contains 1,200 bytes per total note on average, with synthetic
English prose in the filler (no Cyrillic). This changes the old empty-filler workload, so those historical timings
are not a baseline for the shared corpus. Readiness requires the exact current visible on-disk file count and consecutive polls
with a known metadata entry and no active parse. The wrapper reads the disk manifest before polling because
the bulk-delete scenario removes fixtures and AMC creates shared journals during the same project run.
Hidden configuration and trash directories are excluded, matching the vault file universe.

**Measure startup with the Obsidian window visible.** Obsidian's link resolver yields every ten notes through
`requestIdleCallback` with a 100 ms `setTimeout` fallback, and Chromium throttles both in a hidden window. On a fresh
copy of a 35,598-note vault (2026-10-29, Obsidian 1.15.0, no persisted cache) the parse ran to the end in every case,
but with the window hidden `resolvedLinks` stopped growing at about 15,600 while the resolver queue held about 20,000
notes. With no plugins, and with this plugin alone, it then moved in bursts minutes apart. With five plugins, this one
among them, it did not move for 20 min. `isCacheClean()` stays false the whole time, so `onCleanCache`, and with it every module build here
that waits on `ensureMetadataCacheReady`, waits too, with the renderer idle. With the window visible the same vault
was clean in 171 to 428 s, with no plugins, with this plugin alone and with all five, the spread following machine
load. A minimize under the integration harness does not reproduce it, because `document.visibilityState` stays
`visible`. Hiding the window with `webContents.setBackgroundThrottling(true)` does.

## The `link-texts` module: written display texts, by target, never persisted

`LinkTextIndex` holds, per TARGET path, the display texts that resolved links write instead of the file's name, each
with a count per source note; it also keeps each SOURCE's own contributions, so a re-read of one note replaces them
wholesale and reports exactly the targets whose texts changed. It is owned by the plugin, like `TitleIndex`, because
`onLinkTextsChanged` subscriptions must outlive the module being switched off and on; the module's
`LinkTextIndexComponent` builds it and clears it at both edges, and each clear and the end of each build notify `null`.

**A text counts only when it was WRITTEN.** The metadata cache gives `[[bravo]]` a `displayText` too, so the reader
reads each reference's `original` itself: a wikilink's text is what follows its first `|`, a markdown link's is what lies
between its `[` and the last `](`, unescaped. It does NOT call `parseLink`: at ~100 µs a call that made the build of the
35,000-note vault take 15.7 s, and the cache has already decided the reference is a link. An embed's `|300` / `|300x200` size is stripped, and a
text that is the target's own path or file name again, with or without the extension, is dropped, compared the way a
name is (case-insensitive, whitespace collapsed). Aliases are deliberately NOT subtracted: that would make a target's
answer depend on its own frontmatter, which no `resolve` of a source announces.

It is built from `getFileCache` of every Markdown note once `ensureMetadataCacheReady` resolves, reading no note, and
then follows `metadataCache` `resolve`, which Obsidian fires for a note whenever it resolves its links again, including
after a target is created, renamed or deleted (with the `backlinks` module on, its `updateRelatedLinks` replacement
queues exactly those notes). `delete` and `rename` are also handled at once: the moved source's entries are dropped
and re-read at the new path, and every source that linked to the old path is re-read. The build reads `BUILD_BATCH_SIZE` (500) notes
between yields, so it never holds the main thread for the whole pass. Nothing is persisted, because the build costs a
pass over memory Obsidian already holds: on the notes-only copy of the 35,000-note vault
(`link-texts-build.real-vault.integration.test.ts`, 2026-10-28, desktop, best of three rebuilds) it took 3.5 s, and
8-9 s on the two runs taken while other bulk work loaded the machine, for 7,110 linking notes, 4,288 targets and 7,993
distinct texts: about 2 MB serialized and about 8 MB of heap. Attachments were not copied, so links to them did not
resolve there. That, and being a label source other plugins read, is why
it defaults **on**, as `properties` does. The plugin's own `Plugin data/` transport is never a
source.

## The `code-block-links` module: Obsidian's own cache entry, gaining links in memory only

Obsidian's worker skips the inside of every fenced code block. A language listed in `codeBlockLinkLanguages` (exact or
`*` pattern, the same `isMatchingNamePatterns` as `datePropertyNames`) or registered through the API's
`registerCodeBlockLanguage` is markdown instead: `code-block-references.ts` cuts each such block's inner text out, strips
the fence's indentation, parses it with **Obsidian's own worker** (`metadataCache.computeMetadataAsync`), recurses into
listed blocks inside it, and maps every position back into the note. The inner text goes over behind one extra line
break, so a block opening on `---` is never read as frontmatter. Only `code` SECTIONS are looked at, which means
top-level fences: Obsidian lists a fence inside a list item or quote as part of that block. That is a stated limit, not a bug.

**The references are added to the `CachedMetadata` object Obsidian holds, and to nothing else.** That is the one
place every consumer already reads — `resolveLinks`, `iterateAllRefs` (core `getBacklinksForFile`, the rename
updater), `getFileCache` — so a `getCache` patch would not do: `iterateAllRefs` reads `metadataCache[hash]` directly.
It is safe only because `saveMetaCache` deep-copies the entry for IndexedDB BEFORE Obsidian fires `changed`, which is
where this module starts; never call `saveMetaCache` here, or the links outlive the module. Nothing of the plugin's own
is put on the entry (no marker field): `getCodeBlockReferences` on the API says which references came from a block.
`CodeBlockLinksComponent` remembers what it added per entry (`WeakMap`, keyed by the object, because notes with the
same content share one) and takes exactly that out again on unload and whenever the language list changes.

The worker parse lands after Obsidian has announced the note, so after an entry gains or loses references the
component queues the note for link resolution AGAIN and re-fires `changed` with the same entry: that is what reaches
`resolvedLinks`, the graph, and every index that reads the cache on `changed`, this plugin's own `backlinks` included.
Its own handler recognizes an entry it has handled and ignores the re-fire. At startup it reads only the notes whose
cache lists a `code` section, after `ensureMetadataCacheReady`, and skips a note whose file stat is ahead of its entry,
since that note's own `changed` is coming.

`code-block-links.cross-platform.integration.test.ts` pins the whole contract in a real Obsidian, including a rename
rewriting the link INSIDE the block through Obsidian's own updater. The module defaults **on** because with an empty
list it reads nothing, and a plugin registering a language should not have to send its user here first.

## The `tags` module: two sources kept apart, nested tags answered by prefix

`TagIndex` (`src/modules/tags/tag-index.ts`) maps each tag to the notes carrying it, once per SOURCE: the body
(`CachedMetadata.tags`) and the `tags` property, read through Obsidian's own `parseFrontMatterTags` so the merge is
exactly `getAllTags`. Kept apart because `getAllTags` loses which one a note used, and the API's `source` option asks for
it. Keys are the tag lower-cased with no `#`, since Obsidian folds tag case. **A query for `a` answers `a/b` too by
default**, because that is what Obsidian's own `tag:#a` search does; `shouldIncludeNestedTags: false` is
the exact tag. The nested match walks the distinct tags per query, `key === tag || key.startsWith(tag + '/')`, rather
than keeping a prefix map in step: a vault holds thousands of tags at most, and that walk is cheaper than maintaining a
second structure on every `changed`.

Unlike `LinkTextIndex`, the index is the component's own (`TagIndexComponent.tagIndex`): nothing subscribes to it, so
nothing needs it to outlive the module. The component is the `link-texts` build shape: listeners first, then a batched
pass over `getFileCache` once `ensureMetadataCacheReady` resolves, then `metadataCache` `changed`. **A rename CARRIES a
note's entry to its new path rather than re-reading the cache there**, because tags depend on text alone and the test
mocks do not move the cache with the file; a note renamed to a non-markdown extension or into the plugin's own data
folder is dropped, and a file renamed TO `.md` is picked up by the `changed` Obsidian fires after parsing it. Nothing is
persisted. `tags.cross-platform.integration.test.ts` compares every answer with a full scan of the metadata cache after
an edit, a rename and a delete. Off by default, like the other opt-in modules.

## The `block-metadata` module: a fence describes the section above it, read from text, never written back

`block-metadata-parser.ts` reads fenced code blocks of the fixed language `advanced-metadata-cache` from the `code`
SECTIONS of a note's cache, so only top-level fences count, as for `code-block-links` (whose `findFencedCodeBlocks` it
reuses). The content goes through Obsidian's own `parseYaml`, then a JSON copy, so a date is a string as in frontmatter
and nothing handed out shares an object with the index. A fence whose YAML throws or is not a mapping is LISTED, with
`properties: null` and the reason, never dropped.

**The target is the nearest preceding section that is not itself a metadata fence.** That makes a fence right under a
heading describe that heading with no block id, and it is the one rule that survives a heading sort, a section move and
`Advanced Note Composer`'s merge and split, which all carry a heading's lines along. Two fences in a row share a target;
a fence after nothing but the frontmatter has `target: null`. The target's `^block-id` is reported, never required.
The alternatives were weighed and rejected: the block after the fence detaches on every insert above it, the enclosing
section cannot describe a paragraph, an id inside the YAML makes the common case need an id, and a short alias language
risks claiming a language another plugin renders.

`BlockMetadataIndex` is owned by the plugin, like `LinkTextIndex`, because `onBlockMetadataChanged` subscriptions must
outlive the module; `BlockMetadataComponent` builds it (only notes whose cache lists a `code` section are read) and
clears it at both edges, notifying `null`. `changed` hands over the text, so an edit reads nothing; `setPath` notifies
only when the note's fences really changed. Nothing is persisted. Off by default. While on, the component registers its language with `CodeBlockLanguages`, so a `[[link]]` value is a real link through `code-block-links` (backlinks, graph, rename updates), which is what a heading's `related` and `links` fields need; with `code-block-links` off it is text, as in any code block.

**The fence renders as a folded, read-only properties panel in Reading view and Live Preview** (`block-metadata-panel.ts`,
styled in `src/styles/main.scss`); Source mode keeps the YAML, since Obsidian runs no code block processor there. A code
block processor is a core-global registration keyed by language, and registering a language that is still registered
throws. So the processor goes through `obsidian-lib`'s `PluginMarkdownCodeBlockProcessorRegistrar` with
`BlockMetadataComponent` as its `lifetimeOwner`: switching the module off removes it from Obsidian's language map, and
the fence is a plain code block again. Never register it through the plugin: it would outlive the module, and the next
switch-on would throw. The panel parses the fence's own `source` with `parseBlockMetadataProperties`, the reader the
index uses, rather than asking the index, which may not be built when Obsidian renders. The folded line is
`getBlockMetadataSummaryText`: with `blockMetadataSummaryPropertyNames` empty (the default) or none of its entries in
the fence, it names the properties; otherwise it shows the matching values (`created 2020-05-01 · +3 more`), as plain
text, so a press on it still only folds. The setting is read at each render, so its row re-renders the open Reading
views through `rerenderPreviews` with the language; Live Preview widgets pick it up at their next render. It never falls
back to the `headings` module's recorded times: a value shown in the panel is one written in the fence. Which values are links is
`block-metadata-links.ts`, a port of the function Obsidian 1.16's Properties panel runs for a `text` value and each list
pill (wikilink, markdown link, bare URL with no space, e-mail address; an embed is none), so the panel reads like note
properties: re-port it from `obsidian-unminified` rather than inventing a rule. Beyond that rule, `parseBlockMetadataValueParts` reads embeds and values holding several links the way `Frontmatter Markdown Links` renders properties (issue #15), with `obsidian-lib`'s `parseLinks`: the Obsidian rule decides only a value where `parseLinks` finds at most one link spanning all of it, because that rule reads `[[a]] and [[b]]` as ONE wikilink; an embed is a link to its target, and an external link whose scheme could run code stays text on both paths. `code-block-links` needs nothing for these: Obsidian's worker already finds every link and embed in the fence. A link to a note is an `a.internal-link`
whose own click handler calls `openLinkText`, because Reading view and Live Preview route link clicks differently; an
external one is an `a.external-link` opened with `window.open(href, '_blank')`, as the Properties panel does, with
propagation stopped so Reading view's own handler does not open it twice. A value that is wholly one valid `YYYY-MM-DD` date (discussion 12) gets the button Obsidian's `date` property widget shows (`lucide-link`, `Open daily note`), only while `internalPlugins.getEnabledPluginById('daily-notes')` answers, read at render and again at the click, which calls that plugin's own `getDailyNote` (it creates the note from the template) and opens it in `getLeaf(isModEvent)`, exactly as the widget does; a date with a time gets none, as a `datetime` property gets none. It is decided by the value's shape, like the links, not by the property's assigned type. A quoted markdown link to a note in the fence
reaches `resolvedLinks` through `code-block-links` like a wikilink; the desktop suite pins that. `block-metadata-panel.desktop.integration.test.ts` pins all three views and the off/on cycle.
**A panel comes back the way it was left, on the model of the core Properties panel.** Obsidian keeps a note's folds,
the Properties fold among them (the fold at line 0), in the vault's local storage, `<appId>-note-fold-<path>`, through
`app.foldManager` (read in the `obsidian-versions` `app.js`): per note, per device, kept across a restart and any YAML
edit, since it names a position rather than a content, and not moved on a rename. A `NoteFoldState`
(`src/note-fold-state.ts`, from `createOrdinalNoteFoldState`), owned by the component, does the same through `app.saveLocalStorage` under
`advanced-metadata-cache:block-metadata-unfolded-v1`: note path to the ORDINALS of the unfolded fences, the how-many-th
metadata fence of the note (`getFenceOrdinal` over `getSectionInfo`'s text, skipping a fence shown inside another code
block). Adding or removing a metadata fence above one shifts the ordinals, as an edit above a folded heading shifts
Obsidian's line-keyed folds: a stated limit. A fence with no section info (some embeds) is neither restored nor
recorded. Only unfolded fences are stored; rename carries (core does not), delete drops, switching the module off keeps
the state, and the next start prunes notes that no longer exist. The first version (discussion 6) kept the state in
memory keyed by the fence text, so it forgot the fold on a restart and on any YAML edit; that is why it was replaced.
The panel reads the state through `isOpen` and reports the `<details>` `toggle` through `onOpenChange`; the desktop
panel suite pins unfold, open another note, back, and a YAML edit plus a module off and on.
The summary's `mousedown` is cancelled (`keepFocusOnPress`): a `<summary>` is focusable, so a press on it took focus out
of the Live Preview editor, and on a phone that closes the on-screen keyboard. The `click` still folds and unfolds it.
`block-metadata-panel-focus.cross-platform.integration.test.ts` pins that the contenteditable keeps focus through an
open and a close, with a real touch tap on Android; it fails without the cancel.

**In the editor the fence highlights as YAML**, through `BlockMetadataSyntaxHighlightingComponent`, a child of
`BlockMetadataComponent` built on `obsidian-lib`'s `SyntaxHighlightingComponent`: it defines the language in the
CodeMirror 5 mode registry as the `yaml` mode, which is what Obsidian's editor resolves a fence's language through, and
removes it when the module goes off. No Prism grammar is registered, because no view shows the raw fence through Prism:
Reading view and Live Preview render the panel. The panel suite pins the YAML token classes in Source mode and their
absence with the module off.

**`Add heading property` writes the fence from the EDITOR's text, never the cache** (issue #16), because the cache may be
behind what was just typed. `planAddHeadingProperty` (`heading-property.ts`) takes the nearest ATX heading at or above
the cursor, outside the frontmatter and fenced code, and the first metadata fence under it with only blank lines between
(the fence `findBlockMetadata` reads as that heading's; fences recognized as the parser does, top-level only). It reuses
an empty last line of that fence, else inserts one before the closing fence; with no fence it inserts heading, blank
line, fence, empty line, fence, plus a blank line before text that followed the heading. `AddHeadingPropertyCommandHandler`
is registered by `BlockMetadataComponent` with itself as `lifetimeOwner`. The suggest it opens, `HeadingPropertySuggest`,
is `obsidian-lib`'s `CommandEditorSuggest`, registered by the PLUGIN, since an editor suggest cannot be taken back; it
has no text trigger (D1 of the task: nothing opens while typing in a fence), so only the command opens it and it is
inert with the module off. Names come from `metadataCache.getAllPropertyInfos()` and values from
`getFrontmatterPropertyValuesForKey`, ranked by Obsidian's `prepareFuzzySearch` and `sortSearchResults` with ties by
occurrences; fence-only names are not offered, because the index has no vault-wide name list. Choosing a name writes
`name:` and a space, or `name:` and an indented `-` item for a `multitext`/`tags`/`aliases` type (assigned type first), and reopens the
suggest for values. `formatYamlValue` writes a value plain only when `parseYaml` reads it back as the same text, number or
boolean, and through `stringifyYaml` otherwise. The mock `prepareFuzzySearch` scores differently from Obsidian, so a unit
test must not pin the order of two fuzzy matches. `add-heading-property.desktop.integration.test.ts` drives the whole
flow with trusted key presses in Live Preview.

**Bases formula functions read the index, and are the plugin's, not the module's** (discussion 19). `block-metadata-formula-functions.ts` builds `file.blockMetadata()`, `file.blockProperty(name)` and `file.hasBlockProperty(name, value?)` with `obsidian-lib`'s `createFormulaFunction`, as `FileValue` instance functions; the receiver names its note through `FileValue.toString()`, the public path. Obsidian's registry (`registerInstanceFunc`) is emptied only by the owning PLUGIN's unload and `obsidian-lib` offers no unregister, so the plugin registers them for its whole life and they answer `null` while the module is off, through the API's `getBlockMetadata`. No name collides with Obsidian 1.16's core functions; `removeForType` deletes by name, so a later plugin registering the same name loses its function when this one unloads. Bases keeps each row's formula results (`cachedFormulaOutputs` per entry) until its note is scanned again, and scans only while the view is SHOWN. An edit needs nothing: Bases' queue scans the note after the `changed` that updated the index. A whole-index change (build end, module off) changes answers with no note event, so the plugin's `onChange(null)` listener runs `refreshOpenBases` (`open-bases-refresh.ts`), which clears an open `bases` leaf's internal `controller.queryState` and calls `update()`, shape-checked. A base embedded in a note is not reached: a stated limit. `block-metadata-formula-functions.cross-platform.integration.test.ts` pins all of it, and its off phase fails without the refresh; it reveals the base's tab first, because a background base never re-scans.

## The `external-links` module: text extraction through the shared reader

Obsidian's metadata cache lists no external link at all: the worker leaves `[x](https://...)` out of `links`, and a
bare URL is never parsed. So `external-links.ts` reads the TEXT, and is the only definition of what counts: every
`http(s)://` URL, bare, in a markdown link, in `<...>`, and in the frontmatter (that is how a URL property counts, with a
position, and `isInFrontmatter` says so), except inside a fenced code block or an inline code span, which it finds
itself rather than from `sections`, so a cache entry that is behind the text cannot shift what is excluded. A trailing
sentence mark and an unbalanced `)` are trimmed; balanced parentheses stay (`Foo_(bar)`). Fences inside a list item or
a quote are not recognized, a stated limit, as is `%%comment%%`, which still counts.

**Normalization is a decision, not a convenience**: `http` and `https` are one, the host is lowered and loses
`www.` and a trailing dot, user info, the fragment and a trailing `/` of the path go; the port (when not the default), the
query string and the path's case stay, because a query often names a different page. Only `http` and `https` are indexed.
Lookups go through the same `parseExternalUrl` / `normalizeHost`, so a caller may pass a URL or a host in any of those
forms, and a URL without a scheme is read as `https`.

The reads, stat checks, rename moves and deletes are `@mnaoumov/obsidian-lib`'s `IncrementalFileIndexComponent` (the
`files` child), with `shouldAwaitMetadataChange` for Markdown: a `modify` drops the note's record and the `changed` that
follows hands over the text, so an edit is never read twice, and between the two the note's links are ABSENT from every
answer. The test mocks parse BEFORE they fire `modify`, the reverse of Obsidian, so the component test triggers that
`changed` by hand. `shouldMoveRecordsOnRename` is on because links and their positions depend on the text alone. Its
`load` restores versioned per-note records from device-local IndexedDB through `PluginIndexStorage` / `LocalIndexStorage`.
Each record holds the links, their positions, and the `mtime` / `size` observed by the reader. Matching stats reuse the
record; a changed, missing or malformed record makes the reader scan that note again, after `ensureMetadataCacheReady`
so it does not compete with Obsidian's own startup parse. Empty link lists are saved too. The reader saves on its
non-resetting 5 s debounce and on unload, only after reconciliation completes; cleanup awaits its flush before closing
the store. `EXTERNAL_LINKS_VERSION` controls both the schema and the `external-links-cache-v1` store identity: bump it
whenever extraction or normalization changes. No external-link cache is synced or written into the vault.

`external-links-build.real-vault.integration.test.ts` compares a cold build with reopening the local checkpoint in a
new module lifetime. One desktop run on 2026-11-03, Obsidian 1.15.0, visible window, one-processor bulk budget under
concurrent machine load: 34,587 indexed notes, 52,072 links. Every note was read once before timing, so these are
OS-cache-warm costs: cold build 103.0 s (34,587 note reads), checkpoint flush 12.8 s, restore 7.7 s (ZERO note reads),
with all 52,072 links preserved. Restore was about 13.4 times faster, so the checkpoint is retained. These are one-run
desktop measurements under that budget, not cold-disk or Android numbers. The copied corpus also contained this
plugin's generated transport notes, which the index and the benchmark both exclude. Run just this comparison with
`AMC_REAL_VAULT_PATH` set and `npx vitest run src/modules/external-links/external-links-build.real-vault.integration.test.ts --project integration-tests:real-vault --maxWorkers 1`.

`ExternalLinkIndex` keeps the per-path links and, per normalized URL, the notes and each WRITTEN form's notes, so
`getExternalLinkUrls` can offer the form most notes write (ties to the first in code-unit order) for an autocomplete.
Host and subdomain queries walk the distinct hosts, as `TagIndex` walks tags. `getSimilarHosts` is an optimal string
alignment distance (a swap of neighbors is one edit), capped so a row whose minimum passes the bound stops early. The
UI (suggester, typo hints, a site-backlinks view) belongs to a consumer plugin, as for every other module. Off by default.

## The `html` module: shared candidates and runtime fragment validation

`HtmlIndexComponent` reuses the core `sections` cache and the library's `IncrementalFileIndexComponent` to scan missing or changed Markdown notes once for both diagnostic consumers. `html-ranges.ts` owns lexical candidates and original UTF-16 offsets; it never invokes a Markdown parser. Cached HTML blocks and their tag candidates are distinct overlapping range kinds. Missing, pending and not-built records answer `null`, completed empty records `[]`, and query results are detached.

`persisted-html.ts` validates per-note records; `HTML_VERSION` also names `html-cache-v1`, so extraction changes bump it. Stat-matching records restore without reading notes. The local storage writes only changed records and removals. The opt-in component owns readers, listeners, the checkpoint and `HtmlValidation`; unload clears candidates and flushes before closing storage.

`HtmlValidation` compares original inert-template elements to Obsidian's own `sanitizeHTMLToDom` output, ignoring attributes the sanitizer only adds. **That output must never reach the live document.** `sanitizeHTMLToDom` is `document.importNode(DOMPurify.sanitize(...), true)`, and the import makes every `<img src>` a real request: a vault sweep by `Consistent Attachments and Links` logged `net::ERR_FILE_NOT_FOUND` for each missing image. So `sanitizeInertly` makes `document.importNode` hand the inert fragment back unchanged for that one synchronous call, and the original is parsed in a document with no browsing context. The integration suite counts the images imported into the window's document. A broken `src` is a reference finding for the consumers (`Consistent Attachments and Links`, `Vault Caretaker`), not a markup diagnostic. A weak memo keyed by each immutable indexed record keeps repeated vault sweeps from revalidating unchanged notes; fragment checks are additionally shared by API version, namespace and fragment within a bounded module lifetime. Returned diagnostics and positions are detached. Unknown native HTML and removed/changed markup are separate findings. Custom names with a hyphen are not unknown solely by registration state; SVG/MathML and table/select elements receive parsing context. No validation result is persisted. Inline candidates and fragment context have explicit limits in `docs/html.md`; never advertise full inline Markdown parity or turn a candidate into an automatic destructive fix. The cross-platform oracle pins cached block positions, code exclusions and runtime sanitizer decisions.

## Public surface: the core call answers, the API offers everything else

`backlinks` and `names` **replace a core method** — `getBacklinksForFile`, `getLinkSuggestions` — keeping
Obsidian's own signature, so every consumer of core gets the faster answer and never learns the plugin is
installed. Everything a consumer asks for BEYOND that answer (the `Safe` and `Original` variants, a path
instead of a `TFile`, the reverse name lookup) goes through the `@mnaoumov/obsidian-lib` plugin registry, as
does everything `titles` and `headings` know: the API object is `PluginApiImpl`, and its contract and
version are in `src/plugin-api.ts`. The declaration goes through `getPluginApis()` rather than a hand
`publishPluginApi` call, because the `plugin-loaded` broadcast derives its `apiVersions` from that method
alone.

**Nothing of this plugin's own is ever hung on an Obsidian function or object.** Each patch's
`postPatchHandler` only records the method it replaced; it returns nothing, so the patched method is
Obsidian's signature and nothing more. (Before `2.0.0` the backlinks and names extras were grafted onto
it as well; the "Removed in 2.0.0" table in `docs/api.md` maps each to its API member.) The `Original` members
are answered from that recorded field (`getBacklinksForFileOriginal`, `getLinkSuggestionsOriginal`). `PluginApiImpl` finds the module components through `ModulesComponent.getModuleComponent`
per call, because a module switched off and on again is a fresh component; a module that is off answers
`null` from every member backed by it, while the `Original` members fall back to core, which is then the
original.
The same API also RECEIVES: `migrateSettings` (contract `1.1.0`) is `@mnaoumov/obsidian-lib`'s
`SettingsMigrationApi` envelope, through which a plugin that used to own a title property hands it over.
`api.d.ts` restates that envelope instead of importing it, and `PluginApiImpl` `implements` the library's
interface too, so the restatement can only drift into a compile error. The merge is additive and
case-insensitive, because a proposal that replaced the list would take `title` away from a user who had it.

**The API is declared in the single root `api.d.ts`**, which is the file a consumer reads, and
`src/plugin-api.ts` re-exports `AdvancedMetadataCacheApi` from it rather than re-declaring it, so there
is one declaration of each and nothing to drift. The file **imports from `obsidian` and nothing else**
— that is what makes it copyable by a plugin which has never heard of `@mnaoumov/obsidian-lib`, and it is
the property to protect when adding a member. `CustomArrayDict` and `LinkSuggestion` are inlined there
rather than imported from `@obsidian-typings/obsidian-public-latest` for exactly that reason; the file
records which typings version they were copied from, and the trade behind the copy.

**The contract lives in the root `api-contract.ts`**, beside `api.d.ts`, and is copyable on slightly
weaker terms: it imports from `obsidian`, `./api.d.ts`, `@mnaoumov/typescript-lib` (the schema
builders, `TypedApiContract` and the guard builders, in its `api-contract` and `type-guards` entry
points) and `@mnaoumov/obsidian-lib` (the file guards, in its `file-system` entry point), so a consumer
copying it needs those two packages. The file is the constant plus the guards only this API has; nothing
generic is restated in it. `src/plugin-api.ts` publishes that same constant, and assigning it to
`ApiContract` there is what checks it is a schema the registry accepts. Every method has both an
`input` and an `output` schema; `defineApiContract<AdvancedMetadataCacheApi>` refuses a missing,
extra or one-sided entry. It is not `api.ts` because TypeScript would resolve `./api.d.ts` to that
file's own declarations.

A new module that makes a core method faster replaces it with Obsidian's signature intact; anything it
offers beyond that answer is a new API member, added under a minor contract bump.

## Invariant: a self-link is never indexed as a re-resolution source

`BacklinkCacheComponent.refreshBacklinks` records a self-link as a **backlink** (so the panel shows it)
but deliberately skips adding it to `resolvedBasenameMap`.

`resolvedBasenameMap` answers "when a file with this basename changes, which notes must be re-resolved?".
Including the changed note itself is vacuous — whatever produced the change already resolved it — and it
is actively harmful here, because this plugin **replaces** `metadataCache.updateRelatedLinks` rather than
calling through. A self-entry makes that replacement queue the note for re-resolution in response to its
own change, which fires `changed`, which refreshes its backlinks, which queues it again. That feedback
cycle is `Backlink Cache` issue #17: a note with 72 self-links stalled the editor for 20-30 seconds. Each
pass is linear in the self-link count, so the cost is the number of passes, not a quadratic per pass.

This is the **one deliberate departure** from the original Obsidian algorithm. The differential-parity
oracle in `src/modules/backlinks/backlink-cache-component.test.ts` models the original faithfully, and
the original *would* queue the note; a dedicated test in that suite pins the divergence so the parity
claim stays honest. Queuing strictly less is safe.

Before changing anything in this area, read that parity suite — its cases encode which behaviors are
guaranteed to match Obsidian exactly.

## Unresolved backlinks: indexed by link path, resolved when asked

`getUnresolvedBacklinks` reads `linkPathReferencesMap`, which holds EVERY reference of every note, resolved or not, by
its link path (subpath dropped, lower-cased, a trailing `.md` dropped: `getLinkPathKey`). Whether a reference is
unresolved is decided per query with `extractReferenceFile`, never stored. That is deliberate: creating, deleting or
renaming a TARGET changes whether a link resolves without any event on the note holding it, and this module re-reads a
note only on its own events (`updateRelatedLinks` only queues link resolution). An index of the unresolved links alone
would have gone stale on each of those. The key is not `unresolvedBasenameMap`'s basename, because `[[a/Foo]]` and
`[[b/Foo]]` name different future notes. Until the initial walk has finished (`isBuilt`), the answer is read from the
notes Obsidian's own `unresolvedLinks` names, so a caller at startup is never handed a half-filled index.

## Invariant: a backlink refresh never saves the editor

`BacklinkCacheComponent.refreshBacklinks` reads `metadataCache.getFileCache`, the cache Obsidian already
holds, and is synchronous. It must not go back to `getCacheSafe`: that saves any dirty open view of the
note first, and every refresh runs on an automatic trigger (`modify`, `changed`, a backlinks-pane
recompute), so it forced a save of whatever the user or another plugin had just put into the editor.
It also dropped the note's entries and then awaited, so a reader in that window saw backlinks missing.

The build itself ends with one `refreshBacklinkPanels()` whatever `shouldAutomaticallyRefreshBacklinkPanels` says
(issue #18): the patch is installed BEFORE the walk, so every panel drawn at startup holds core's answer or a
half-filled index's, and that setting only follows later edits. An aborted walk refreshes nothing.

A `modify` refresh may read the pre-edit cache; the `changed` Obsidian fires after re-parsing queues the
note again and fixes it. That is why the listeners are registered before the initial walk, which also
waits for `ensureMetadataCacheReady`. `refresh-does-not-save-editor.desktop.integration.test.ts` pins
both halves in a real Obsidian and fails on the old code.

## Invariant: the canvas entry lives in memory only

`CanvasComponent` answers `getCache()` for a canvas from its own map, through
`MetadataCacheGetCachePatchComponent`, and must never `saveFileCache` / `saveMetaCache` it. Obsidian keeps
a canvas's persisted hash empty. A real hash there makes core `iterateAllRefs` count each canvas reference
twice, once from the cache and once from the canvas link updater. It also hands `Advanced Canvas`, which keys
its full entry on that same content hash, a links-only entry with no `frontmatter`. It reuses that entry until
the vault cache is rebuilt (`Backlink Cache` issue #15). Versions up to `2.0.1` did persist it, so
`removeLegacyPersistedEntry` drops that exact `{ frontmatterLinks }` shape when it finds it and recomputes the
file. The patch returns a non-empty answer from below it unchanged, so the result is the same whichever of the
two patches was installed first.

**Until the plugin has parsed the canvas, the patch hands on Obsidian's own `{}`, never `null`.** Core `resolveLinks`
returns at once for a file whose `getCache` is `null`, and Obsidian's canvas index queues a canvas for resolution only
once per parse. Up to 2.20.1 the patch answered `null` in that window, so whenever Obsidian's parse ended first the
canvas had no `resolvedLinks` until it was modified. It showed only as an intermittent 60 s timeout of the suite below.
The same holds for any `getCache` patch added later: never answer `null` where core answers an object.

`canvas-cache.desktop.integration.test.ts` asserts the persisted hash stays empty, and that a canvas not parsed yet
still resolves. Both fail on the old code.

**The backlink index reads a canvas from that entry directly, never through `getCache`** (issue #17). `getCache`
may answer another plugin's canvas entry, and `Advanced Canvas`'s (its `Metadata compatibility` option, on by
default) gives every text-node link `position.start.offset` 0, telling them apart only by `position.nodeId`.
`getReferences` drops a reference at the same start offset as the one before it, so through that entry the index
kept only the canvas's first link, and those references carry no `node` for the Backlinks pane to show either.
`BacklinkCacheComponent.getCanvasCache` reads `CanvasComponent.getCache` for `refreshBacklinks` and for the pre-build
`getUnresolvedBacklinks` path. `canvas-foreign-cache-entry.desktop.integration.test.ts` serves an entry of that shape
without loading the third-party plugin, and its second target came back with no backlinks on the old code.

## Persistence boundaries

`src/persistence/` separates derived caches from authoritative state. `LocalIndexStorage` stores property/path, unlinked-mention/note, external-link/note and HTML-range/note records in vault-scoped IndexedDB, committing only changed records and removals. **A save never looks at a record that did not change**: `IndexStorage.writeChanges` takes the changed records and a `removed` list, and each module knows its own. `html`, `external-links` and `unlinked-mentions` mark a path in `UnsavedRecords` (`unsaved-records.ts`) from their file index's `onSet` and `onRemove`, which name every change, so the library's `save` needs no delta of its own; a record scanned again with the same result is not written. `PropertyValueIndex` marks the property and path pair inside `PropertyValues.set` and `delete`, the only two places a value changes. `unlinked-mentions` writes its clean keys, one record holding every name, only when `cleanKeysRevision` moved. A failed write marks its paths again. `write` clears and replaces the whole store in one transaction, for a legacy import. Before this each save stringified, parsed and compared every record, which blocked a 39,000-note vault for up to 17 s (2.20.0). `local-save-blocking.desktop-performance.integration.test.ts` bounds it: over 35,000 records, saving one changed note blocks for 5 ms at most, against 61 to 436 ms before (2026-12-26). `PluginIndexStorage` serializes deferred opening, migration, writes and closing. Async completions check the owning lifetime, so unloading cannot reopen a store or repopulate a cleared index. Legacy JSON files are removed only after durable replacement and a local migration marker; malformed sources stay intact. File-backed interchange storage remains an injectable test boundary; the plugin always supplies `PluginIndexStorage`.

Heading snapshots use one shared register per writer/path. `mergeHeadingNotes` uses the existing matcher, minimum created and maximum modified/seen; `SharedHeadingStorage` uses explicit create/delete incarnation boundaries. Never infer a deletion from omission in a stale snapshot, or from a missing file at startup: sync can deliver journals before notes. Missing notes retain dormant history, resumed on a later create. Legacy observations occupy separate epoch-zero records, so they cannot overwrite live observations or resurrect a deleted incarnation. Rename explicitly retires the source and carries its history to the destination. Lifecycle ordering inherits wall-clock skew, and edits made while tracking is off retain the matcher's original uncertainty.

**A heading save never queues a copy of the index.** `HeadingTimesIndex.save` keeps at most one write in flight and one waiting; a newer request replaces the waiting one, which holds only references to the notes changed since the last completed save (notes are replaced, never changed in place), captured synchronously so unload-then-clear still saves. The storage gets that delta through `IndexStorage.writeChanges`, and `synchronize` (coalesced the same way) reads through `readChanges` only the paths whose records' `changedAt`/`resetAt` moved, or `null` when none did. Before this, every 5 s save built `JSON.stringify` of the whole index and queued it behind a commit slower than the debounce: on a 39,000-note vault 13 copies of a 31.5 MB string sat under the `LocalDataStore` Web Lock and the renderer ran out of memory. `SharedDataStore.entries()` clones every record, so `SharedHeadingStorage.readChanges` calls it only when the store cannot say what changed: it answers `null` while `shared.revision` stands still, else reads `changedKeys(lastRevision)` through `get`, plus the OTHER records of each changed path (a path is merged from every writer's record, so `keysByPath` must stay complete), and falls back to `entries()` on `null`, after the library rebuilt its replica. `heading-synchronize-allocation.desktop-performance.integration.test.ts` bounds it with V8's sampling heap profiler: over 35,000 notes in a compacted store, one synchronize with no change went from 43 MB to 1.6 MB, and one with a changed note from 50 MB to 8 MB (2026-12-24). It compacts first because the library still parses every journal segment again on each synchronize, 76 MB a round while the whole store sits in the journal. `heading-store-blocking.desktop-performance.integration.test.ts` bounds how long a save blocks the main thread: on `obsidian-lib` 15.1.0, with 35,000 notes of 5 headings, one changed note blocks for 28 ms at most (2026-12-24).

**Loading the heading index never holds the main thread for the whole store.** `HeadingTimesIndex.load` takes the merged notes as objects from `IndexStorage.readNotes`, which `SharedHeadingStorage` builds with `entriesInTimeSlices` and `forEachInTimeSlices` (`@mnaoumov/obsidian-lib/data-stores/time-slices`); `read()`, the JSON of the same notes, is for a storage without `readNotes` and for tests, and must not come back into the start-up path, because `JSON.stringify` and `JSON.parse` of the whole index are each one block. `readNotes` takes `shared.revision` BEFORE it copies the records, so a change that lands between two slices is read by the next `readChanges` instead of missed. The same suite bounds `load()` at 200 ms: over 35,000 notes the longest task went from 487 ms to under 50 ms, with the load still taking 1.2 to 1.6 s (2026-12-31, `obsidian-lib` 15.3.0). It measures with a `PerformanceObserver` for the `longtask` entry type, which reports only tasks of 50 ms or more, so a printed 0 means "none that long". A probe that posts messages to itself without a pause starves the test's own CDP connection on a loaded machine.

Property names use minimum registers as a grow-only set. Shared state synchronizes after relevant metadata transport changes (debounced, ignoring `have.md`), every 30 seconds, and on focus; listeners and connections belong to the module lifetime. Each writer appends to one growing journal segment (`@mnaoumov/obsidian-lib` 11), so a save rewrites a file rather than creating one; compaction is the only step left that creates and removes files, and it runs after every 720 writes (`COMPACT_AFTER_WRITES`), one per hour of continuous editing at the 5 s save cadence. That cadence holds only because `HeadingTimesIndex.synchronize` never saves: each journal write this device makes is a transport change that requests a synchronize 1 s later, so a synchronize that saved a dirty index first wrote every edit about 1 s after the previous write and reached compaction in about 12 minutes. Instead a path recorded, renamed or deleted after the last completed save began is left out of the merge's adopt, resurrect and retire steps, since the shared state cannot know it yet. `heading-journal-segments.desktop.integration.test.ts` counts the saves over a 15 s burst of edits. The properties module's synchronize only imports registered names and saves only when a name is new, so it has no such loop. It reads the names store alone, through `SharedPropertyStorage.readChanges` (`names.revision`, then `changedKeys`), never the local value cache: over 35,000 notes with 3 indexed properties, one synchronize allocated about 116 MB with or without a new name while it called `read()`, against about 0.6 MB with none and 1.3 MB with one (2026-12-26). `property-synchronize-allocation.desktop-performance.integration.test.ts` bounds it. **A performance suite that seeds a module's saved cache must switch that module off first and check the cache is still full after measuring**: with the module on, its rebuild drops the values of notes that are not in the vault and saves, and this suite then passed on the unfixed code at 0.2 MB a round. The plugin's own Markdown transport is excluded from its heading tracking and unlinked-mention answers, preventing feedback writes and matches in generated data. See `docs/storage.md` for the user-facing sync and recovery contract.

**Both shared stores open through `PluginDataSync` (`plugin-data-sync.ts`), owned by the plugin, and a device that never turns sync on creates no folder.** It keeps this device's consent and the discovery anchor in its own IndexedDB store (`plugin-data-sync-v1`), never in `data.json`: a synced setting must not enroll a new device, and a different anchor is a different store. `SharedDataStore` makes no adapter call while disabled, so the state lives in the local replica until the switch goes on. An upgraded device starts on only when the `headings` module is on and `Plugin data/advanced-metadata-cache/heading-observations-v1` already exists: property names are rebuilt by their consumers and by the date-property scan, heading times are not. The anchor is fixed at first enable: `Plugin data` when the vault already holds this plugin's history there, else `@Plugin sync data (DO NOT REMOVE)`, the folder the author's other plugins share. **The `pluginDataFolder` setting moves nothing by itself**: the settings tab's **Move** calls `relocate`, which records the target locally first and relocates every open store through the library's anchored protocol; a store opened later follows the recorded target. Never open a shared store with any other `folder`, or relocate by changing the anchor, because the anchor is where every device discovers the moves.

`isPluginDataPath` is a free function read by a dozen indexes, so the plugin installs `PluginDataSync.isPluginDataPath` into it on load and restores the two known folders on unload (`setPluginDataPathMatcher`), instead of threading the owner through every component. Its answer covers the anchor, every folder a move used, the target, the legacy and default folders, and the folder the synced setting names (where another device may already have moved the store). `PluginDataFolderExclusionComponent` adds those folders to Excluded files only while this device syncs, writes the shared folder's top-level README only when there is none (another plugin may own it), keeps its own `advanced-metadata-cache/README.md` current, and gives up its entry on disable only once no other plugin's subfolder is left there.

**Read a freeze trail of `Advanced Debug Mode` with two limits in mind.** Each segment names only the HEAVIEST stack per plugin, so ending one cost makes the next one appear: on 2.20.0 the property synchronize hid most of the others, and a stack that is new in the trail is not proof of a new regression. A `getFileCache` walk made by another plugin is charged to this one, because its `getCache` patches are the nearest plugin frame, so look below `getFileCache` for the caller. In the owner's vault on 2.20.1 (107 h to 2026-12-31) the property synchronize fell from about 1,006 s in 39 h to 10 s, and other plugins' `getFileCache` walks were 1,796 s of this plugin's 2,875 s.
