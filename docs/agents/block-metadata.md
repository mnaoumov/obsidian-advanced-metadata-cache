# The `block-metadata` module

## The `block-metadata` module: a fence describes the section above it, read from text, never written back

`block-metadata-parser.ts` reads fenced code blocks of the fixed language `advanced-metadata-cache` from the `code`
SECTIONS of a note's cache, so only top-level fences count, as for `code-block-links` (whose `findFencedCodeBlocks` it
reuses). The content goes through Obsidian's own `parseYaml`, then a JSON copy, so a date is a string as in frontmatter
and nothing handed out shares an object with the index. A fence whose YAML throws or is not a mapping is LISTED, with
`properties: null` and the reason, never dropped.

**The target is the nearest preceding section that is not itself a metadata fence.** That makes a fence right under a
heading describe that heading with no block id, and it is the one rule that survives a heading sort, a section move and
`Advanced Note Composer`'s merge and split, which all carry a heading's lines along. Two fences in a row share a target;
a fence after nothing but the frontmatter has `target: null`. The target's `^block-id` is reported, never required.
The alternatives were weighed and rejected: the block after the fence detaches on every insert above it, the enclosing
section cannot describe a paragraph, an id inside the YAML makes the common case need an id, and a short alias language
risks claiming a language another plugin renders.

`BlockMetadataIndex` is owned by the plugin, like `LinkTextIndex`, because `onBlockMetadataChanged` subscriptions must
outlive the module; `BlockMetadataComponent` builds it (only notes whose cache lists a `code` section are read) and
clears it at both edges, notifying `null`. `changed` hands over the text, so an edit reads nothing; `setPath` notifies
only when the note's fences really changed. Nothing is persisted. Off by default. While on, the component registers its language with `CodeBlockLanguages`, so a `[[link]]` value is a real link through `code-block-links` (backlinks, graph, rename updates), which is what a heading's `related` and `links` fields need; with `code-block-links` off it is text, as in any code block.

