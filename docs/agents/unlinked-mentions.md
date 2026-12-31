# The `unlinked-mentions` module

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
