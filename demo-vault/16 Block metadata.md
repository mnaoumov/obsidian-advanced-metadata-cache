# Block metadata

Properties describe a whole note. Sometimes one heading or one paragraph needs properties of its own: a task's status, its owner, a due date. The **Block metadata** module reads a code block of the language `advanced-metadata-cache` placed right under that heading or block. Its YAML is written like a note's properties:

````md
## Cut the release

```advanced-metadata-cache
status: open
due: 2026-12-01
```
````

The block describes the heading or block right above it. Two such blocks in a row describe the same one. A block right under the properties describes nothing, because the properties are the note's own place. When you sort, move, merge or split headings, the block travels with its heading, because it sits among the heading's own lines.

## See it

[Release plan](<./Materials/16 Block metadata/Release plan.md>) gives each of its headings a status, and one paragraph a status of its own. [Launch checklist](<./Materials/16 Block metadata/Launch checklist.md>) has one more open heading.

```codescript-toolkit-button
---
caption: Which blocks are open?
---
await require('/demoSetup.ts').showBlockMetadata(app, { path: 'Materials/16 Block metadata/Release plan.md', propertyName: 'status', value: 'open' });
```

The button switches the module on if it is off. Change `open` to `done` in one of those blocks and ask again: the answer follows the edit.

## Add a property without typing the block

You don't have to write the block by hand. In Source mode or Live Preview:

1. Put the cursor on a heading of [Launch checklist](<./Materials/16 Block metadata/Launch checklist.md>), or anywhere in its section.
2. Run `Advanced Metadata Cache: Add heading property` from the Command Palette.
3. Pick a property name from the list, or type a new one and press Enter.
4. Pick a value from the list, or type it.

The command adds the property to the heading's block, the first `advanced-metadata-cache` block right under the heading, and creates that block when the heading has none. The names come from your notes' properties, the most used first, as the core `Add file property` command offers them. The values are the ones your notes already give that property. A list property, such as `tags` or `aliases` or one whose type is **List**, gets its value on a `-` line under its name. A value that would read as something else in YAML, such as a link `[[Release plan]]`, is quoted for you. Press Esc to close the list and type the rest yourself. The command is there only while the module is on.

## Use it in a base

A base can filter, sort and show notes by the properties of their blocks, with three functions you can use on any note in a base formula or filter:

1. `file.blockProperty("status")` lists every value of `status` across the note's blocks. A list value gives each of its members.
2. `file.hasBlockProperty("status", "open")` tells whether one of the note's blocks has `status: open`. A value is matched as a property value is: `channel: [forum, discord]` matches `forum`. Leave the value out to ask whether any block has `status` at all.
3. `file.blockMetadata()` lists the note's blocks, each with its `properties`, the `heading` text or `blockId` of what it describes, and its `line`, counted from 0.

[Open blocks](<./Materials/16 Block metadata/Open blocks.base>) lists the notes above that have a status, with their statuses and whether one is open:

```yaml
filters:
  and:
    - file.inFolder("Materials/16 Block metadata")
    - file.hasBlockProperty("status")
formulas:
  statuses: file.blockProperty("status")
  open: file.hasBlockProperty("status", "open")
  blocks: file.blockMetadata().length
```

A row of a base is still a note: a block is never a row of its own. While the module is off, the three functions answer nothing (empty cells), and an open base fills in again when you switch it back on. The plugin refreshes open base tabs when the module starts or stops. A base embedded in a note catches up the next time you edit a note it lists or open it again.

## What it is for

Other plugins read the blocks through the API: one note's blocks, every block naming a property and value across the vault, and a notice whenever they change. A value is matched the way a property value is: `status: open` matches `open`, and `channel: [forum, discord]` matches `forum`. A block whose YAML does not parse is still listed, with the parser's message. A link to a note written as a value, quoted as in a property (`related: "[[Release plan]]"` or `related: "[Release plan](Release%20plan.md)"`), is a real link: it shows in backlinks and the graph, and a rename updates it, as long as the **Code block links** module is on, which it is by default. A link to a web page (`docs: "[Docs](https://example.com)"` or a bare `https://example.com`) is not counted anywhere, just as Obsidian counts no web link in a note.

While the module is on, Reading view and Live Preview show the block as a compact panel, folded to one line that names its properties. Click that line to unfold the properties. A panel you unfold stays unfolded, as the note's own Properties panel does: when you come back to the note by back and forward or by opening it again, after you edit its properties, and after Obsidian restarts, until you fold it. Like Properties, this is remembered on this device only. The plugin remembers each block by its place among the note's metadata blocks (the first, the second and so on), so adding or removing a metadata block above it moves the remembered state to its neighbor. A value that is wholly one link (a wikilink, a markdown link, a bare URL or an e-mail address) shows and opens as it would in the note's own Properties panel: a link to a note opens the note, a web link opens in the browser. Embeds and values holding several links show as `Frontmatter Markdown Links` shows them in note properties, with no other plugin needed: an embed such as `![[Release plan]]` or `![Screenshot](https://example.com/shot.png)` is a link to what it embeds, and in `[[Release plan]] and [Docs](https://example.com)` each link is its own link, with the text between them kept as text. Like any link in the block, a link to a note written this way shows in backlinks while the **Code block links** module is on. The first heading of [Release plan](<./Materials/16 Block metadata/Release plan.md>) has both: unfold its panel in Reading view. A value that is wholly one date, such as `due: 2026-12-01`, gets the same small link button a date property gets in the Properties panel while the core **Daily notes** plugin is on: it opens that day's daily note, and creates it from your daily note template if it does not exist yet. A date with a time gets no button, as in the Properties panel. Source mode shows the YAML, highlighted as YAML, and that is where you edit it. With the module off, the block is an ordinary code block again.

To see some values without unfolding, list those properties in the **Values in the folded line** setting, for example `created` and `updated`. The folded line then reads `created 2020-05-01 · updated 2026-12-01 · +3 more`: each listed property the block holds, by name and value, then how many others it has. A link shows its text, and a list its members. An entry can be a pattern such as `*Date`, matched the way **Date properties** matches. A block holding none of the listed properties keeps the line that names its properties. The setting is empty by default.

## What it costs

The module reads only notes that contain code blocks, once when it starts, in the background. After that it reads the text Obsidian hands over with each edit. Nothing is kept on disk. It is **off by default**, like most modules.
