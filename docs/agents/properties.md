# The `properties` module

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
since other notes carry it too), on a settings change that touched `datePropertyNames`, and on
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
