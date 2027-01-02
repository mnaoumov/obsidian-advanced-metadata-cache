# Settings

Open **Settings -> Community plugins -> `Advanced Metadata Cache`** to configure the plugin. Each option below lists the setting key stored in the plugin's `data.json`.

- `isBacklinksModuleEnabled`
  - when on, the **Backlinks** module maintains the backlink index and answers `app.metadataCache.getBacklinksForFile()` from it. When off, the module is unloaded outright - its index, its listeners and its `Refresh backlink panels` command all go with it, and Obsidian's own implementation answers again. Every index this plugin maintains is a module of its own, so switching one off leaves the others running.
- `isBlockMetadataModuleEnabled`
  - when on, the **Block metadata** module reads every `advanced-metadata-cache` code block, whose YAML gives the heading or block right above it properties of its own, so other plugins can read them and find every block marked, say, `status: open`. It reads only notes that contain code blocks, and keeps nothing on disk. Off by default, like every module added after the one this plugin was created for. [16 Block metadata](<./16 Block metadata.md>) demonstrates it.
- `blockMetadataSummaryPropertyNames`
  - the **Values in the folded line** setting: the properties whose values the folded line of a block's panel shows, such as `created` and `updated`, so it reads `created 2020-05-01 · updated 2026-12-01 · +3 more`. An exact name, or a pattern in which `*` stands for anything, matched like `datePropertyNames`. Empty by default, which keeps the line naming the properties.
- `isCodeBlockLinksModuleEnabled`
  - when on, the **Code block links** module counts the links and embeds written inside code blocks of the languages listed below, so they reach backlinks, outgoing links, the graph and rename updates like any other link. It does nothing until a language is listed here or registered by another plugin, which is why it is **on** by default. [11 Code block links](<./11 Code block links.md>) demonstrates it.
- `codeBlockLinkLanguages`
  - the code block languages whose content is a note, one per line: an exact language, or a pattern in which `*` stands for anything, such as `ad-*`. Case-sensitive, and empty by default. Read by the **Code block links** module only.
- `isExternalLinksModuleEnabled`
  - when on, the **External links** module keeps, for every page and every site the vault links to, the notes linking to it and where, so other plugins can show a site's backlinks, suggest URLs already used and flag a host that looks like a typo. Every `http` or `https` URL counts, bare, in a markdown link or in a property, outside code. Obsidian keeps no record of external links, so the module reads missing or changed notes and restores unchanged notes from a device-local checkpoint at startup. Off by default, like every module added after the one this plugin was created for. [13 External links](<./13 External links.md>) demonstrates it.
- `isHtmlModuleEnabled`
  - when on, the **HTML module** shares source ranges and sanitizer diagnostics with other plugins. Off by default. It reads missing or changed Markdown notes, reuses local checkpoints at startup, and reads no note for a lookup. [15 HTML](<./15 HTML.md>) demonstrates it.
- `isHeadingsModuleEnabled`
  - when on, the **Headings** module records when each heading of a note was created, last modified and last seen on screen, and how long it was on screen, and publishes it through the plugin API for other plugins to sort by. It is kept in this device's local storage, never in the note, and only for notes opened, created or changed while it is on; it reaches other devices only while **Sync between devices** is on, below. Off by default, like every module added after the one this plugin was created for. [07 Heading times](<./07 Heading times.md>) demonstrates it.
