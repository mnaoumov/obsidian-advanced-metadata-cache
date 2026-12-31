import { HEADING_ANCHOR_PATH_SYNTAX_VERSION } from './modules/headings/heading-anchor-paths.ts';
import { DEFAULT_PLUGIN_DATA_FOLDER } from './persistence/storage-paths.ts';

export class PluginSettings {
  /**
   * The frontmatter key under which a note lists its own properties whose values name it:
   * `aliasProperties: [documentId, obj.key]` names the note by its `documentId` and by `obj.key`, so a
   * value is written once, as a property, rather than copied into `aliases` as well.
   *
   * A separate key rather than references inside `aliases` (`$documentId`), because `aliases` would then
   * show the literal `$documentId` wherever this plugin is off. An empty value turns the source off. It is
   * read only while {@link PluginSettings.isTitlesModuleEnabled} is on.
   */
  public aliasPropertiesPropertyName = 'aliasProperties';

  /**
   * The properties of a metadata fence whose VALUES the folded line of its panel shows, as `created 2020-05-01 ·
   * updated 2026-12-01 · +3 more`: exact names, or patterns in which `*` stands for any run of characters, matched
   * case-sensitively over the whole name, the same way {@link PluginSettings.datePropertyNames} is matched. Shown in
   * the order of the entries, and in the fence's order within one entry.
   *
   * Empty by default, which keeps the line naming the properties (`Metadata: status, due`). Read by the
   * `Block metadata` module only, when a panel renders.
   */
  public blockMetadataSummaryPropertyNames: string[] = [];

  /**
   * The code block languages whose content is markdown, so the links and embeds written inside count like any
   * other: exact names, or patterns in which `*` stands for any run of characters (`ad-*`), matched
   * case-sensitively over the whole language. Other plugins add theirs through the API.
   *
   * Empty by default, so nothing changes until the user or a plugin names a language. Read by the
   * `Code block links` module only.
   */
  public codeBlockLinkLanguages: string[] = [];

  /**
   * Groups of words that mean one name, such as `['Alexander', 'Alex', 'Sasha']`: a search by one form finds a note
   * whose name parts, the properties of {@link PluginSettings.titleNamePatterns}, hold another. A form may stand in
   * several groups, and then finds the notes of all of them.
   *
   * Empty by default, because which short forms are usual depends on the language and on the user. What it builds only
   * helps the Quick switcher and the `[[` autocomplete: it is no title, and no lookup by name answers with it. It is
   * read only while {@link PluginSettings.isTitlesModuleEnabled} is on.
   */
  public commonAliases: string[][] = [];

  /**
   * The frontmatter properties whose values are dates whatever type `types.json` assigns them: exact names,
   * or patterns in which `*` stands for any run of characters, matched case-sensitively over the whole name.
   *
   * The default is the camelCase convention (`date`, `birthDate`, `startDate`). A property whose assigned
   * type is `date` or `datetime` is a date property without being listed here. Read by the `Properties`
   * module only.
   */
  public datePropertyNames: string[] = ['date', '*Date'];

  /**
  The IANA zone used by UTC queries for zoneless values; empty follows the device zone.
  */
  public defaultTimeZone = '';

  /**
   * The notes whose headings carry their ids in the note itself: each heading gets its id as a block id on the line
   * after it (`^charlie-delta`) and its `created` time in the note's properties, under
   * `advanced-metadata-cache.headings`. Entries take the `PathSettings` syntax of `@mnaoumov/obsidian-lib`: plain
   * paths (a folder covers its subfolders), globs and `/regular expressions/flags`, case-insensitive; `/` alone covers
   * the whole vault. A note that already carries that property is written whatever this says, so a note can opt in
   * on its own.
   *
   * Empty by default: nothing is ever written into a note unless asked. Read only while
   * {@link PluginSettings.isHeadingsModuleEnabled} is on.
   */
  public headingAnchorFolders: string[] = [];

  /**
   * The syntax {@link PluginSettings.headingAnchorFolders} is saved in. A record without it holds the folder names
   * of version 1, converted on load.
   */
  public headingAnchorPathSyntaxVersion = HEADING_ANCHOR_PATH_SYNTAX_VERSION;

  /**
   * A `moment` format string, such as `YYYY-MM-DD HH.mm.ss`, that `Set created time of the heading at the cursor`
   * accepts besides its built-in forms (`YYYY-MM-DD`, `YYYY-MM-DD HH:mm`, `YYYY-MM-DD HH:mm:ss`), read strictly, and
   * prefills its prompt in.
   *
   * Empty by default: the built-in forms only. Read only while {@link PluginSettings.isHeadingsModuleEnabled} is on.
   */
  public headingCreatedTimeFormat = '';

