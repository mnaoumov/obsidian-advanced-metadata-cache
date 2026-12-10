# Heading times

Obsidian records when a **note** was created and modified, but nothing about the headings inside it. A long note that collects entries over time - a changelog, a log, a set of merged daily notes - cannot be sorted by when each section was written, because nothing knows.

The **Headings** module keeps that record. For every heading of a note it tracks:

- **created** - when the heading first appeared;
- **modified** - when its section last changed: its text, its level, or anything under it, subheadings included. Moving a whole section elsewhere in the note does not count;
- **seen** - when its own section was last on screen in the editor, for a couple of seconds, while the window had focus.

Nothing is written into your notes. Each device keeps the times in its own local storage. They reach your other devices only once **Sync between devices** is turned on in the plugin's settings, on each of them: then they are written as bounded Markdown journals into the plugin data folder (`@Plugin sync data (DO NOT REMOVE)` by default), which the plugin adds to **Excluded files**. With sync off, no folder is created. It is a record for other plugins to read: [Advanced Note Composer](https://github.com/mnaoumov/obsidian-advanced-note-composer) uses it to sort headings by these times.

## See it

[Changelog](<./Topics/Changelog.md>) is a note with a few `##` entries. The first button switches the module on - it is off by default - and opens the note, which is when tracking starts:

```code-button
---
caption: Show the heading times of "Changelog"
---
await require('/demoSetup.ts').showHeadingTimesFor(app, 'Topics/Changelog.md');
```

The headings that were already there say **before tracking**: the plugin did not see them being written, and it does not guess. Give it something to see:

```code-button
---
caption: Add a new entry to "Changelog"
---
await require('/demoSetup.ts').addHeadingTo(app, 'Topics/Changelog.md');
```

```code-button
---
caption: Edit the "1.1.0" entry
---
await require('/demoSetup.ts').editUnderHeading(app, 'Topics/Changelog.md', '1.1.0');
```

The new entry is **created** just now, and the edited one is **modified** just now, while the others keep what they had. Then scroll the note, wait a couple of seconds, and show the times again: the sections you had on screen are **seen**.

## See them beside each heading

The times can also be shown in the note itself, as a folded line beside each heading, in Reading view and Live Preview. It is off by default:

```code-button
---
caption: Show the times beside each heading
---
await require('/demoSetup.ts').changeSettings(app, { isHeadingsModuleEnabled: true, shouldShowHeadingTimes: true });
```

Each heading of [Changelog](<./Topics/Changelog.md>) now carries a line such as `observed: created unknown · modified 2 hours ago · seen a few seconds ago`. Press it to unfold the full dates; hover it for the same in a tooltip. A line you unfold stays unfolded, as the note's own Properties panel does: when you come back to the note, after you edit it, and after Obsidian restarts, until you fold it. This is remembered on this device only, per note and by the heading the plugin is following, so it stays with a heading that moves or is renamed, and headings with the same text in one note unfold separately. A heading moved to another note starts folded there. The line is dashed and labelled **observed**, so a time the plugin recorded is never mistaken for a property written in an `advanced-metadata-cache` block ([16 Block metadata](<./16 Block metadata.md>)). It keeps up as you edit, scroll and sync, and nothing of it is written into the note: Source mode shows the note exactly as it is.

```code-button
---
caption: Hide the times beside each heading (the default)
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowHeadingTimes: false });
```

## How a heading is recognized

Obsidian keeps no identity for a heading, so the module works it out by comparing each version of a note with the previous one:

1. A heading with the **same text** is the same heading, wherever it moved and whatever its level.
2. A heading whose **own text below it** is unchanged is the same heading, renamed.
3. A heading **in the same place** between the same neighbors is the same heading, renamed and edited.
4. Anything else is new.

So renaming a heading, moving a section, or renaming the note keeps the times. What it cannot tell apart: a heading deleted and the same text typed elsewhere (read as a move), and two headings with the same text that swap places.

## What to know

- **Only notes you work on are tracked.** A note is tracked from the first time it is opened, created or changed while the module is on. A vault nobody is working in costs nothing.
- **Times are what this device saw.** A change made on another device is stamped when it arrives here, and each device keeps its own record of what it saw.
- **Changes made while Obsidian was closed** are caught on the next start and stamped with the note's modification time, the best time known for them.
- **Reading view is not measured** for **seen**: only the editor has the line positions to measure.

## Switching it off

```code-button
---
caption: Switch the Headings module off (the default)
---
await require('/demoSetup.ts').changeSettings(app, { isHeadingsModuleEnabled: false });
```

The record stays on disk, so switching it back on later loses nothing that was recorded. See [04 Settings](<./04 Settings.md>) for the rest of the options.
