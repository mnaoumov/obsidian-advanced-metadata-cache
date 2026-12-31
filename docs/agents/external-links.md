# The `external-links` module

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
