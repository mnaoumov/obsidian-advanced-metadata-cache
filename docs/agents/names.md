# The `names` module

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
