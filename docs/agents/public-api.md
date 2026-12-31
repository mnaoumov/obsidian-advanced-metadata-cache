# The public API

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

## What a `getCache` patch may cost

Every `getFileCache` of every plugin runs through each `getCache` patch, and plugins walk the whole vault with it. So a
module that supplies metadata through `getCache` adds a `GetCachePatchComponent` (`src/get-cache-patch-component.ts`)
over its own map of entries, and never a `registerMethodPatch` of its own. That library helper builds a params object, a
closure and a bound function per call, which cost more than core's `getCache` itself. The component is a raw function
patch that looks the path up in the map: it never resolves the path to a file, and never parses its extension.

Measured on 2026-12-31 in real Obsidian over 38,052 notes, best of 60 walks: 7 to 9 ms with the plugin off, 19.2 ms with
the two `registerMethodPatch` patches it had before (297 ns added per call), 8.5 to 10.9 ms now (37 to 68 ns added).
`get-cache-patch-overhead.desktop-performance.integration.test.ts` holds the bound, and fails on the old code.
