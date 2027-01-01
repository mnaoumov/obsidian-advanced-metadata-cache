# The `headings` module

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
is stamped, unless the path still has a record (see below). There is deliberately no vault walk: a vault walk would only produce baselines.

`HeadingTimesIndex` is owned by the plugin (the published API reads it for the plugin's whole life, the
same reason as `TitleIndex`) and persisted through per-device shared observation journals in the plugin data
folder (see "Persistence boundaries" in [persistence.md](persistence.md)), with device-local IndexedDB replicas. `HeadingTimesComponent` loads it on layout
ready, then catches up on tracked notes whose `mtime` moved while nothing watched, stamping them with
that `mtime`; it re-checks the `mtime` after each read so a `changed` that landed meanwhile wins. It
saves on a non-resetting 5 s debounce and once more on unload, and clears memory at both edges.

**A change that arrives while the saved index loads is held back, not recorded.** The component listens before
`HeadingTimesIndex.load` ends, and on a large store the load takes 1 to 2 s. A parse recorded in that time has no
previous record, so every heading would start over with no times, and the next save would write that over the saved
ones. So `record`, `delete`, `deleteSubtree`, `rename`, `renameSubtree` and `trackCreated` go through `defer` while a
load runs, and are applied in the order they arrived once the saved notes are in: an edit made meanwhile continues the
saved record and stamps `modified`, and a note deleted and created anew gets none of the old history. **A new method
that changes a note's records has to call `defer` too.** Until the load ends the index holds nothing, `save` and
`synchronize` do nothing, and the component asks for a save afterwards when the index is dirty. An opened note waits
for the load to end: a tracked one is then the catch-up's, which waits for a metadata cache that matches the text,
while `getFileCache` answers the old headings, or `null`, for a note still queued or being parsed.
`HeadingAnchorsComponent` keeps its queue until `isLoading` is `false`, because it writes from the records. An unload
during the load calls `abandonLoad`, which saves the notes created meanwhile and leaves every other parse to the next
catch-up. `heading-times-load.desktop.integration.test.ts` holds the storage read open to force the overlap.

**A `create` at a path that still has a record resumes it.** Sync may deliver a journal before its note, and a delete or a
rename takes the record out of the index, so a record still there means that nobody saw the note go: `trackCreated` leaves
it alone, and the parse that follows continues it. There is no mark for such a note, because a mark set by the catch-up came
too late for a note delivered during the load or just after it, whose history was then retired on every device. The order
`create`, then `changed`, is Obsidian's; `obsidian-test-mocks` parses a note inside its `create`, so a component test
wraps the creation in `beforeParse`. `abandonLoad` has no records to look at. A note created meanwhile, with no delete or
rename of its path seen, is written there without `storage.reset`, so another device's history merges in, and with an
`mtime` of 0 until it is parsed, so the next catch-up reads it.

**After a failed load the changes stay held back, until a later load succeeds.** `PluginIndexStorage` remembers no
failure: when it gives up opening, or the read rejects, the next operation opens the store afresh, so a save after a
failed load can reach the saved notes. Such a save used to write every note opened or edited since with no times over its
saved history. So `isLoading` stays `true`, `save` and `synchronize` still do nothing, and the component loads again
instead of synchronizing (every 30 s, on focus, or after a journal arrives) while `hasLoadFailed` is `true`; the catch-up runs
after the load that succeeds. A store that never opens keeps every parse of the session in memory and shows no times,
and each attempt reports its error.

