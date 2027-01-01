# The `titles` module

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

**The API publishes the guesses apart from the titles** (`getCommonAliasNames`, contract `1.18.0`), for `Alias Quick Switcher`, whose search has a matcher of its own. The three rules for a guess stand in its documentation, because the matching stays with the consumer. `onTitlesChanged` tells what no vault event does: a setting changed what `TitleIndex` answers. `TitleSettingsWatcherComponent` compares `getSettingsKey()` after each `saveSettings` and `loadSettings`, and the plugin owns it, not the module, since the module's own toggle is such a change. A new setting that changes a title or a guess has to be part of that key. It always passes `null`: a change in one note is Obsidian's `changed` or `rename`, and is not repeated. A consumer's own `changed` listener can run before the one of `TitleIndexComponent`, which is registered anew each time the module is switched on, so the API calls `invalidateIfReread` before it answers: a memo read from another frontmatter object than the current one is dropped.

**Both searches run over the whole vault at each key press, so what is done per FILE decides their cost** (measured at
37000 files, 5400 of them people with four name patterns). Three things keep it low, and a change has to keep them:

- `TitleIndex.getTitleSources` answers with the same object while the settings read the same, and the titles' memo is
  keyed by that object. Cleaning the lists and building a key from them for each file was most of the old cost. The settings
  are compared value by value, since they can be edited in place.
- The match comes before everything else about a note: its aliases, its excluded state and what was already found about
  it are read only for a note the query matched.
- `createNameMatcher` (`name-matcher.ts`) remembers on each list of names the last query that matched nothing in it, and
  skips the list while that query is only being continued. That is sound because Obsidian's fuzzy search wants every
  letter of the query in the name, in order; the common aliases' integration suite pins it. The queries are compared in
  lower case, as Obsidian does: a capital `Σ` is `ς` at the end of a word and `σ` inside it, so `ΑΝΑΣ` misses a name that
  `ΑΝΑΣΤ` matches. Nothing has to invalidate
  it, because it hangs on the identity of the memoized list: so the memos must hand out the same array until the note or
  the settings change, never a copy, and never an array changed in place.

**A note whose frontmatter does not parse is REPORTED, never repaired.** Obsidian's worker keeps the block's `yaml`
section and drops `frontmatter` and `frontmatterPosition` when the YAML throws (a key written twice is the usual cause),
silently. The note then loses its titles AND its aliases everywhere, core Quick switcher included.
`TitleIndexComponent` owns an `UnparsedFrontmatterReporterComponent` that, while the module is on, looks at every note's
cache after `ensureMetadataCacheReady` and at each `changed`. It reads a note only when its first section is `yaml` and it
has no `frontmatter`, and re-parses that block with `parseYaml` to get the error. It then `console.warn`s once per note
and error. A console report was chosen over a `Notice` (a burst at startup on a vault with many such notes) and over an
API member (no consumer asked). The integration suite pins Obsidian's half: such a note has a `yaml` first section and no
`frontmatter`.