**The fence renders as a folded, read-only properties panel in Reading view and Live Preview** (`block-metadata-panel.ts`,
styled in `src/styles/main.scss`); Source mode keeps the YAML, since Obsidian runs no code block processor there. A code
block processor is a core-global registration keyed by language, and registering a language that is still registered
throws. So the processor goes through `obsidian-lib`'s `PluginMarkdownCodeBlockProcessorRegistrar` with
`BlockMetadataComponent` as its `lifetimeOwner`: switching the module off removes it from Obsidian's language map, and
the fence is a plain code block again. Never register it through the plugin: it would outlive the module, and the next
switch-on would throw. The panel parses the fence's own `source` with `parseBlockMetadataProperties`, the reader the
index uses, rather than asking the index, which may not be built when Obsidian renders. The folded line is
`getBlockMetadataSummaryText`: with `blockMetadataSummaryPropertyNames` empty (the default) or none of its entries in
the fence, it names the properties; otherwise it shows the matching values (`created 2020-05-01 · +3 more`), as plain
text, so a press on it still only folds. The setting is read at each render, so its row re-renders the open Reading
views through `rerenderPreviews` with the language; Live Preview widgets pick it up at their next render. It never falls
back to the `headings` module's recorded times: a value shown in the panel is one written in the fence. Which values are links is
`block-metadata-links.ts`, a port of the function Obsidian 1.16's Properties panel runs for a `text` value and each list
pill (wikilink, markdown link, bare URL with no space, e-mail address; an embed is none), so the panel reads like note
properties: re-port it from `obsidian-unminified` rather than inventing a rule. Beyond that rule, `parseBlockMetadataValueParts` reads embeds and values holding several links the way `Frontmatter Markdown Links` renders properties (issue #15), with `obsidian-lib`'s `parseLinks`: the Obsidian rule decides only a value where `parseLinks` finds at most one link spanning all of it, because that rule reads `[[a]] and [[b]]` as ONE wikilink; an embed is a link to its target, and an external link whose scheme could run code stays text on both paths. `code-block-links` needs nothing for these: Obsidian's worker already finds every link and embed in the fence. A link to a note is an `a.internal-link`
whose own click handler calls `openLinkText`, because Reading view and Live Preview route link clicks differently; an
external one is an `a.external-link` opened with `window.open(href, '_blank')`, as the Properties panel does, with
propagation stopped so Reading view's own handler does not open it twice. A value that is wholly one valid `YYYY-MM-DD` date (discussion 12) gets the button Obsidian's `date` property widget shows (`lucide-link`, `Open daily note`), only while `internalPlugins.getEnabledPluginById('daily-notes')` answers, read at render and again at the click, which calls that plugin's own `getDailyNote` (it creates the note from the template) and opens it in `getLeaf(isModEvent)`, exactly as the widget does; a date with a time gets none, as a `datetime` property gets none. It is decided by the value's shape, like the links, not by the property's assigned type. A quoted markdown link to a note in the fence
reaches `resolvedLinks` through `code-block-links` like a wikilink; the desktop suite pins that. `block-metadata-panel.desktop.integration.test.ts` pins all three views and the off/on cycle.
**A panel comes back the way it was left, on the model of the core Properties panel.** Obsidian keeps a note's folds,
the Properties fold among them (the fold at line 0), in the vault's local storage, `<appId>-note-fold-<path>`, through
`app.foldManager` (read in the `obsidian-versions` `app.js`): per note, per device, kept across a restart and any YAML
edit, since it names a position rather than a content, and not moved on a rename. A `NoteFoldState`
(`src/note-fold-state.ts`, from `createOrdinalNoteFoldState`), owned by the component, does the same through `app.saveLocalStorage` under
`advanced-metadata-cache:block-metadata-unfolded-v1`: note path to the ORDINALS of the unfolded fences, the how-many-th
metadata fence of the note (`getFenceOrdinal` over `getSectionInfo`'s text, skipping a fence shown inside another code
block). Adding or removing a metadata fence above one shifts the ordinals, as an edit above a folded heading shifts
Obsidian's line-keyed folds: a stated limit. A fence with no section info (some embeds) is neither restored nor
recorded. Only unfolded fences are stored; rename carries (core does not), delete drops, switching the module off keeps
the state, and the next start prunes notes that no longer exist. The first version (discussion 6) kept the state in
memory keyed by the fence text, so it forgot the fold on a restart and on any YAML edit; that is why it was replaced.
The panel reads the state through `isOpen` and reports the `<details>` `toggle` through `onOpenChange`; the desktop
panel suite pins unfold, open another note, back, and a YAML edit plus a module off and on.
The summary's `mousedown` is cancelled (`keepFocusOnPress`): a `<summary>` is focusable, so a press on it took focus out
of the Live Preview editor, and on a phone that closes the on-screen keyboard. The `click` still folds and unfolds it.
`block-metadata-panel-focus.cross-platform.integration.test.ts` pins that the contenteditable keeps focus through an
open and a close, with a real touch tap on Android; it fails without the cancel.

**In the editor the fence highlights as YAML**, through `BlockMetadataSyntaxHighlightingComponent`, a child of
`BlockMetadataComponent` built on `obsidian-lib`'s `SyntaxHighlightingComponent`: it defines the language in the
CodeMirror 5 mode registry as the `yaml` mode, which is what Obsidian's editor resolves a fence's language through, and
removes it when the module goes off. No Prism grammar is registered, because no view shows the raw fence through Prism:
Reading view and Live Preview render the panel. The panel suite pins the YAML token classes in Source mode and their
absence with the module off.

**`Add heading property` writes the fence from the EDITOR's text, never the cache** (issue #16), because the cache may be
behind what was just typed. `planAddHeadingProperty` (`heading-property.ts`) takes the nearest ATX heading at or above
the cursor, outside the frontmatter and fenced code, and the first metadata fence under it with only blank lines between
(the fence `findBlockMetadata` reads as that heading's; fences recognized as the parser does, top-level only). It reuses
an empty last line of that fence, else inserts one before the closing fence; with no fence it inserts heading, blank
line, fence, empty line, fence, plus a blank line before text that followed the heading. `AddHeadingPropertyCommandHandler`
is registered by `BlockMetadataComponent` with itself as `lifetimeOwner`. The suggest it opens, `HeadingPropertySuggest`,
is `obsidian-lib`'s `CommandEditorSuggest`, registered by the PLUGIN, since an editor suggest cannot be taken back; it
has no text trigger (D1 of the task: nothing opens while typing in a fence), so only the command opens it and it is
inert with the module off. Names come from `metadataCache.getAllPropertyInfos()` and values from
`getFrontmatterPropertyValuesForKey`, ranked by Obsidian's `prepareFuzzySearch` and `sortSearchResults` with ties by
occurrences; fence-only names are not offered, because the index has no vault-wide name list. Choosing a name writes
`name:` and a space, or `name:` and an indented `-` item for a `multitext`/`tags`/`aliases` type (assigned type first), and reopens the
suggest for values. `formatYamlValue` writes a value plain only when `parseYaml` reads it back as the same text, number or
boolean, and through `stringifyYaml` otherwise. The mock `prepareFuzzySearch` scores differently from Obsidian, so a unit
test must not pin the order of two fuzzy matches. `add-heading-property.desktop.integration.test.ts` drives the whole
flow with trusted key presses in Live Preview.

**Bases formula functions read the index, and are the plugin's, not the module's** (discussion 19). `block-metadata-formula-functions.ts` builds `file.blockMetadata()`, `file.blockProperty(name)` and `file.hasBlockProperty(name, value?)` with `obsidian-lib`'s `createFormulaFunction`, as `FileValue` instance functions; the receiver names its note through `FileValue.toString()`, the public path. Obsidian's registry (`registerInstanceFunc`) is emptied only by the owning PLUGIN's unload and `obsidian-lib` offers no unregister, so the plugin registers them for its whole life and they answer `null` while the module is off, through the API's `getBlockMetadata`. No name collides with Obsidian 1.16's core functions; `removeForType` deletes by name, so a later plugin registering the same name loses its function when this one unloads. Bases keeps each row's formula results (`cachedFormulaOutputs` per entry) until its note is scanned again, and scans only while the view is SHOWN. An edit needs nothing: Bases' queue scans the note after the `changed` that updated the index. A whole-index change (build end, module off) changes answers with no note event, so the plugin's `onChange(null)` listener runs `refreshOpenBases` (`open-bases-refresh.ts`), which clears an open `bases` leaf's internal `controller.queryState` and calls `update()`, shape-checked. A base embedded in a note is not reached: a stated limit. `block-metadata-formula-functions.cross-platform.integration.test.ts` pins all of it, and its off phase fails without the refresh; it reveals the base's tab first, because a background base never re-scans.