`seen` is a 2 s poll of the active editor (`visible-lines.ts`): a heading is seen when its own section
is inside the scrolled area at two consecutive polls. Polling rather than a CodeMirror extension keeps the
module's whole footprint inside its component, which is the module contract of `AGENTS.md`. A `seen` time moves
again only once it is `SEEN_RESOLUTION_IN_MILLISECONDS` (5 min) old: every change is a journal write into
the vault, and moving it at every poll wrote a journal file every few seconds while a note stayed open,
each one a vault event (issue #1). For the same reason the `backlinks` module never refreshes the panels for a
batch of plugin data paths alone. The integration
suite does not drive `seen`, because the window cannot be given focus reliably over the transport.

**`spent` is a grow-only counter per device, and it is written at the same resolution as `seen`** (discussion 13). The same poll, while the user gave input (`keydown`, `pointerdown`, `pointermove`, `wheel`, captured on the main window and every pop-out through `forEachWindow`) within `SPENT_IDLE_THRESHOLD_IN_MILLISECONDS` (3 min), adds the interval since the previous poll, capped at two poll intervals so a wake from sleep adds no hours, to the headings in the overlap of the two ranges, split by the visible lines each section holds (`HeadingTimesIndex.addSpent`), so a note's headings add up to its reading time. It is held in memory (`pendingSpent`, answered live by `getHeadingTimes`) and written into the records only when a note holds `SPENT_RESOLUTION_IN_MILLISECONDS` (5 min) of it, when the screen moves to another note, and before the unload save (`flushSpent`): writing at each poll would be a journal write every 5 s, the issue 1 trap. A record keeps `spent` as `{ <writer id>: ms }`, keyed by `IndexStorage.getWriterId` (the shared store's per-device UUID; `local` for a storage with no writers), and `mergeHeadingNotes` takes the MAXIMUM PER DEVICE: one number merged by max would drop every device but the busiest, and a sum would count a re-imported journal twice. The API answers the total. A pending time moves with a rename and is dropped with a delete, `trackCreated` of a new note and `clear`.

