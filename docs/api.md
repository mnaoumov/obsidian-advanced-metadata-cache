# The `Advanced Metadata Cache` API

This is the reference for plugin developers: how to get the API handle, then what each member answers.

## Getting the API

This plugin makes two core calls faster for every plugin that makes them, and publishes an API, declared in [api.d.ts](../api.d.ts), for what core has no call for. The member-by-member reference is the rest of this note.

`app.metadataCache.getBacklinksForFile(file)` (the **Backlinks** module) and `app.metadataCache.getLinkSuggestions()` (the **Names** module) keep Obsidian's own signature and answer what Obsidian would, so there is nothing to do to use them.

Everything else (the safe, original and reverse-lookup variants of those two calls, titles, heading times, notes by property value or date, unlinked mentions, link texts, notes by tag, external links, HTML candidates and diagnostics, and the code block languages whose links count) is `AdvancedMetadataCacheApi`:

```ts
import { watchPluginApi } from '@mnaoumov/obsidian-lib/plugin/plugin-api';

import type { AdvancedMetadataCacheApi } from './api.d.ts';

import { ADVANCED_METADATA_CACHE_API_CONTRACT } from './api-contract.ts';

const apiRef = watchPluginApi<AdvancedMetadataCacheApi>({
  apiVersionRange: '^1.3',
  app: this.app,
  component: this,
  contract: ADVANCED_METADATA_CACHE_API_CONTRACT,
  pluginId: 'advanced-metadata-cache'
});

// `value` is always current and never stale: `null` while this plugin is not loaded, and non-`null`
// on its own once it is.
const api = apiRef.value;
if (api) {
  console.log(api.getTitles('Notes/Some note.md')); // ['The Real Name']
}
```

