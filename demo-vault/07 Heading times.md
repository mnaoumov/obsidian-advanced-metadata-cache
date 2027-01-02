# Heading times

Obsidian records when a **note** was created and modified, but nothing about the headings inside it. A long note that collects entries over time - a changelog, a log, a set of merged daily notes - cannot be sorted by when each section was written, because nothing knows.

The **Headings** module keeps that record. For every heading of a note it tracks:

- **created** - when the heading first appeared;
- **modified** - when its section last changed: its text, its level, or anything under it, subheadings included. Moving a whole section elsewhere in the note does not count;
- **seen** - when its own section was last on screen in the editor, for a couple of seconds, while the window had focus;
- **spent** - how long its own section has been on screen in the editor, added up over all your devices. Only the time you are there counts: the window has focus and you pressed a key, moved or pressed the pointer, or scrolled in the last 3 minutes. Each moment is shared among the sections then on screen by how many of the visible lines each holds, so the times of a note's headings add up to the time you spent reading it.

Nothing is written into your notes unless you ask for it ([Keep the heading ids in the note](#keep-the-heading-ids-in-the-note)). Each device keeps the times in its own local storage. They reach your other devices only once **Sync between devices** is turned on in the plugin's settings, on each of them: then they are written as bounded Markdown journals into the plugin data folder (`@Plugin sync data (DO NOT REMOVE)` by default), which the plugin adds to **Excluded files**. With sync off, no folder is created. It is a record for other plugins to read: [Advanced Note Composer](https://github.com/mnaoumov/obsidian-advanced-note-composer) uses it to sort headings by these times.

## See it

[Changelog](<./Topics/Changelog.md>) is a note with a few `##` entries. The first button switches the module on - it is off by default - and opens the note, which is when tracking starts:

```codescript-toolkit-button
---
caption: Show the heading times of "Changelog"
---
await require('/demoSetup.ts').showHeadingTimesFor(app, 'Topics/Changelog.md');
```

The headings that were already there say **before tracking**: the plugin did not see them being written, and it does not guess. Give it something to see:

```codescript-toolkit-button
---
caption: Add a new entry to "Changelog"
---
await require('/demoSetup.ts').addHeadingTo(app, 'Topics/Changelog.md');
```

```codescript-toolkit-button
---
caption: Edit the "1.1.0" entry
---
await require('/demoSetup.ts').editUnderHeading(app, 'Topics/Changelog.md', '1.1.0');
```

The new entry is **created** just now, and the edited one is **modified** just now, while the others keep what they had. Then scroll the note, wait a couple of seconds, and show the times again: the sections you had on screen are **seen**, and the time you spent on each is **spent**.

## See them beside each heading

The times can also be shown in the note itself, as a folded line beside each heading, in Reading view and Live Preview. It is off by default:

```codescript-toolkit-button
---
caption: Show the times beside each heading
---
await require('/demoSetup.ts').changeSettings(app, { isHeadingsModuleEnabled: true, shouldShowHeadingTimes: true });
```

Each heading of [Changelog](<./Topics/Changelog.md>) now carries a line such as `observed: created unknown · modified 2 hours ago · seen a few seconds ago · spent 12 min`; **spent** appears once the section has been on screen at all. Press it to unfold the full dates; hover it for the same in a tooltip. A line you unfold stays unfolded, as the note's own Properties panel does: when you come back to the note, after you edit it, and after Obsidian restarts, until you fold it. This is remembered on this device only, per note and by the heading the plugin is following, so it stays with a heading that moves or is renamed, and headings with the same text in one note unfold separately. A heading moved to another note starts folded there. The line is dashed and labelled **observed**, so a time the plugin recorded is never mistaken for a property written in an `advanced-metadata-cache` block ([16 Block metadata](<./16 Block metadata.md>)). It keeps up as you edit, scroll and sync, and nothing of it is written into the note: Source mode shows the note exactly as it is.

```codescript-toolkit-button
---
caption: Hide the times beside each heading (the default)
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowHeadingTimes: false });
```

## Set a created time by hand

A heading written before tracking began has no **created** time, and one pasted in from an older note is stamped with the time of the paste. When you know better, tell the plugin:

1. Put the cursor anywhere in the heading's section of [Changelog](<./Topics/Changelog.md>), say under `1.0.0`.
2. Run `Advanced Metadata Cache: Set created time of the heading at the cursor` from the Command Palette.
3. Type the date, and the time if you know it: `2024-03-15` or `2024-03-15 09:41`, in your local time. A time already recorded is filled in for you.

If your notes write dates another way, such as `2024-03-15 09.41.07`, put that format in the **Created time format** setting, in the [moment.js syntax](https://momentjs.com/docs/#/displaying/format/): `YYYY-MM-DD HH.mm.ss`. The prompt then accepts a time typed exactly in that format, besides the forms above, and fills in a recorded time in it.

The time is kept with the plugin's other heading times, and it syncs to your other devices the same way. It can fill an unknown time or move a known one **earlier**, but not later: when two devices disagree, the earliest created time wins, so a later one would be undone by the next sync. A time in the future is refused too. The command is there only while the **Headings** module is on. The note is changed only when it already keeps that heading's created time in its properties (see Keep the heading ids in the note below): the command then updates that value too, since a time written in the note wins over the plugin's.

## How a heading is recognized

Obsidian keeps no identity for a heading, so the module works it out by comparing each version of a note with the previous one:

1. A heading with the **same text** is the same heading, wherever it moved and whatever its level.
2. A heading whose **own text below it** is unchanged is the same heading, renamed.
3. A heading **in the same place** between the same neighbors is the same heading, renamed and edited.
4. Anything else is new.

So renaming a heading, moving a section, or renaming the note keeps the times. What it cannot tell apart: a heading deleted and the same text typed elsewhere (read as a move), and two headings with the same text that swap places.

## Keep the heading ids in the note

The times live outside the note, so they are lost with the plugin's local storage, and a heading the plugin did not see being written is **before tracking** forever. For the notes you choose, the plugin can keep each heading's id and its **created** time in the note itself:

```codescript-toolkit-button
---
caption: Keep the heading ids in the notes of the Topics folder
---
await require('/demoSetup.ts').changeSettings(app, { headingAnchorFolders: ['Topics'], isHeadingsModuleEnabled: true });
```

Edit [Changelog](<./Topics/Changelog.md>) again, then leave it for half a minute or open another note. Each heading now has a line under it such as `^charlie-delta`, and the note's properties hold the created times:

```markdown
---
advanced-metadata-cache:
  headings:
    charlie-delta:
      created: 2026-12-08T12:34:56
---

# alpha bravo
^charlie-delta
```

- **The heading text stays as it was**, so every `[[Changelog#alpha bravo]]` link keeps working. The `^charlie-delta` line is an ordinary Obsidian block id, so `[[Changelog#^charlie-delta]]` links to the heading too, with or without this plugin.
- **A heading carrying its id is that heading**, whatever you do to its text, and a section cut from one note and pasted into another keeps its created time. A copy pasted beside the original gets an id of its own.
- **A created time written in the note wins**, so you can correct one by hand.
- **Only created is written.** **modified** changes with every edit, and **seen** and **spent** with every look, so writing them would rewrite the note while you type; they stay in the plugin's record.
- **The note is written only when you are not editing it**: when it is not open in the editor, or after half a minute without a change.
- A note anywhere in the vault opts in on its own by carrying the `advanced-metadata-cache` property with a `headings` key. In the setting, a folder covers everything inside it, a single note, a glob such as `Journal/**/*.md` or a regular expression such as `/^Topics\//` works too, and `/` covers the whole vault.

```codescript-toolkit-button
---
caption: Stop writing heading ids into notes (the default)
---
await require('/demoSetup.ts').changeSettings(app, { headingAnchorFolders: [] });
```

Stopping leaves what was written in place: the ids are still valid block ids, and the plugin still reads them.

## What to know

- **Only notes you work on are tracked.** A note is tracked from the first time it is opened, created or changed while the module is on. A vault nobody is working in costs nothing.
- **Times are what this device saw.** A change made on another device is stamped when it arrives here, and each device keeps its own record of what it saw.
- **Changes made while Obsidian was closed** are caught on the next start and stamped with the note's modification time, the best time known for them.
- **Reading view is not measured** for **seen**: only the editor has the line positions to measure.

## Switching it off

```codescript-toolkit-button
---
caption: Switch the Headings module off (the default)
---
await require('/demoSetup.ts').changeSettings(app, { isHeadingsModuleEnabled: false });
```

The record stays on disk, so switching it back on later loses nothing that was recorded. See [04 Settings](<./04 Settings.md>) for the rest of the options.