**A created time can be set by hand, and only earlier** (issue #9). `Set created time of the heading at the cursor` (`SetHeadingCreatedTimeCommandHandler`) is registered by `HeadingTimesComponent` with itself as `lifetimeOwner`, so it leaves the palette with the module. It works on the heading whose section holds the cursor (`findHeadingIndexAtLine`, last tracked heading on or above it), asks through `obsidian-lib`'s `prompt` for `YYYY-MM-DD[ HH:mm[:ss]]` in local time (`heading-created-time.ts`), or in the `headingCreatedTimeFormat` setting's `moment` format (discussion 10), read strictly with Obsidian's `moment` BESIDES the built-in forms and used for the prefill, placeholder and messages; the handler reads the setting at each run, and writes through `HeadingTimesIndex.setCreated`, which only fills a `null` or moves a time earlier (`canSetCreatedTime`): `mergeHeadingNotes` keeps the minimum `created`, so a later time would be undone by the next synchronize. The write marks the path changed like a parse, so a synchronize before the next save leaves it alone. The prefill is to the minute, so accepting it unchanged writes nothing rather than dropping the seconds. The note itself is written only when its properties already carry a `created` for that heading id (`readAnchoredCreatedTimes`): a written time wins at every parse, so the command rewrites that one value through `processFrontMatter`, keeping the entry's other keys, or the next parse would put the old time back. A heading of an opted-in note with no written time yet needs nothing: the anchors write copies the index's `created`. No API member: no consumer asked for one.

**Showing the times is a module of its own, `heading-times-display`**, on while both `isHeadingsModuleEnabled` and `shouldShowHeadingTimes` are (off by default, issue #7). `HeadingTimesDisplayComponent` only READS `HeadingTimesIndex`; it writes nothing into the note. Its Reading view post processor and its Live Preview editor extension are registered by the plugin, because neither registration can be taken back: the post processor asks `ModulesComponent` for the loaded component on each call, and the module fills the plugin-owned `ReconfigurableEditorExtensionComponent` on load and empties it on unload. Lines are found in the DOM on a 2 s interval, never kept in a list, because Reading view re-attaches scrolled-out sections without rendering them; each refresh rewrites only a line whose text changed, which keeps the user's fold. A rendered heading is matched to its times by text, nearest line first (`findHeadingTimes`), since Reading view keeps an unchanged section's stale line numbers. The line is labelled `observed` and dashed so it never reads as a block-metadata property. Its fold is remembered like a block metadata panel's (discussion 6): a `NoteFoldState` from `createTextNoteFoldState`, owned by the component, under `advanced-metadata-cache:heading-times-unfolded-v2`, note path to the HEADING IDS of the unfolded lines, carried on rename, dropped on delete, pruned on layout ready. The id is the record's `id` (`heading-ids.ts`), which `advanceHeadingTimes` carries through `matchHeadings` exactly like `created`, so the state survives `Advanced Note Composer`'s heading sorts, edits above the heading and a rename of the heading itself, and same-text headings keep separate states. A line takes its stored state only once it is matched to a heading that has an id, on render or on a later refresh, and a press before that records nothing. Its stated limit is a heading moved to another note, which is a new heading there. `created` is deliberately NOT the key: every heading of a first parse has `created: null`, headings of one paste share one time, and a hand-set created time would re-key it. The 2.12.0 state, keyed by text under `heading-times-unfolded-v1`, is migrated one note at a time on its first matched line (every heading of an unfolded text is unfolded, which is what 2.12.0 showed) and pruned with the rest.

**The id and `created` can be written into the note, opt-in only** (`heading-anchors.ts`, `heading-anchors-component.ts`), for notes in the `headingAnchorFolders` setting or carrying `advanced-metadata-cache.headings` in their properties. The id goes on the line AFTER the heading as a block id (`^charlie-delta`), never on the heading line: Obsidian resolves `[[note#text]]` against the whole heading text, so anything there breaks every heading link. `created` goes into the properties under `advanced-metadata-cache.headings.<id>.created` as local `YYYY-MM-DDTHH:mm:ss`; `modified` and `seen` are never written, because they change while the user types and looks. Reading an anchor is not opt-in: `readHeadingSnapshots` leaves the anchor line and the blank lines after it out of both hashes (so writing one stamps nothing as modified), `advanceHeadingTimes` pairs an anchored heading with the record of that id BEFORE `matchHeadings` and keeps the anchor as its id (a duplicate from a copy-paste is unusable and re-keyed on the next write), and a written `created` wins over the record's, so a hand correction sticks. `HeadingTimesIndex` remembers, in memory only and bounded, the `created` of headings that left a note, so a section pasted into another note with its anchor keeps it. `HeadingAnchorsComponent`, a child of `HeadingTimesComponent`, queues the note after each recorded parse and writes it when it is not open in a Source or Live Preview editor, or after 30 s without a change: first the anchor lines through `vault.process`, only while the text is still the recorded one, then the map through `processFrontMatter`. A note already up to date plans no write, which ends the `changed` cycle a write starts. A user block id under a heading (`^Custom`, not a heading id) is left alone and not adopted. `headingAnchorFolders` takes `@mnaoumov/obsidian-lib`'s `PathSettings` syntax, matched in `heading-anchor-paths.ts` with the list as the `excludePaths` opt-in set (so an invalid list matches nothing, and matching is case-insensitive); `/` alone is the whole vault and is answered before `PathSettings`, which matches nothing for it. Entries saved as plain folder names are converted once by `PluginSettingsComponent.onLoadRecord` (wildcard characters escaped), keyed on `headingAnchorPathSyntaxVersion`.

**A heading id is a readable word handle and a valid Obsidian block id** (`charlie-delta`, lowercase words joined by `-`), unique within its note, so a later opt-in can write it into the note as `^charlie-delta` with no re-keying. It is DERIVED, not random: the seed is the heading text and how many earlier headings of the note share it, stepping on while the handle is taken, so a note first tracked on two devices gets the same ids on both, and a record saved before ids existed (`parsePersistedHeadingTimes` accepts it) gets the same id on every read until the next save writes it. `mergeHeadingNotes` keeps this device's id, because the fold state it keys is this device's.
