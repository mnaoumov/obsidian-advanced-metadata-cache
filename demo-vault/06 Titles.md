# Titles

Plenty of notes carry their real name in a property rather than in their filename. [Meeting note](<./Topics/Meeting note.md>) is one of them:

```yaml
---
title: Q3 planning meeting
---
```

Obsidian does nothing with that value. It is not the note's name, it is not an alias, and nothing in the vault can find the note by it.

The **Titles** module makes it a name. Every property you list is read as one, alongside the note's own name and its `aliases`, and the list defaults to `title` alone.

## See it

The button switches both **Titles** and **Names** on for you - both are off by default - and asks what each name points at:

```codescript-toolkit-button
---
caption: What does "Q3 planning meeting" name?
---
await require('/demoSetup.ts').showNamesFor(app, 'Q3 planning meeting', { isTitlesModuleEnabled: true });
```

```codescript-toolkit-button
---
caption: And with the Titles module off?
---
await require('/demoSetup.ts').showNamesFor(app, 'Q3 planning meeting', { isTitlesModuleEnabled: false });
```

The same question, twice, with one toggle between them: with the module on, the title names [Meeting note](<./Topics/Meeting note.md>); with it off, it names nothing at all.

With the module on, the Quick switcher (`Ctrl/Cmd + O`) finds the note by it as well: type `Q3 planning` and the title is listed as an alias of [Meeting note](<./Topics/Meeting note.md>), which it opens. Obsidian's own switcher matches only `aliases`.

```codescript-toolkit-button
---
caption: Read the titles of "Meeting note" directly
---
await require('/demoSetup.ts').showTitlesFor(app, 'Topics/Meeting note.md');
```

That last one is the other half of the module, and the half other plugins use: given a note, what is it called? It is answered per note and on demand, so there is no index to build and nothing to wait for.

## The `[[` autocomplete, if you want it

**By default it does not change the `[[` autocomplete.** Type `[[Q3` and nothing is offered, even with the module on. That is deliberate rather than an oversight: this plugin answers the built-in list *faster*, never *differently*, and a title is a name for looking a note **up** - which is what the buttons above do - rather than a new thing to offer while you type.

For a vault whose filenames are ids and whose real names live in properties, though, that is precisely the wrong answer - being unable to link by the title *is* the whole problem. So it is a setting, **Offer titles in the `[[` autocomplete**, off by default and visible once both modules are on. See both sides of it:

```codescript-toolkit-button
---
caption: Is "Q3 planning meeting" offered to the autocomplete? (setting OFF, the default)
---
await require('/demoSetup.ts').showAutocompleteOfferFor(app, 'Q3 planning meeting', false);
```

```codescript-toolkit-button
---
caption: And with the setting ON?
---
await require('/demoSetup.ts').showAutocompleteOfferFor(app, 'Q3 planning meeting', true);
```

With it on, type `[[Q3` in any note and [Meeting note](<./Topics/Meeting note.md>) is offered under its title. Three things are worth knowing about what you get:

- **The title entries are appended, not ranked in.** Everything Obsidian itself would have offered comes first, in its own order, and the titles follow. Which of a name, an alias and a title you meant is a question about your vault that this plugin does not have an answer to, so it does not invent one - the same reason the reverse lookup above is unranked. That is also why the two counts in the notices differ by exactly the titles: the built-in list is still the whole front of the indexed one.
- **Accepting one writes a normal link.** `[[Topics/Meeting note|Q3 planning meeting]]`, not `[[Q3 planning meeting]]`. Obsidian resolves it on its own, renames update it, and it keeps working if you ever switch this plugin off. A bare title would resolve only while the plugin is enabled, which is a trap rather than a feature.
- **Nothing is offered twice.** A title that already matches the note's own name or one of its `aliases` contributes no extra entry.

```codescript-toolkit-button
---
caption: Back to not offering titles (the default)
---
await require('/demoSetup.ts').showAutocompleteOfferFor(app, 'Q3 planning meeting', false);
```

## Naming more than one property

The list is plural, so a vault that uses several name-bearing properties lists them all:

```codescript-toolkit-button
---
caption: Read "title" and "heading" as titles
---
await require('/demoSetup.ts').changeSettings(app, { titlePropertyNames: ['title', 'heading'] });
```

```codescript-toolkit-button
---
caption: Back to "title" alone (the default)
---
await require('/demoSetup.ts').changeSettings(app, { titlePropertyNames: ['title'] });
```

Manual equivalent: edit **Title properties** in **Settings -> Community plugins -> `Advanced Metadata Cache`**, one property per line.