The handle comes from the `@mnaoumov/obsidian-lib` plugin registry; [Cross-plugin APIs](https://mnaoumov.dev/obsidian-lib/guides/cross-plugin-apis/) covers `watchPluginApi` and the registry from the library's side.

If you would rather not depend on `@mnaoumov/obsidian-lib` for the handle, the registry is a documented wire protocol you can read directly — see [Plugin API protocol](https://mnaoumov.dev/obsidian-lib/guides/plugin-api-protocol/).

## Where the API is declared

Everything this plugin offers another plugin is declared in one hand-written file, [api.d.ts](../api.d.ts) at the repository root. It imports from `obsidian` and nothing else, so you can copy it into your own code or reference it where it sits, with no build-time dependency on this repository.

Beside it, [api-contract.ts](../api-contract.ts) holds the published API's contract, `ADVANCED_METADATA_CACHE_API_CONTRACT`: for every method, a schema over its arguments and a schema over what it returns. It is the constant this plugin publishes with the API, so copy it next to `api.d.ts` and pass it as the `contract`, and both sides check the same definition. Its [Standard Schema](https://standardschema.dev) builders, contract types and guard builders come from [`@mnaoumov/typescript-lib`](https://github.com/mnaoumov/typescript-lib#api-contracts), and its file guards from [`@mnaoumov/obsidian-lib`](https://www.npmjs.com/package/@mnaoumov/obsidian-lib), so copying it means adding both packages to your dependencies (`npm install @mnaoumov/typescript-lib @mnaoumov/obsidian-lib`, `typescript-lib` `1.3.0` or later); `api.d.ts` alone needs nothing but `obsidian`. (It is not named `api.ts`: TypeScript would read `api.d.ts` as that file's own declarations.)

The contract version moves independently of the plugin's own, so ask for a range, and ask for the lowest version that has every member you call. Each section below says which version it arrived in.

## HTML candidates and diagnostics

Contract `1.15.0` adds the opt-in HTML index: `getHtmlRanges` and `getHtmlDiagnostics`, each with a `Safe` variant. It shares incremental, persisted source ranges and current-runtime sanitizer checks. See [HTML range index](./html.md) for return values, exact positions, namespace policy, costs and coverage limits.

## Non-Markdown metadata

Added in contract `1.14.0`:

```ts
const unregister = api.registerMetadataParser('txt');
this.register(unregister);
```

Omit the parser to use Obsidian's Markdown worker. A custom `MetadataParser` receives `{ file, content }` and returns `CachedMetadata | null`, synchronously or asynchronously. `content` is the unchanged original file text. Return `null` to decline that file. Extensions are exact and case-insensitive, with an optional leading dot; `md`, `canvas` and `base` are reserved. The most recent registration for an extension wins; removing it restores the previous registration, or the user's extension setting. Unregister is idempotent. Registrations are memory-only and survive the module being toggled, so register on load and unregister on unload.

The **Non-Markdown** module is on by default and supplies entries through core's `getCache` / `getFileCache` and metadata enumerators. Core backlink lookup, graph link resolution and Bases property reads therefore see the same metadata. No synthetic hash or metadata is persisted in core. Existing non-empty metadata from another owner wins. Processing waits for core startup, runs serially, and discards results superseded by edits, renames, registration changes or unload.

**A parser must return references in original-file coordinates.** Core's rename updater may write through those positions; transformed-document offsets would corrupt the source. Frontmatter link keys must describe actual Markdown frontmatter that core can rewrite. Do not invent editable frontmatter links for properties extracted from JSON or another representation. A parser for such a format should return only references core can safely rewrite; its own plugin remains responsible for format-specific property editing. Registering a parser does not register a view or change `getMarkdownFiles()`, and consumers that explicitly filter for Markdown remain Markdown-only.

[14 Non-Markdown](<../demo-vault/14 Non-Markdown.md>) demonstrates extension settings and explains the separate native canvas path.

## Backlinks

Added in contract `1.3.0`:

```ts
const fast = api.getBacklinksForFile(pathOrFile);
const safe = await api.getBacklinksForFileSafe(pathOrFile);
const original = api.getBacklinksForFileOriginal(file);
```

`getBacklinksForFile` reads straight from the cache and accepts a vault path as well as a `TFile`; it may be a moment behind a change Obsidian has not finished processing. `getBacklinksForFileSafe` waits for those changes first. Both answer **`null` while the Backlinks module is off** — call the core method then. `getBacklinksForFileOriginal` is Obsidian's own implementation, bypassing the cache, and always answers. [02 Fast, safe, and original backlinks](<../demo-vault/02 Fast, safe, and original backlinks.md>) runs all three side by side.

Added in contract `1.12.0`:

```ts
const unresolved = api.getUnresolvedBacklinks('Ideas/Draft');
const safeUnresolved = await api.getUnresolvedBacklinksSafe('Ideas/Draft');
```

`getUnresolvedBacklinks` answers *which notes link to a name no file answers to?*: the backlinks a note would have if it were created. The argument is the link path, the link as written without its `#` subpath, which is the key Obsidian records it under in `app.metadataCache.unresolvedLinks`. It is matched case-insensitively and with a trailing `.md` ignored, so `[[Draft]]`, `[[draft]]` and `[[Draft.md]]` answer together, while `[[Ideas/Draft]]` is a question of its own. The answer has the same shape as `getBacklinksForFile`'s, keyed by the linking note, and lists only the references that do not resolve right now: create the target and they drop out, delete it or rename it away and they come back. The `Safe` variant waits for pending changes first. Both answer **`null` while the Backlinks module is off**. The same demo note asks it about a note the vault does not have.

## Names

Added in contract `1.3.0`:

```ts
const fast = api.getLinkSuggestions();
const safe = await api.getLinkSuggestionsSafe();
const original = api.getLinkSuggestionsOriginal();

const paths = api.getPathsByName('Some Alias');
const safePaths = await api.getPathsByNameSafe('Some Alias');
```

`getPathsByName` answers "which notes are called this?" — matching a note's own name, any of its `aliases` or any of its [titles](<../demo-vault/06 Titles.md>), case-insensitively and with runs of whitespace collapsed, exactly as Obsidian resolves a wikilink. The answer is a **list** and is deliberately unranked: several notes may declare the same alias, and which one the user meant is a question about your context, not about the vault.

**The array `getLinkSuggestions()` answers with is Obsidian's own, entry for entry** — `getLinkSuggestionsOriginal()` is there so you can check. The single exception is the **Offer titles in the `[[` autocomplete** setting described in [06 Titles](<../demo-vault/06 Titles.md>): with it on, the title entries are *appended*, so Obsidian's array stays a strict prefix of what you get and the difference is exactly a suffix. It is off by default, so a consumer that has not been told otherwise can treat the two as identical.

**Use the `Safe` variants when you may be asked early.** The index is built once the metadata cache can answer; until then `getLinkSuggestions()` falls through to Obsidian's implementation and `getPathsByName` answers with nothing. `getLinkSuggestionsSafe()` / `getPathsByNameSafe()` wait for the build. All four answer **`null` while the Names module is off**; `getLinkSuggestionsOriginal` always answers. [05 Name index](<../demo-vault/05 Name index.md>) runs them.

## Removed in 2.0.0: the members on the core methods

Before `1.3.0` these calls were reached through members this plugin added to the patched core methods. `1.3.0` deprecated them and **2.0.0 removed them**, because nothing of this plugin's own belongs on an Obsidian function: the patched methods now keep Obsidian's own signature and carry nothing else. Each has a replacement on the API:

| Removed                                                     | Use instead                                  |
|-------------------------------------------------------------|----------------------------------------------|
| `app.metadataCache.getBacklinksForFile(path)`, with a path  | `api.getBacklinksForFile(path)`              |
| `app.metadataCache.getBacklinksForFile.safe(pathOrFile)`    | `api.getBacklinksForFileSafe(pathOrFile)`    |
| `app.metadataCache.getBacklinksForFile.originalFn(file)`    | `api.getBacklinksForFileOriginal(file)`      |
| `app.metadataCache.getLinkSuggestions.safe()`               | `api.getLinkSuggestionsSafe()`               |
| `app.metadataCache.getLinkSuggestions.originalFn()`         | `api.getLinkSuggestionsOriginal()`           |
| `app.metadataCache.getLinkSuggestions.getPathsByName(n)`    | `api.getPathsByName(n)`                      |
| `app.metadataCache.getLinkSuggestions.getPathsByNameSafe(n)`| `api.getPathsByNameSafe(n)`                  |

## Titles

`getTitlePropertyNames` and `getTitles` arrived in contract `1.0.0`:

```ts
console.log(api.getTitlePropertyNames()); // ['title']
console.log(api.getTitles('Notes/Some note.md')); // ['The Real Name']
```

Both answer **empty while the Titles module is off**, which is the same answer as "no property is configured" and is meant to be.

`getTitles` also returns the names the user's **name patterns** build from a note's name parts, after the title properties' values. With the pattern `lastName, firstName` and the frontmatter `lastName: {Kovalenko: [en], Коваленко: [uk, ru]}`, `firstName: {Helen: [en], Олена: [uk]}`, it answers `['Kovalenko Helen', 'Коваленко Олена']`, plus `Коваленко` alone for `ru`, which has no first name. The patterns themselves are not part of the API: a consumer reads the names, not how they were built. A pattern may include the note's file name (`distro, file.basename`), so a rename can change a note's titles: if you keep titles of your own, read them again on the vault's `rename` event as well as on `changed`.

The user's **common aliases** (`Alexander, Alex, Sasha`) are not part of either answer, nor of `getPathsByName`. They let a search guess at a person by a short name, and a guess is not a name of the note. A plugin with a search of its own can ask for them, since contract `1.18.0`:

```ts
console.log(api.getCommonAliasNames(app.vault.getMarkdownFiles()));
// [{ names: ['Kovalenko Alex', 'Kovalenko Sasha', 'Alex Kovalenko', 'Sasha Kovalenko'], path: 'People/Kovalenko Alexander.md' }]
```

It takes many notes at once, by path or as files, and lists only the ones that have such names; it is empty while the Titles module is off. Keep to three rules, as this plugin's own two searches do: offer at most **one** of these names per note, offer it **only when nothing written in the note matches as well**, and never treat one as a name of the note. Otherwise a search for a last name lists one person once per short form and pattern.

If you keep titles of your own, `onTitlesChanged`, also added in contract `1.18.0`, says when to read them all again:

```ts
const unsubscribe = api.onTitlesChanged(() => {
  // A setting changed: any note's titles and common alias names may be other ones.
});
```

It calls back synchronously when the user changes the title properties, the name patterns or the common aliases, or switches the Titles module on or off. It does **not** report a change in one note, which Obsidian's `changed` and `rename` already do. The subscription outlives the module being switched off and on, so subscribe once on load and call the returned function on unload. Ask for the range `^1.18`.

`getTitles` is synchronous and memoized on first use per note, so it is safe on a per-keystroke path. Read `getTitlePropertyNames()` and show that list rather than offering a property setting of your own — one place to type `title` is the point of the setting living here. [06 Titles](<../demo-vault/06 Titles.md>) shows what the module does for a user.

## Handing over a title property of your own

A plugin that used to own a title property setting hands its value over with `migrateSettings`, added in contract `1.1.0`. It is the envelope of `@mnaoumov/obsidian-lib`'s `SettingsMigrationApi`, so `SettingsMigrationComponent` drives it for you. Watch this plugin's API with the contract `{ migrateSettings: {} }` and the range `^1`, then propose `{ titlePropertyNames: ['subtitle'] }`. Against a `1.0.0` provider, the offer waits instead of failing.

This plugin owns the list, so it owns the dialog. The dialog names your plugin, shows the proposed names beside the current list, and suggests the proposed names ADDED to that list (a name already on it in any casing is not added twice), which the user can approve, edit or decline. While the Titles module is off, it also offers to switch it on. The call resolves `{ isApplied: false }` on a cancel, so retire your pending value only on `true`. When there is nothing to change, it resolves `true` without showing anything.

## Heading times

`getHeadingTimes(pathOrFile)`, added in contract `1.2.0`, answers a note's headings in document order, each with its text, level, line and three times, Unix epoch milliseconds:

```ts
for (const { created, heading, level, modified, seen } of api.getHeadingTimes('Notes/Changelog.md')) {
  console.log(level, heading, created, modified, seen);
}
```

A time is `null` when the plugin did not see the event happen, so sort `null` as the oldest and keep document order among equals. It is synchronous and current as of the last parse Obsidian announced: if you have just edited the note, await `getCacheSafe` from `@mnaoumov/obsidian-lib` first. It answers empty while the **Headings** module is off, and a note that is not tracked yet answers its current headings with every time `null`. Ask for the range `^1.2`. [07 Heading times](<../demo-vault/07 Heading times.md>) says how a heading is recognized from one version of a note to the next.

Contract `1.17.0` adds `spent` to each heading: how long its own section has been on screen in the editor, in milliseconds, summed over every device. It is counted only while the window has focus and the user gave input in the last 3 minutes, and each moment on screen is split among the sections then visible by how many visible lines each holds, so the times of a note's headings add up to the time the note was read. It is `0` for a section never on screen, never `null`, and time spent before the note was tracked is not known. A provider of an earlier contract answers no `spent`, so ask for the range `^1.17` when you read it.

## Notes by property value

Added in contract `1.4.0`. Register the property once on load, then ask:

```ts
api.registerPropertyName('keys');

const paths = api.getPathsByPropertyValue('keys', 'abc123');
const withKeys = api.getPathsWithProperty('keys');

const safePaths = await api.getPathsByPropertyValueSafe('keys', 'abc123');
const safeWithKeys = await api.getPathsWithPropertySafe('keys');
```

`getPathsByPropertyValue` finds the notes whose property holds the value — the property itself when it is a scalar, or one of its members when it is a list. Names and values are matched exactly. A number or a boolean is matched by its string form, so `'7'` finds `keys: 7`, and `null` or an object is never matched. `getPathsWithProperty` finds every note carrying the property at all, `null` and an empty list included. Both answer unordered paths.

**A registration is durable**: it is saved with the index, so at the next startup the property is answered from disk before your plugin has even loaded. There is no unregister; registering again is harmless.

**Use the `Safe` variants when the answer must be current.** At startup the index answers with what the previous session saved, at once, but it does not know yet what changed while Obsidian was closed — a note synced or edited outside Obsidian. Once the metadata cache is ready the index is rebuilt from it, and the `Safe` variants wait for that. All four answer **`null` for a property nobody registered and while the Properties module is off** — scan the vault yourself then. Ask for the range `^1.4`.

## Notes by date

Added in contract `1.5.0`. Every **date property** is indexed with no registration, in each casing a note spells it, and its values are kept in order. A date property is one whose type is `Date` or `Date & time`, or, since contract `1.6.0`, one whose name matches the **Date properties** setting: exact names, or patterns where `*` stands for anything, matched case-sensitively. The default is `date` and `*Date`, so `birthDate` and `startDate` are date properties whatever their type. A vault that names its dates differently lists its own, e.g. `date_*`, `*DateTime`, `ctime`, `mtime`.

```ts
// Every dated value in the vault, oldest first.
const all = api.getDatedValues({});

// Every note dated in the first half of 2026, by one property.
const due = api.getDatedValues({ from: '2026', propertyNames: ['due'], to: '2026-06' });

// Every birthday from today to a month from now, whatever the year; `from` after `to` wraps the year end.
const upcoming = api.getDatedValues({ from: '10-26', isRecurring: true, propertyNames: ['birthday'], to: '11-25' });

const safeAll = await api.getDatedValuesSafe({});

// The values of the date properties that are not dates, which every answer above leaves out.
const skipped = await api.getNonDateValuesSafe();
```

Each entry is `{ path, propertyName, value }`, and a list property gives one entry per date it lists. A value counts as a date when it is shaped `YYYY-MM-DD`, optionally followed by `THH:mm`, `THH:mm:ss` or `THH:mm:ss.sss`: what Obsidian's own date pickers write. A registered property of any type contributes the values of that shape too. A date property also counts a year or a month alone, since contract `1.6.0`.

What a value may carry beyond that, since contract `1.6.0`:

| Value | Example | Handled as |
| --- | --- | --- |
| A date, or a datetime with no zone | `2026-10-26`, `2026-10-26T09:30` | A date. |
| A datetime with an ISO 8601 offset | `2026-10-26T00:21:46-06:00`, `2026-10-26T09:30Z` | A date, **ordered and matched by the date and time as written**, the offset dropped. |
| A datetime with an RFC 9557 time zone, after or instead of the offset | `2026-10-26T09:30+02:00[Europe/Kyiv]` | The same as an offset. |
| A year, or a year and a month, in a date property | `2019`, `2019-05` | A date of **reduced precision**, standing for its whole year or month. See below. |
| Anything else: a time alone, a space instead of the `T`, a zone name without brackets, free text | `14:30`, `2026-10-26 09:30`, `next week` | Not a date: left out, never guessed. |

**By default a zoned value sorts by its wall-clock time**, so `2026-10-26T23:00-06:00` is found on the 26th, the day the note says, although it is the 27th in UTC. Two values with the same wall-clock time are ordered by their text, and wall-clock query bounds never carry a zone. Each entry reports the value as written, zone included.

**A partly known date is written with reduced precision, as ISO 8601 has it**: `closedDate: 2019` when only the year is known, `closedDate: 2019-05` when the month is known too. Such a value means *some time in 2019*, not *the 1st of January 2019*, and the index never treats it as one day:

- It is reported as written, `2019` or `2019-05`, never padded, so its precision is the length of its `value`. An unquoted `2019` is a YAML number, and it is reported as `'2019'` all the same.
- It sorts at the start of its period: `2019` before `2019-01-01`, `2019-05` before `2019-05-01`.
- A range matches it whenever the two **overlap**: `{ from: '2019-05-10', to: '2019-05-20' }` lists both `2019` and `2019-05`, because either may have been in those days. Drop the short values when you want only the dates certainly in the range.
- With `isRecurring` on, a year alone has no month and day and is skipped, and `2019-05` matches any range that touches May.
- It counts only in a **date property**, by type or by name. A registered `pages` property holding `1500` is not a year.

Obsidian's own `Date` property type shows such a value as the first day of its period: `2019` reads as `2019-01-01` in the date picker, and picking a date there writes a full date in its place. Showing it writes nothing back, and the value in the note stays valid ISO 8601. To keep reduced precision visible while editing, leave such a property as `Text` and make it a date property by name instead, which the default `*Date` pattern already does for `closedDate`.

A list keeps the singular name, as `dailyProblemUtcDate: [2026-10-09, 2026-10-27]` does: each member is a date on its own, a range matches the note when any member falls in it, a member of reduced precision behaves as it does alone, and an empty list carries the property with no date. A word in the name such as `Utc` is only part of the name and never changes how a value is read. A value's zone comes from the value itself, and a zone-free `2026-10-27` is the calendar day as written; to read such values as UTC instants, ask with `timeBasis: 'utc'` and `missingTimeZone: 'utc'` (see [UTC queries](#utc-queries)).

`getNonDateValues` lists the values of the date properties that are not dates, ordered by path, then property name, then value, so a typo in a `birthDate` can be found rather than silently missing from every range.

Both bounds are **inclusive and compared as prefixes**, so `to: '2026-06'` includes the whole of June and `to: '2026-06-30'` includes `2026-06-30T23:59`; leave a bound out for no bound. With `isRecurring` on, the bounds are a month and day (`'10-26'`) or a month (`'10'`), and the answer is ordered by month and day, then by year. Otherwise it is ordered by value. Ties are broken by property name, then by path.

A property is registered the first time a note carries it as a date property, when the type is assigned to it, or when a name added to the setting matches it, and like any registration that lasts: changing its type back, or taking the name off the setting, keeps it indexed. The answer is `null` when `propertyNames` names a property that is not indexed, and while the Properties module is off. Ask for the range `^1.5`, or `^1.6` for `getNonDateValues`. [08 Property index](<../demo-vault/08 Property index.md>) runs these queries on a few notes.

### UTC queries

Contract `1.8.0` adds `timeBasis: 'utc'` to the same two methods. Both bounds are inclusive complete ISO date and time values with an offset; omitted bounds are unbounded. Prefix bounds and `isRecurring: true` belong to wall-clock queries and throw in UTC queries.

```ts
const instants = await api.getDatedValuesSafe({
  from: '2026-10-27T00:00Z',
  to: '2026-10-27T23:59:59.999Z',
  timeBasis: 'utc',
  missingTimeZone: 'skip'
});
```

This finds `2026-10-26T23:00-06:00` on the 27th. Values sort by UTC instant, then by their original value, property and path; the returned value still has its original spelling. A written offset wins over a zone annotation, including when the two disagree. A named zone without an offset uses the host's `Intl` time-zone database. Invalid zoned calendar dates or unknown zones supply no instant and are excluded from UTC results, while wall-clock indexing keeps its existing shape-based behavior.

| `missingTimeZone` | Values without a zone |
| --- | --- |
| Omitted or `'default'` | Use **Default time zone** in the plugin settings. Empty by default, which follows this device's zone; pin an IANA zone for consistent answers across devices. |
| `'utc'` | Interpret as UTC. |
| `{ zone: 'Europe/Kyiv' }` | Interpret in that IANA zone for this query. |
| `'skip'` | Leave out. |
| `'fail'` | Throw a `RangeError` naming the first zoneless value overlapping the range in the default zone, including its note and property. Other properties and out-of-range values do not fail the query. |

Date-only values and reduced-precision months and years cover their whole calendar period in the chosen zone and match by overlap. A datetime is a single instant. DST gaps move forward and overlaps choose the earlier instant, following [Temporal's compatible disambiguation](https://tc39.es/proposal-temporal/docs/timezone.html). A calendar day can therefore span 23 or 25 hours. Invalid query bounds or zones throw a `RangeError`; a reversed range returns an empty array. Settings and per-query zone changes need no rebuild.

## Unlinked mentions

Added in contract `1.7.0`:

```ts
for (const { path, ranges } of await api.getUnlinkedMentions('Notes/Some note.md') ?? []) {
  console.log(path, ranges.map(({ end, start }) => `${String(start)}-${String(end)}`));
}
```

`getUnlinkedMentions(pathOrFile)` answers the notes the Backlinks pane's **Unlinked mentions** section lists for a note, ordered by path, each with the spans of its text that mention the note, as UTF-16 offsets from the start of the file, ordered by position. It is always asynchronous, because each candidate note is read to confirm its matches, and it waits for the index to be built first. It answers **`null` while the Unlinked mentions module is off** — read the vault yourself then. Ask for the range `^1.7`. [09 Unlinked mentions](<../demo-vault/09 Unlinked mentions.md>) says what counts as a mention.

## Link texts

Added in contract `1.9.0`:

```ts
for (const { count, sourcePaths, text } of await api.getLinkTextsSafe('Attachments/scan-0042.pdf') ?? []) {
  console.log(text, count, sourcePaths);
}

const unsubscribe = api.onLinkTextsChanged((targetPaths) => {
  // `null` means any file may have changed: re-read everything you hold.
});
```

`getLinkTexts(pathOrFile)` answers the display texts that links pointing at a file use instead of its name: `alpha` for `[alpha](bravo.md)` or `[[bravo|alpha]]`, `boarding pass` for `![[IMG_2231.jpg|boarding pass]]`. It is one more label source beside a note's `aliases` and titles, and for an attachment, which has no `aliases`, the only one besides its file name. Each distinct text comes with how many links use it and from which notes, the most used first.

A link counts only when its display text was **written**, in the body, in a frontmatter value or in an embed, and it resolves to the file. `[[bravo]]` writes none, and a text that only repeats the file's own name or path (`[bravo](bravo.md)`) is left out, compared case-insensitively. An embed's size (`|300`, `|300x200`) is not part of its text. An alias the note already declares is **not** left out, so drop your own repeats when you merge the two.

The index is built at startup from the links Obsidian has already parsed, reading no note, and follows Obsidian's link resolution after that. `getLinkTexts` answers from it as it stands, which is empty until it is built; `getLinkTextsSafe` waits for the build. Both answer **`null` while the Link texts module is off**, which is on by default. `onLinkTextsChanged` calls back synchronously after each change with the paths of the files whose texts changed, or with `null` when the index was just built or cleared; the subscription outlives the module being switched off and on, so subscribe once on load and call the returned function on unload. Ask for the range `^1.9`. [10 Link texts](<../demo-vault/10 Link texts.md>) shows it.

## Code block links

Added in contract `1.10.0`:

```ts
// On load: blocks of your language are notes, so their links count.
const unregister = api.registerCodeBlockLanguage('my-tabs');
this.register(unregister);

for (const { isEmbed, language, reference } of await api.getCodeBlockReferencesSafe('Notes/Some note.md') ?? []) {
  console.log(language, isEmbed, reference.link, reference.position.start.offset);
}
```

`registerCodeBlockLanguage(language)` tells the Code block links module that the content of a code block of that language is markdown, for a plugin that renders such a block as a note. The links and embeds inside are then added to the note's own `app.metadataCache.getFileCache()` entry, among its `links` and `embeds`, with their positions in the note, so backlinks, outgoing links, the graph and Obsidian's rename updates find them with nothing else to call. A pattern such as `my-*` is accepted, matched over the whole language and case-sensitively. The registration is kept in memory only: register on every load and call the returned function on unload. Two plugins may register the same language; it stays until both have unregistered it. A user lists languages of their own in the **Code block languages** setting.

`getCodeBlockReferences(pathOrFile)` tells you which of a note's references came from a code block, and of which language, since nothing is added to Obsidian's own objects to mark them. It answers as things stand; `getCodeBlockReferencesSafe` first waits for the module's startup pass over the vault. Both answer **`null` while the Code block links module is off**, which is on by default. Ask for the range `^1.10`. [11 Code block links](<../demo-vault/11 Code block links.md>) shows it.

## Notes by tag

Added in contract `1.11.0`:

```ts
const allProjectNotes = await api.getPathsWithTagSafe('#project') ?? [];
const taggedInProperty = api.getPathsWithTag('project', { source: 'frontmatter' });
const exactOnly = api.getPathsWithTag('project', { shouldIncludeNestedTags: false });
```

`getPathsWithTag(tag, options)` answers which notes carry a tag, which `app.metadataCache.getTags()` only counts. A note carries a tag written in its text (`#project`, `CachedMetadata.tags`) or in its `tags` property (`tags: [project]`), read through Obsidian's own `parseFrontMatterTags`, so the two together are what `getAllTags` lists for it. `source: 'body'` or `source: 'frontmatter'` asks for one of the two, which `getAllTags` cannot tell apart. The tag matches in any casing, with or without its `#`. A note carrying only a nested tag (`#project/alpha`) answers for its parent, as it does in Obsidian's own `tag:#project` search; pass `shouldIncludeNestedTags: false` for the exact tag. `#projects` is never nested under `#project`. The paths come back each once, in code-unit order.

The index is built at startup from the tags Obsidian has already parsed, reading no note, and follows each note Obsidian parses again, renames and deletes after that. Nothing is kept on disk. `getPathsWithTag` answers from it as it stands, which is empty until it is built; `getPathsWithTagSafe` waits for the build. Both answer **`null` while the Tags module is off**, which it is by default: read `getAllTags` over the vault yourself then. Ask for the range `^1.11`. [12 Tags](<../demo-vault/12 Tags.md>) shows it.

## Block metadata

Added in contract `1.16.0`:

````ts
const blocks = await api.getBlockMetadataSafe('Projects/Release plan.md') ?? [];
const openTasks = api.getBlockMetadataWithProperty('status', 'open') ?? [];
const unsubscribe = api.onBlockMetadataChanged((paths) => { /* re-read paths, or everything when null */ });
````

A note gives one heading or block properties of its own with a fenced code block of the language `advanced-metadata-cache`, written right under it in YAML, the way frontmatter is written:

````md
## Cut the release

```advanced-metadata-cache
status: open
due: 2026-12-01
```
````

`getBlockMetadata(pathOrFile)` lists a note's blocks in order. Each has its `properties` as YAML read them (a date is its string, as in frontmatter), its `position`, and the `target` it describes: the nearest section before it that is not itself such a block, with its `type` as `CachedMetadata.sections` names it, its `position`, its `^block-id` when it has one, and its `heading` and `level` for a heading. Two blocks in a row describe the same target. A `[[link]]` written as a value, quoted as in frontmatter (`related: "[[Plan]]"`), is a link Obsidian counts: while the module is on it registers its language with the Code block links module, so the link reaches backlinks, the graph and rename updates, and `getCodeBlockReferences` lists it. So does a markdown link to a note (`related: "[Plan](Plan.md)"`); a link to a web page is not a reference, as nowhere in Obsidian's cache. A block with nothing but the frontmatter before it has `target: null`. A block whose YAML does not parse, or is not a mapping, is listed with `properties: null` and the reason in `error`. Only top-level blocks are read: Obsidian lists a fence inside a list item or a quote as part of that block.

`getBlockMetadataWithProperty(propertyName, value)` finds the blocks across the vault that name a property, by path in code-unit order, then in note order. The name is matched exactly. A value is matched against a scalar's string form or against each scalar member of a list, as the Properties module matches frontmatter; leave it out to match any value. `onBlockMetadataChanged(callback)` calls back with the paths whose blocks changed, or `null` after a build or a clear; subscribe once on load.

The index is built at startup from the notes whose cache lists a code section, and follows each note Obsidian parses again, renames and deletes after that. Nothing is kept on disk. The `Safe` variants wait for the build. All answer **`null` while the Block metadata module is off**, which it is by default. While the module is on, the plugin renders each block in Reading view and Live Preview as a folded, read-only properties panel; that rendering is not part of the API, and a consumer reads the properties through the members above. Ask for the range `^1.16`. [16 Block metadata](<../demo-vault/16 Block metadata.md>) shows it.

The same blocks reach a base with no API call: the plugin registers three Bases formula functions on files, `file.blockMetadata()`, `file.blockProperty(name)` and `file.hasBlockProperty(name, value?)`, matched as `getBlockMetadataWithProperty` matches. They answer `null` while the module is off. They are Obsidian formula functions, not API members, so a consumer neither calls nor depends on them; [16 Block metadata](<../demo-vault/16 Block metadata.md>) describes them.

## External links

Added in contract `1.13.0`:

```ts
const siteNotes = await api.getPathsLinkingToHostSafe('github.com') ?? [];
const withSubdomains = api.getPathsLinkingToHost('github.com', { shouldIncludeSubdomains: true });
const pageNotes = api.getPathsLinkingToUrl('https://github.com/mnaoumov/obsidian-advanced-metadata-cache');
const links = api.getExternalLinks('Notes/Research.md');
const hosts = api.getExternalLinkHosts();
const urls = api.getExternalLinkUrls('github.com');
const typos = api.getSimilarHosts('githb.com');
```

Obsidian's metadata cache holds no external link: neither `[text](https://...)` nor a bare URL is in `links`. The External links module reads every note's text instead, and every `http` or `https` URL counts: bare, in a markdown link, in `<...>`, and in the frontmatter, which is how a URL property counts. A URL inside a fenced code block or an inline code span does not. The punctuation that ends a sentence after a URL is dropped, and so is an unbalanced closing parenthesis, so `[docs](https://a.com/x)` gives `https://a.com/x` while `https://en.wikipedia.org/wiki/Foo_(bar)` keeps its parentheses.

A URL is normalized before it is indexed or looked up: `http` and `https` are one, the host is lowered and loses `www.`, the user info and the `#fragment` are dropped, and so is a trailing `/` of the path. The port, when not the scheme's default, the query string and the path's case are kept, since `watch?v=` names a different page. So `getPathsLinkingToUrl('http://www.GitHub.com/a/#top')` finds the notes linking to `https://github.com/a`, and a URL asked for without a scheme is read as `https`. A host is normalized the same way, and `getPathsLinkingToHost` takes the host exactly unless `shouldIncludeSubdomains` is `true`, when `github.com` also answers for `gist.github.com`.

`getExternalLinks(pathOrFile)` lists one note's links in text order, each with the URL as written, its `normalizedUrl`, its `host`, `isInFrontmatter`, and its `position` in the note: what a site-backlinks view needs once `getPathsLinkingToHost` has named the notes. `getExternalLinkHosts()` and `getExternalLinkUrls(host?)` list what the vault links to, most linked-to first by number of notes, for a link autocomplete; each URL usage carries `url`, the form most notes write it in, which is what to insert. `getSimilarHosts(host, maxDistance = 2)` lists the hosts a few edits away, counting insertions, deletions, substitutions and swaps of two neighboring characters, nearest first and then most linked-to: flag `githb.com` when `github.com` is one edit away and linked to by many notes. Every list is in a stable order, paths in code-unit order.

The index is built when the module is switched on and when Obsidian starts, by reading every note once in the background, after Obsidian's own startup parse. It then follows each note through the text Obsidian hands over when it parses the note again, so an edit costs no read; between a note's save and that parse, the note's links are absent. Nothing is kept on disk yet. Each member answers from the index as it stands, which is empty until it is built; each `Safe` variant waits for the build. All answer **`null` while the External links module is off**, which it is by default. Ask for the range `^1.13`. [13 External links](<../demo-vault/13 External links.md>) shows it.