- `shouldShowHeadingTimes`
  - when on, each heading shows the times the **Headings** module recorded for it, as a folded line beside it in Reading view and Live Preview: `created unknown · modified 2 hours ago · seen a few seconds ago · spent 12 min`, with the full dates when unfolded. Times are written in the language Obsidian uses, a time the plugin did not see reads `unknown`, and nothing is written into the note. Off by default, and only visible in the settings while the **Headings** module is on, which records the times. [07 Heading times](<./07 Heading times.md#see-them-beside-each-heading>) demonstrates it.
- `headingCreatedTimeFormat`
  - the **Created time format** setting: a date format in the [moment.js syntax](https://momentjs.com/docs/#/displaying/format/), such as `YYYY-MM-DD HH.mm.ss`, that `Advanced Metadata Cache: Set created time of the heading at the cursor` accepts besides its built-in forms, and fills in a recorded time in. Empty by default, which keeps the built-in forms only, and only visible in the settings while the **Headings** module is on. [07 Heading times](<./07 Heading times.md#set-a-created-time-by-hand>) demonstrates it.
- `headingAnchorFolders`
  - the notes that keep their heading ids and created times in the note itself, one entry per line: each heading gets a block id on the line after it, such as `^charlie-delta`, and its created time goes into the note's properties under `advanced-metadata-cache`. An entry is a folder or note path (a folder covers every folder inside it), a glob such as `Journal/**/*.md`, or a regular expression such as `/^Topics\//`, all matched ignoring letter case, and `/` alone covers the whole vault. Write `\*`, `\?`, `\[` and `\\` for those characters in a name. A note carrying that property is kept up to date wherever it is. Notes are written only when they are not being edited. Empty by default, so nothing is written into a note, and only visible in the settings while the **Headings** module is on. [07 Heading times](<./07 Heading times.md#keep-the-heading-ids-in-the-note>) demonstrates it.
- `headingAnchorPathSyntaxVersion`
  - not a setting to change: it records which syntax `headingAnchorFolders` is saved in. A `data.json` saved before the entries took paths, globs and regular expressions has none, and its plain folder names are converted once when the plugin loads, so each keeps covering the folder it named.
- `isLinkTextsModuleEnabled`
  - when on, the **Link texts** module keeps, for every note and attachment, the texts the links pointing at it show instead of its name, so other plugins can find a file by them. It reads the links Obsidian has already parsed, never a note, and keeps nothing on disk, which is why it is **on** by default. [10 Link texts](<./10 Link texts.md>) demonstrates it.
- `isNamesModuleEnabled`
  - when on, the **Names** module indexes what every note is called - its name and its `aliases` - and answers `app.metadataCache.getLinkSuggestions()` from that index, which is what the `[[` autocomplete asks on every open. Off by default, like every module added after the one this plugin was created for. [05 Name index](<./05 Name index.md>) demonstrates it.
- `isPropertiesModuleEnabled`
  - when on, the **Properties** module indexes which notes carry the properties other plugins register, and with which values, so those plugins can find a note by a property value without reading the vault. Only registered properties and properties whose type is a date are indexed, so with neither it costs nothing; dates are also kept in order, for range queries, which is why it is **on** by default. The values are kept in this device's local storage; the registered names reach other devices only while **Sync between devices** is on, below. [08 Property index](<./08 Property index.md>) demonstrates it.
- `datePropertyNames`
  - the properties whose values are dates whatever type Obsidian assigns them, one per line: an exact name, or a pattern in which `*` stands for anything. Case-sensitive, and the default, `date` and `*Date`, covers `birthDate` and `startDate`. A property whose type is **Date** or **Date & time** is a date property without being listed. Read by the **Properties** module only. [08 Property index](<./08 Property index.md>) demonstrates it.
- `defaultTimeZone`
  - the IANA zone used for zone-free date values in UTC queries, for example `Europe/Kyiv`. Empty by default, which follows this device's zone; pin it for consistent answers across devices. Each query can override it, interpret values as UTC, skip them, or fail when their zone is missing. [08 Property index](<./08 Property index.md#dates-by-utc-instant>) demonstrates UTC queries.
- `isTagsModuleEnabled`
  - when on, the **Tags** module keeps, for every tag, the notes carrying it, apart by whether the note wrote it in its text or in its `tags` property, so other plugins can find the notes tagged `#project` without reading every note. It reads the tags Obsidian has already parsed, never a note, and keeps nothing on disk. Off by default, like every module added after the one this plugin was created for. [12 Tags](<./12 Tags.md>) demonstrates it.
- `isTitlesModuleEnabled`
  - when on, the **Titles** module reads the properties listed below as names for the note carrying them, alongside its own name and its `aliases`. Nothing is indexed up front - the properties are read per note, on demand - so a plugin that asks about one note pays for one note. Off by default, like every module added after the one this plugin was created for. [06 Titles](<./06 Titles.md>) demonstrates it.
- `titlePropertyNames`
  - the properties the **Titles** module reads, one per line. Defaults to `title` alone. Other plugins can read this same list through the plugin API, so a vault that uses a different property names it here once rather than once per plugin.
- `aliasPropertiesPropertyName`
  - the property under which a note lists its own properties whose values name it, such as `aliasProperties: [documentId, obj.key]`. A dot steps into a nested property. Defaults to `aliasProperties`; leave it empty to stop notes listing their own. Read by the **Titles** module only. [06 Titles](<./06 Titles.md#names-a-note-lists-for-itself>) demonstrates it.
- `titleNamePatterns`
  - the name patterns the **Titles** module builds names from, one per line, each a list of properties separated by commas, such as `lastName, firstName`. The part `file.basename` is the note's own file name without its extension, so `distro, file.basename` needs no property repeating it. The parts present are joined with a space, and a part holding forms keyed by language builds one name per language, never mixing two. Empty by default. [06 Titles](<./06 Titles.md#names-built-from-name-parts>) demonstrates it, and [its next section](<./06 Titles.md#names-built-from-a-property-and-the-file-name>) the file name.
- `commonAliases`
  - groups of words that mean one name, one group per line, its forms separated by commas, such as `Alexander, Alex, Sasha`. A search by one form, in the Quick switcher or after `[[`, finds a note whose name parts (the properties of the name patterns) hold another. A form may stand in several groups. What they find is a guess, so it is never a title of the note, and a note is listed by one only when nothing written in it matches as well. Empty by default. Read by the **Titles** module only. [06 Titles](<./06 Titles.md#finding-a-person-by-a-short-name>) demonstrates it.
- `shouldOfferTitlesInLinkSuggestions`
  - when on, the `[[` autocomplete offers a note under its titles as well as under its own name and its `aliases`. Off by default, and only visible in the settings while both the **Names** and the **Titles** modules are on, since it does nothing without either. With it off, the list this plugin answers with is the one Obsidian would have built, only faster; with it on, the title entries are appended to that list rather than ranked against it, and accepting one writes a link like `[[Notes/some-note|The Real Name]]` that keeps working even if this plugin is switched off later. [06 Titles](<./06 Titles.md>) demonstrates both sides.
- `isUnlinkedMentionsModuleEnabled`
  - when on, the **Unlinked mentions** module indexes which notes mention which note names in plain text, so the Backlinks pane's **Unlinked mentions** section reads only the notes that mention the open note instead of every note in the vault, and lists exactly what it listed before. Every note is read once when it starts, in the background, which is why it is off by default. [09 Unlinked mentions](<./09 Unlinked mentions.md>) demonstrates it.
- `shouldAutomaticallyRefreshBacklinkPanels`
  - when on, open **Backlinks** panes refresh automatically as the cache updates, so they always reflect the latest links. When off, refresh them yourself with the `Advanced Metadata Cache: Refresh backlink panels` command. Either way, the panes on screen are refreshed once when the cache finishes building at startup, since what they showed until then was computed before it was complete.
- `shouldShowProgressBarOnLoad`
  - when on, a progress bar is shown while the cache is built as the vault loads. This is reassuring in large vaults where the initial build takes a moment; turn it off for a quieter startup.
- `pluginDataFolder`
  - the folder the state this plugin shares between devices goes to, in its own `advanced-metadata-cache` subfolder: `@Plugin sync data (DO NOT REMOVE)` by default, a folder other plugins by the same author share. Saving it moves nothing: press **Move** beside it, on one device, while sync is on, and the history is copied, verified and followed by every device. A hidden folder is refused, because sync tools skip it.

**Sync between devices** is not in `data.json` at all: each device decides for itself, and the choice is kept in its local storage, so a synced `data.json` never turns it on for a new device. It starts off, and a device with it off creates no folder. Turned on, it writes heading times and registered property names to the plugin data folder for your sync tool to carry, and adds the folder to **Excluded files**. Turning it off deletes nothing. See `docs/storage.md` in the repository for the details.

There is also a command, `Advanced Metadata Cache: Refresh backlink panels`, that rebuilds the visible Backlinks panes on demand.

The **Non-Markdown module** (`isNonMarkdownModuleEnabled`, on by default) exposes metadata for additional file types. **Markdown file extensions** (`markdownFileExtensions`, empty by default) selects the extensions parsed as Markdown; other plugins can register custom parsers. See [14 Non-Markdown](<./14 Non-Markdown.md>) for a working screenplay example.

## See the difference

Automatic refreshing is **off** by default, so the manual command is the behavior most readers actually have. Put a Backlinks pane on screen first, then edit a link in one of the [Topics](<./Topics/Central topic.md>) notes and watch what the pane does:

```codescript-toolkit-button
---
caption: Open "Central topic" and show its Backlinks pane
---
await require('/demoSetup.ts').showCentralTopicBacklinks(app);
```

```codescript-toolkit-button
---
caption: Refresh backlink panels now
---
require('/demoSetup.ts').refreshBacklinkPanels(app);
```

Manual equivalent: `Advanced Metadata Cache: Refresh backlink panels` in the Command Palette.

Then turn automatic refreshing on and make the same edit - the pane keeps itself current and the command becomes unnecessary:

```codescript-toolkit-button
---
caption: Refresh backlink panels automatically
---
await require('/demoSetup.ts').changeSettings(app, { shouldAutomaticallyRefreshBacklinkPanels: true });
```

```codescript-toolkit-button
---
caption: Back to manual refreshing (the default)
---
await require('/demoSetup.ts').changeSettings(app, { shouldAutomaticallyRefreshBacklinkPanels: false });
```

Manual equivalent: toggle **Should automatically refresh backlink panels** above.

Switching the **Backlinks** module off unloads it while the plugin stays loaded. Ask for backlinks in [01 Backlink cache](<./01 Backlink cache.md>) after each of these and you will see the built-in implementation answering instead, with `Refresh backlink panels` gone from the Command Palette:

```codescript-toolkit-button
---
caption: Switch the Backlinks module off
---
await require('/demoSetup.ts').changeSettings(app, { isBacklinksModuleEnabled: false });
```

```codescript-toolkit-button
---
caption: Switch it back on (the default)
---
await require('/demoSetup.ts').changeSettings(app, { isBacklinksModuleEnabled: true });
```

Manual equivalent: toggle **Backlinks module** above.

The progress bar only appears while the cache is built at vault load, so it needs a restart to see either way:

```codescript-toolkit-button
---
caption: Hide the progress bar on load
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowProgressBarOnLoad: false });
```

```codescript-toolkit-button
---
caption: Show it again (the default)
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowProgressBarOnLoad: true });
```

The **Titles** module has its own pair, and [06 Titles](<./06 Titles.md>) shows what changes between them:

```codescript-toolkit-button
---
caption: Switch the Titles module on
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: true });
```

```codescript-toolkit-button
---
caption: Switch it off again (the default)
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: false });
```

Manual equivalent: toggle **Titles module** above.