## Names built from name parts

A person has more names than anybody wants to type out: surname first for a directory, first name first for a letter, and each again in every language the person is known in. [Kovalenko Olena](<./People/Kovalenko Olena.md>) stores none of them. It stores only its `lastName` and `firstName`, and each part holds its forms keyed by the form, valued by the languages that use it:

```yaml
---
lastName: {Коваленко: [uk, ru], Kovalenko: [en]}
firstName: {Олена: [uk], Елена: [ru], Olena: [en], Helen: [en]}
---
```

A **name pattern** lists the properties to join, in order. The pattern is built once per language, the parts present are joined with a space, and a part missing in a language is skipped rather than taken from another language, so no half-Ukrainian, half-English name is ever built. Two forms in one language (`Olena`, `Helen`) give two names. A plain value, such as `lastName: Kovalenko`, belongs to every language.

```codescript-toolkit-button
---
caption: Build names with "lastName, firstName" and "firstName, lastName"
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: true, titleNamePatterns: [['lastName', 'firstName'], ['firstName', 'lastName']] });
```

```codescript-toolkit-button
---
caption: Read the titles of "Kovalenko Olena"
---
await require('/demoSetup.ts').showTitlesFor(app, 'People/Kovalenko Olena.md');
```

```codescript-toolkit-button
---
caption: What does "Helen Kovalenko" name?
---
await require('/demoSetup.ts').showNamesFor(app, 'Helen Kovalenko', { isTitlesModuleEnabled: true });
```

The built names are titles like any other: they name the note, they reach the `[[` autocomplete when **Offer titles in the `[[` autocomplete** is on, and other plugins read them through the same API.

```codescript-toolkit-button
---
caption: Back to no name patterns (the default)
---
await require('/demoSetup.ts').changeSettings(app, { titleNamePatterns: [] });
```

Manual equivalent: edit **Name patterns** in **Settings -> Community plugins -> `Advanced Metadata Cache`**, one pattern per line, its properties separated by commas: `lastName, firstName`.

Obsidian's **Properties** view cannot edit a nested value like these; edit them in Source mode, or with a plugin that edits nested properties.

## Finding a person by a short name

Olena is Helen in English, and friends may call a Helen `Nell`. That short name is not in [Kovalenko Olena](<./People/Kovalenko Olena.md>), and writing every short name into every person's `aliases` is work that never ends. **Common aliases** are groups of words that mean one name, written once for the whole vault:

```text
Olena, Helen, Nell
Eleanor, Nell
```

A search by one form of a group then finds the notes whose name parts hold another.

```codescript-toolkit-button
---
caption: Add the common aliases above
---
await require('/demoSetup.ts').changeSettings(app, { commonAliases: [['Olena', 'Helen', 'Nell'], ['Eleanor', 'Nell']], isTitlesModuleEnabled: true, titleNamePatterns: [['lastName', 'firstName'], ['firstName', 'lastName']] });
```

```codescript-toolkit-button
---
caption: Search the Quick switcher for "Nell Kovalenko"
---
await require('/demoSetup.ts').showSwitcherMatchesFor(app, 'Nell Kovalenko');
```

- **They work on the parts of your name patterns**, so with no name pattern they do nothing. Any property of a pattern counts, not only a first name.
- **A form may stand in several groups.** `Nell` is short for `Eleanor` too, so a search for it offers the people of both groups. `Helen` still never finds an `Eleanor`.
- **A guess never crowds out what is written.** A note is listed under a common alias once, and only when nothing written in it matches as well, so a search for `Kovalenko` lists no short names. A person whose own `aliases` hold `Nell` comes first.
- **A guess is not a name.** The names built this way help you search, in the Quick switcher and, with **Offer titles in the `[[` autocomplete** on, after `[[`. Other plugins do not get them as titles, and a lookup by name does not answer with them.
- **The forms cross languages.** Put the forms of every language in one group, and any of them finds the person. A form that the note lists for one language is still never mixed with a last name of another.

```codescript-toolkit-button
---
caption: Remove the common aliases (the default)
---
await require('/demoSetup.ts').changeSettings(app, { commonAliases: [], titleNamePatterns: [] });
```

Manual equivalent: edit **Common aliases** in **Settings -> Community plugins -> `Advanced Metadata Cache`**, one group per line, its forms separated by commas.

## Names built from a property and the file name

A subject often comes in several variants: the same firewall note for two Linux distributions, the same recipe for two ovens. Putting the variant in the file name (`Ubuntu Firewall setup`) works for one of them only. [Firewall setup](<./Topics/Firewall setup.md>) keeps the variants in a property instead:

