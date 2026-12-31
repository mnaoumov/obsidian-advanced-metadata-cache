# Canvas entries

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