  public isBacklinksModuleEnabled = true;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isBlockMetadataModuleEnabled = false;

  /**
   * ON by default, unlike most modules added after the one this plugin was created for, because it does nothing
   * until a language is listed in {@link PluginSettings.codeBlockLinkLanguages} or registered by another plugin:
   * off, every such plugin would first have to ask its user to come here and switch it on.
   */
  public isCodeBlockLinksModuleEnabled = true;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isExternalLinksModuleEnabled = false;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isHeadingsModuleEnabled = false;

  /**
  HTML indexing reads notes; off until requested.
  */
  public isHtmlModuleEnabled = false;

  /**
   * ON by default, unlike most modules added after the one this plugin was created for, because it is a label
   * source other plugins read: off, every such plugin would first have to ask its user to come here and switch it
   * on. It costs one read of the metadata cache Obsidian already holds per note at startup, and reads no note.
   */
  public isLinkTextsModuleEnabled = true;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isNamesModuleEnabled = false;

  /**
  Supplies non-native metadata only when extensions are configured or a plugin registers a parser.
  */
  public isNonMarkdownModuleEnabled = true;

  /**
   * ON by default, unlike every other module added after the one this plugin was created for, because it
   * costs nothing until another plugin registers a property for it to index — and off, every such plugin
   * would first have to ask its user to come here and switch it on.
   */
  public isPropertiesModuleEnabled = true;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isTagsModuleEnabled = false;

  /**
   * Off by default, like every module added after the one this plugin was created for.
   */
  public isTitlesModuleEnabled = false;

  /**
   * Off by default, like every module added after the one this plugin was created for. It reads every note once when
   * it starts, which a user who never opens the `Unlinked mentions` section should not pay for.
   */
  public isUnlinkedMentionsModuleEnabled = false;

  /**
  Exact non-native extensions parsed as Markdown; empty until the user chooses them.
  */
  public markdownFileExtensions: string[] = [];

  /**
   * The folder the next **Move** puts this plugin's synchronized state in: heading times and registered property
   * names, under its own `advanced-metadata-cache` subfolder.
   *
   * Synchronized with the other settings, but it only says where to go: saving it moves nothing. Whether a device
   * synchronizes at all, and where its stores are anchored, is that device's own choice, kept in its local storage. A
   * device that never turns sync on creates no folder.
   */
  public pluginDataFolder = DEFAULT_PLUGIN_DATA_FOLDER;

  public shouldAutomaticallyRefreshBacklinkPanels = false;

  /**
   * Whether a note's titles are offered by the `[[` autocomplete, alongside its own name and its
   * `aliases`.
   *
   * **Off by default, and that default is the contract.** `getLinkSuggestions()` is published as a
   * REPLACEMENT for Obsidian's own — the README says so, the demo vault says so, and
   * `plugin-api-calls.cross-platform.integration.test.ts` asserts the two arrays are the same length.
   * Offering titles makes it answer a DIFFERENT question, which is a user-visible feature rather than a
   * faster answer to the same one, so it is something a user asks for rather than something they get.
   *
   * It is read only while BOTH {@link PluginSettings.isNamesModuleEnabled} and
   * {@link PluginSettings.isTitlesModuleEnabled} are on: the first owns the array, and the second is
   * what makes a title a name at all.
   */
  public shouldOfferTitlesInLinkSuggestions = false;
  /**
   * Whether each heading shows the `headings` module's recorded times in Reading view and Live Preview, as a folded,
   * read-only line. Read only while {@link PluginSettings.isHeadingsModuleEnabled} is on, which records them.
   */
  public shouldShowHeadingTimes = false;

  public shouldShowProgressBarOnLoad = true;

  /**
   * The name patterns whose built names name a note, alongside its title properties: each a list of
   * properties (`['lastName', 'firstName']`) whose values are joined with spaces, once per language their
   * values list. The part `file.basename` is the note's own file name without the extension.
   *
   * Empty by default, because a pattern names the user's own properties and no default would be anybody's.
   * It is read only while {@link PluginSettings.isTitlesModuleEnabled} is on.
   */
  public titleNamePatterns: string[][] = [];

  /**
   * The frontmatter properties whose values name a note, alongside its own name and its `aliases`.
   *
   * Plural, and defaulting to `title` rather than to nothing: a plugin that turned `title` on for
   * everyone would silently widen what counts as a name, but a module whose whole subject IS titles has
   * no such problem. It is read only while {@link PluginSettings.isTitlesModuleEnabled} is on, so the
   * default costs a vault nothing until the module is switched on.
   */
  public titlePropertyNames: string[] = ['title'];
}