```yaml
---
distro:
  - Ubuntu
  - Debian
---
```

In a name pattern, `file.basename` stands for the note's file name without its extension, the spelling **Bases** uses. So `distro, file.basename` names this note `Ubuntu Firewall setup` and `Debian Firewall setup`, and no property has to repeat the file name.

```codescript-toolkit-button
---
caption: Build names with "distro, file.basename"
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: true, titleNamePatterns: [['distro', 'file.basename']] });
```

```codescript-toolkit-button
---
caption: Read the titles of "Firewall setup"
---
await require('/demoSetup.ts').showTitlesFor(app, 'Topics/Firewall setup.md');
```

```codescript-toolkit-button
---
caption: What does "Debian Firewall setup" name?
---
await require('/demoSetup.ts').showNamesFor(app, 'Debian Firewall setup', { isTitlesModuleEnabled: true });
```

- **A note without the property gets no built name.** The file name alone is the name the note already has, so the pattern adds nothing.
- **Renaming the note renames the built names too.** Nothing is written into the note, so nothing is left to update by hand.
- **Inside a pattern, `file.basename` is always the file name**, even in a note that has a property `basename` nested under `file`.

```codescript-toolkit-button
---
caption: Remove the "distro, file.basename" pattern
---
await require('/demoSetup.ts').changeSettings(app, { titleNamePatterns: [] });
```

Manual equivalent: add the line `distro, file.basename` to **Name patterns** in **Settings -> Community plugins -> `Advanced Metadata Cache`**.

## Names a note lists for itself

Some values are a note's names only for that note: a document number, a case number, a short name. Copying them into `aliases` writes each one twice. Instead, a note can list its own properties whose values name it, under `aliasProperties`. [Signed contract](<./Topics/Signed contract.md>) does that:

```yaml
---
documentId: 2026-0042
counterparty:
  shortName: Acme Supplies
aliasProperties:
  - documentId
  - counterparty.shortName
---
```

A dot steps into a nested property, so `counterparty.shortName` reads `Acme Supplies`. A list-valued property gives one name per item, and a number is read as the text you typed. The `aliases` property is left alone, so with this plugin off nothing shows a placeholder such as `$documentId`.

```codescript-toolkit-button
---
caption: Read the titles of "Signed contract"
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: true });
await require('/demoSetup.ts').showTitlesFor(app, 'Topics/Signed contract.md');
```

```codescript-toolkit-button
---
caption: What does "2026-0042" name?
---
await require('/demoSetup.ts').showNamesFor(app, '2026-0042', { isTitlesModuleEnabled: true });
```

Like every title, these names find the note in the Quick switcher, and they reach the `[[` autocomplete when **Offer titles in the `[[` autocomplete** is on. As for an alias, Obsidian does not resolve a bare `[[2026-0042]]` link; the autocomplete writes `[[Topics/Signed contract|2026-0042]]`.

Manual equivalent: the key is **Note alias properties key** in **Settings -> Community plugins -> `Advanced Metadata Cache`**, `aliasProperties` by default. Clear it to stop notes listing their own.

The same dotted paths work in **Title properties** and **Name patterns** too, except `file.basename` in a pattern, which is the file name.

## If you also use `Front Matter Title`

[`Front Matter Title`](https://github.com/snezhig/obsidian-front-matter-title) does the opposite thing: it takes a note and *shows* you its title, in the file explorer, the tabs and the graph. This module takes a title and *finds* you the note.

The two are independent on purpose. If you run both, name the property in each. One plugin's setting silently deciding what another one answers is harder to understand than typing `title` twice - and you would have no way to tell, from this plugin's settings, why its answers had changed.

## When a note's title is not found

If the YAML frontmatter at the top of the note does not parse, Obsidian ignores every property in it. The note then has no title and no aliases, and nothing finds it under them, not even the core Quick switcher. The Properties view and the text still show the values, so this is easy to miss. A common cause is a key written twice, such as two `mtime:` lines.

While this module is on, it reports each such note in the developer console (`Ctrl+Shift+I`). The report names the note and gives the YAML error. Fix the error, and the note's titles are found again.

## Switching it off

```codescript-toolkit-button
---
caption: Switch the Titles module off (the default)
---
await require('/demoSetup.ts').changeSettings(app, { isTitlesModuleEnabled: false, shouldOfferTitlesInLinkSuggestions: false });
```

See [04 Settings](<./04 Settings.md>) for the rest of the options.
