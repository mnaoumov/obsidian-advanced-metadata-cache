/**
 * @file
 *
 * The per-file forward read behind the `Titles` module: what a note's configured name-bearing
 * frontmatter properties say it is called.
 *
 * It is the mirror of `../names/name-index.ts`, and deliberately the opposite shape in both axes:
 *
 * - **Forward**, `file -> titles`, not `name -> paths`. The reverse direction is the name index's, and
 *   it consumes this one; a caller holding its own forward index of the vault wants this one.
 * - **Deferred**, memoized on first use per path, not built eagerly. A forward answer HAS a "first use for
 *   this path" to memoize on, which is precisely what a reverse lookup lacks — and deferral sidesteps
 *   the metadata cache being unpopulated when a plugin loads, since a title read before the cache can
 *   answer would simply be wrong and no later event would say so for a file already parsed.
 *
 * Nothing here normalizes a title. The values come back exactly as they were typed, because a consumer
 * that renders them needs the user's own casing and spacing; the name index normalizes on its own way
 * in, the same way it does for a basename and an alias.
 *
 * A title comes from one of two SOURCES. A title property's value is a title as it stands. A name
 * pattern is a list of properties (`[lastName, firstName]`) whose values are joined into a name that
 * nobody wrote down: a person note keeps only its name parts, and every other order and form is built
 * here. A part may hold several forms keyed by language (`{Наумов: [ru, uk], Naumov: [en]}`), and a
 * pattern then runs once per language with no fallback between them, so no name mixing two languages
 * is ever built. One part is no property: {@link FILE_BASENAME_PART} is the note's own file name, so
 * `[distro, file.basename]` needs no title property repeating it. A note may also name its own title
 * properties, in a list under the configured key (`aliasProperties: [documentId, obj.key]`), so a value
 * written once as a property also names the note.
 *
 * Every property is read by PATH: a key holding a dot is read as it stands when the note has it, and
 * otherwise each dot steps into a nested mapping, so `obj.key` reads `obj: {key: alpha}`.
 */

import type { ReadonlyPluginSettings } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import type {
  App,
  FrontMatterCache,
  TFile
} from 'obsidian';

import { normalizeLinkName } from '@mnaoumov/obsidian-lib/link-name';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { PluginSettings } from '../../plugin-settings.ts';
import type { CommonAliasLookup } from './common-aliases.ts';

import { createCommonAliasLookup } from './common-aliases.ts';

/**
 * The name pattern part that stands for the note's own file name without the extension, spelled as Bases spells it.
 *
 * Reserved inside a pattern: a property of the same path (`file: {basename: alpha}`) is never read there, so one
 * pattern means the same thing in every note. Everywhere else the path is a property's, as any other is.
 */
const FILE_BASENAME_PART = 'file.basename';

/**
 * What {@link readTitles} reads one note's titles from.
 */
export interface ReadTitlesParams {
  /**
   * The note's file name without the extension, for the patterns holding {@link FILE_BASENAME_PART}.
   */
  readonly fileBasename: string;

  /**
   * The note's frontmatter, or nothing when it has none.
   */
  readonly frontmatter: FrontMatterCache | undefined;

  /**
   * The properties whose values count as titles, and the name patterns.
   */
  readonly sources: TitleSources;
}

/**
 * Called after the settings changed what {@link TitleIndex} answers, with `null`: any note's names may be other ones.
 */
export type TitlesChangedListener = (paths: null) => void;

/**
 * Where a note's titles are read from.
 */
export interface TitleSources {
  /**
   * The frontmatter key under which a note lists its own title properties, or an empty string when notes
   * cannot list any.
   */
  readonly aliasPropertiesPropertyName: string;

  /**
   * The name patterns, each a list of the properties whose values are joined into one name;
   * {@link FILE_BASENAME_PART} among them is the note's file name.
   */
  readonly namePatterns: readonly (readonly string[])[];

  /**
   * The properties whose values are titles as they stand.
   */
  readonly propertyNames: readonly string[];
}

interface BuildNamesParams {
  /**
   * When given, every property part also holds the other forms its own forms stand for.
   */
  readonly commonAliasLookup?: CommonAliasLookup;
  readonly fileBasename: string;
  readonly frontmatter: FrontMatterCache;
  readonly namePattern: readonly string[];
}

interface NamePart {
  readonly languageForms: ReadonlyMap<string, readonly string[]>;
  readonly plainForms: readonly string[];
}

/**
 * The names read from one note, and the frontmatter they were read from.
 */
interface NamesMemo {
  readonly frontmatter: FrontMatterCache | undefined;
  readonly names: readonly string[];
}

interface ReadCommonAliasNamesParams extends ReadTitlesParams {
  readonly commonAliasLookup: CommonAliasLookup;
}

interface TitleIndexConstructorParams {
  readonly app: App;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

/**
 * The settings the {@link TitleSources} are read from, as they stood when the sources were read.
 */
interface TitleSourceSettings {
  readonly aliasPropertiesPropertyName: string;
  readonly isTitlesModuleEnabled: boolean;
  readonly titleNamePatterns: readonly (readonly string[])[];
  readonly titlePropertyNames: readonly string[];
}

/**
 * The {@link TitleSources}, and what they were read from.
 */
interface TitleSourcesMemo {
  readonly settings: TitleSourceSettings;
  readonly sources: TitleSources;
}

/**
 * Answers what a note's own frontmatter says it is called.
 */
export class TitleIndex {
  private readonly app: App;
  private readonly commonAliasNames = new Map<string, NamesMemo>();
  private readonly listeners = new Set<TitlesChangedListener>();
  private memoizedCommonAliasesKey: null | string = null;
  private memoizedSources: null | TitleSources = null;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private readonly titles = new Map<string, NamesMemo>();
  private titleSourcesMemo: null | TitleSourcesMemo = null;

  public constructor(params: TitleIndexConstructorParams) {
    this.app = params.app;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Forgets every memoized answer.
   *
   * The module's component calls it at both of its edges, because nothing invalidates this index while
   * the module is off: a note whose `title` changed during that time has no event left to replay.
   */
  public clear(): void {
    this.titles.clear();
    this.memoizedSources = null;
    this.commonAliasNames.clear();
    this.memoizedCommonAliasesKey = null;
  }

  /**
   * The names the common aliases give notes beyond the ones written in them: what the name patterns would build if
   * each name part also held the other forms of its groups.
   *
   * Never part of {@link TitleIndex.getTitles}: see `common-aliases.ts`. Asked for many files at once, because a search
   * asks about the whole vault at each key press, and the settings are read and compared once per call.
   *
   * @param files - The files to read.
   * @returns The names of each file that has any. Empty while the module is off.
   */
  public getCommonAliasNames(files: readonly TFile[]): Map<TFile, readonly string[]> {
    const namesByFile = new Map<TFile, readonly string[]>();
    const sources = this.getTitleSources();
    const groups = this.getCommonAliasGroups();

    if (groups.length === 0) {
      return namesByFile;
    }

    const commonAliasesKey = this.getSettingsKey();

    if (this.memoizedCommonAliasesKey !== commonAliasesKey) {
      this.commonAliasNames.clear();
      this.memoizedCommonAliasesKey = commonAliasesKey;
    }

    const commonAliasLookup = createCommonAliasLookup(groups);

    for (const file of files) {
      let names = this.commonAliasNames.get(file.path)?.names;

      if (!names) {
        const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
        names = readCommonAliasNames({
          commonAliasLookup,
          fileBasename: file.basename,
          frontmatter,
          sources
        });
        this.commonAliasNames.set(file.path, { frontmatter, names });
      }

      if (names.length > 0) {
        namesByFile.set(file, names);
      }
    }

    return namesByFile;
  }

  /**
   * The key of everything the settings decide about this index's answers: while it is the same, only a note's own change
   * can change its names.
   *
   * @returns The key.
   */
  public getSettingsKey(): string {
    return JSON.stringify([this.getTitleSources(), this.getCommonAliasGroups()]);
  }

  /**
   * The name patterns whose built names currently count as titles.
   *
   * Empty while the module is off, for the same reason as {@link TitleIndex.getTitlePropertyNames}.
   *
   * @returns The configured patterns, in the order they were typed.
   */
  public getTitleNamePatterns(): string[][] {
    const settings = this.pluginSettingsComponent.settings;

    return settings.isTitlesModuleEnabled ? normalizeLists(settings.titleNamePatterns) : [];
  }

  /**
   * The frontmatter properties whose values currently count as titles.
   *
   * **Empty while the module is off**, which is the same answer as "none are configured" and is meant
   * to be: either way there is nothing for a caller to read. A caller that needs to tell the two apart
   * is asking about this plugin's settings rather than about the vault.
   *
   * @returns The configured property names, in the order they were typed.
   */
  public getTitlePropertyNames(): string[] {
    const settings = this.pluginSettingsComponent.settings;

    return settings.isTitlesModuleEnabled ? normalizePropertyNames(settings) : [];
  }

  /**
   * Reads one note's titles.
   *
   * The Quick switcher asks this about every file of the vault at each key press, so a memoized answer has to cost next
   * to nothing.
   *
   * @param file - The file to read.
   * @returns Its titles: the title properties' values in the order the properties were typed, then the
   *   names the patterns build, with repeats of a title already in the list dropped case-insensitively.
   *   Empty while the module is off.
   */
  public getTitles(file: TFile): readonly string[] {
    const sources = this.getTitleSources();

    if (sources.propertyNames.length === 0 && sources.namePatterns.length === 0 && !sources.aliasPropertiesPropertyName) {
      return [];
    }

    // The sources are a new object whenever a setting they are read from changed, so an edit can never be
    // read through a memo taken under the old ones. The component clears at its own edges too; this is what
    // makes the two independent rather than ordered.
    if (this.memoizedSources !== sources) {
      this.titles.clear();
      this.memoizedSources = sources;
    }

    const memoized = this.titles.get(file.path);

    if (memoized) {
      return memoized.names;
    }

    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const titles = readTitles({
      fileBasename: file.basename,
      frontmatter,
      sources
    });
    this.titles.set(file.path, { frontmatter, names: titles });
    return titles;
  }

  /**
   * Both sources at once, which is what every reader of titles is handed.
   *
   * The same object as the last time while the settings read the same, which is checked value by value: the settings
   * can be edited in place, and cleaning the lists again costs ten times as much as comparing them.
   *
   * @returns The configured title properties and name patterns; both empty while the module is off.
   */
  public getTitleSources(): TitleSources {
    const settings = this.pluginSettingsComponent.settings;

    if (this.titleSourcesMemo && isSameTitleSourceSettings(this.titleSourcesMemo.settings, settings)) {
      return this.titleSourcesMemo.sources;
    }

    const sources: TitleSources = {
      aliasPropertiesPropertyName: settings.isTitlesModuleEnabled ? settings.aliasPropertiesPropertyName.trim() : '',
      namePatterns: this.getTitleNamePatterns(),
      propertyNames: this.getTitlePropertyNames()
    };

    this.titleSourcesMemo = {
      settings: {
        aliasPropertiesPropertyName: settings.aliasPropertiesPropertyName,
        isTitlesModuleEnabled: settings.isTitlesModuleEnabled,
        titleNamePatterns: settings.titleNamePatterns.map((namePattern) => [...namePattern]),
        titlePropertyNames: [...settings.titlePropertyNames]
      },
      sources
    };

    return sources;
  }

  /**
   * Forgets what is known about one path.
   *
   * @param path - The vault-relative path that changed, was created, or was deleted.
   */
  public invalidate(path: string): void {
    this.titles.delete(path);
    this.commonAliasNames.delete(path);
  }

  /**
   * Forgets what was read from a note's frontmatter when Obsidian has read the note again since.
   *
   * For the published API, whose caller may ask from its own `changed` listener. Obsidian calls the listeners in the
   * order they were registered, so that one can run before the one that calls {@link TitleIndex.invalidate}. The searches
   * ask about every note at each key press and never from a `changed` listener, so they do not pay for this.
   *
   * @param file - The file about to be read.
   */
  public invalidateIfReread(file: TFile): void {
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;

    for (const memo of [this.titles, this.commonAliasNames]) {
      const namesMemo = memo.get(file.path);

      if (namesMemo && namesMemo.frontmatter !== frontmatter) {
        memo.delete(file.path);
      }
    }
  }

  /**
   * Forgets a whole folder's worth of paths, for when a folder is renamed or deleted.
   *
   * @param folderPath - The vault-relative path of the folder.
   */
  public invalidateSubtree(folderPath: string): void {
    const prefix = `${folderPath}/`;

    for (const memo of [this.titles, this.commonAliasNames]) {
      for (const path of memo.keys()) {
        if (path.startsWith(prefix)) {
          memo.delete(path);
        }
      }
    }
  }

  /**
   * Tells the listeners that any note's names may be other ones.
   */
  public notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(null);
      } catch (error) {
        // One consumer's bug must not keep the others uninformed.
        console.error(error);
      }
    }
  }

  /**
   * Subscribes to the changes that come from the settings. A note's own change is told by Obsidian's events.
   *
   * @param listener - Called after each change.
   * @returns A function that unsubscribes it.
   */
  public onChange(listener: TitlesChangedListener): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The groups of common aliases that can give a note a name.
   *
   * @returns The groups, none while no name pattern uses them, which includes the module being off.
   */
  private getCommonAliasGroups(): string[][] {
    return this.getTitleSources().namePatterns.length === 0 ? [] : normalizeLists(this.pluginSettingsComponent.settings.commonAliases);
  }
}

/**
 * Builds the names one pattern gives one note.
 *
 * The pattern runs once per language that any of its parts lists, in the order the languages first
 * appear; a part contributes its plain forms to every run and its language forms to that language's run
 * only. A part with nothing for a run is SKIPPED in it rather than borrowed from another language, so
 * `{Бондар: [uk]}` and `{Bondar: [en]}` never meet in one name. With no language anywhere there is one
 * run, of the plain forms. Several forms of a part multiply.
 *
 * The file name is a plain form that every note has, so a note with none of the pattern's PROPERTIES builds nothing:
 * the file name alone would only repeat the name the note already has.
 *
 * @param params - The note's frontmatter and file name, and the pattern: the parts to join, in order.
 * @returns The built names, joined with single spaces, possibly with repeats; {@link readTitles} drops them.
 */
export function buildNames(params: BuildNamesParams): string[] {
  const { commonAliasLookup, fileBasename, frontmatter, namePattern } = params;
  const propertyParts = new Map<string, NamePart>();

  for (const propertyName of namePattern) {
    if (propertyName === FILE_BASENAME_PART) {
      continue;
    }

    const part = readNamePart(getPropertyValue(frontmatter, propertyName));
    propertyParts.set(propertyName, commonAliasLookup ? addCommonAliases(part, commonAliasLookup) : part);
  }

  if ([...propertyParts.values()].every((part) => part.plainForms.length === 0 && part.languageForms.size === 0)) {
    return [];
  }

  const fileBasenamePart = readNamePart(fileBasename);
  const parts = namePattern.map((propertyName) => propertyParts.get(propertyName) ?? fileBasenamePart);
  const languages = new Set<string>();

  for (const part of parts) {
    for (const language of part.languageForms.keys()) {
      languages.add(language);
    }
  }

  const runs: (null | string)[] = languages.size === 0 ? [null] : [...languages];
  const names: string[] = [];

  for (const language of runs) {
    const formsPerPart = parts
      .map((part) => [...part.plainForms, ...(language === null ? [] : part.languageForms.get(language) ?? [])])
      .filter((forms) => forms.length > 0);

    let combinations = [''];

    for (const forms of formsPerPart) {
      combinations = combinations.flatMap((prefix) => forms.map((form) => prefix ? `${prefix} ${form}` : form));
    }

    names.push(...combinations);
  }

  return names;
}

/**
 * Reads one property of a note's frontmatter by its path.
 *
 * A key that exists as written wins, so a property literally named `a.b` keeps working. Otherwise each
 * dot steps into a nested mapping: `obj.key` reads `alpha` out of `obj: {key: alpha}`. A step into a
 * list, a scalar or a missing key reads nothing.
 *
 * @param frontmatter - The note's frontmatter.
 * @param propertyPath - The property's name, or its dotted path.
 * @returns The value, or `undefined` when the note has none there.
 */
export function getPropertyValue(frontmatter: FrontMatterCache, propertyPath: string): unknown {
  if (Object.hasOwn(frontmatter, propertyPath)) {
    return frontmatter[propertyPath];
  }

  if (!propertyPath.includes('.')) {
    return undefined;
  }

  let value: unknown = frontmatter;

  for (const segment of propertyPath.split('.')) {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || !Object.hasOwn(value, segment)) {
      return undefined;
    }

    value = (value as Record<string, unknown>)[segment];
  }

  return value;
}

/**
 * The key a memo of titles is valid under: two sources with the same key read every note the same way.
 *
 * @param sources - The sources.
 * @returns The key.
 */
export function getTitleSourcesKey(sources: TitleSources): string {
  return JSON.stringify(sources);
}

/**
 * Reads a list of lists the way the settings tab states the name patterns and the common aliases: one list per line,
 * its items separated by commas.
 *
 * @param lines - The raw lines.
 * @returns The lists, each item trimmed, blank items, empty lists and repeated lists dropped.
 */
export function parseCommaSeparatedLines(lines: readonly string[]): string[][] {
  return normalizeLists(lines.map((line) => line.split(',')));
}

/**
 * Reads the titles out of one note's frontmatter.
 *
 * Exported, and taking the frontmatter rather than the file, because the name index calls it with the
 * frontmatter it has already read — which is what keeps that index off this one's MEMO. Both listen to
 * `changed`, in whichever order the modules happened to be switched on, so a name index reading through
 * the memo could be handed the title of a file the memo had not yet dropped. There is no ordering to get
 * right if there is nothing to invalidate.
 *
 * @param params - The note's frontmatter and file name, and the sources of its titles.
 * @returns The titles, trimmed: the title properties' values in the order the properties were given, then
 *   the values of the properties the note lists under its own key, then each pattern's names in the order the patterns were given, with repeats dropped case-insensitively.
 */
export function readTitles(params: ReadTitlesParams): string[] {
  const { fileBasename, frontmatter, sources } = params;

  if (!frontmatter) {
    return [];
  }

  const titles: string[] = [];
  const seen = new Set<string>();

  function add(title: string): void {
    if (!title || seen.has(title.toLowerCase())) {
      return;
    }

    seen.add(title.toLowerCase());
    titles.push(title);
  }

  const definedFrontmatter = frontmatter;

  function addPropertyValues(propertyPath: string): void {
    const rawValue = getPropertyValue(definedFrontmatter, propertyPath);

    for (const rawTitle of Array.isArray(rawValue) ? rawValue : [rawValue]) {
      add(toTitle(rawTitle));
    }
  }

  for (const propertyName of sources.propertyNames) {
    addPropertyValues(propertyName);
  }

  for (const propertyPath of readAliasProperties(frontmatter, sources.aliasPropertiesPropertyName)) {
    addPropertyValues(propertyPath);
  }

  for (const namePattern of sources.namePatterns) {
    for (const name of buildNames({ fileBasename, frontmatter, namePattern })) {
      add(name);
    }
  }

  return titles;
}

/**
 * Adds to one name part the forms the common aliases give for its own forms.
 *
 * A form the part itself lists is never added to another language's run: what the note says about its languages wins,
 * so a note with `{Олександр: [uk], Александр: [ru]}` still builds no name mixing the two, while a form the note does
 * not list, such as `Саша`, goes with either.
 *
 * @param part - The part as the note holds it.
 * @param commonAliasLookup - The other forms of each form.
 * @returns The part with the added forms after its own.
 */
function addCommonAliases(part: NamePart, commonAliasLookup: CommonAliasLookup): NamePart {
  const ownForms = new Set([part.plainForms, ...part.languageForms.values()].flat().map((form) => normalizeLinkName(form)));

  function addTo(forms: readonly string[]): string[] {
    const addedForms = forms.flatMap((form) => commonAliasLookup.get(normalizeLinkName(form)) ?? []);
    return [...forms, ...addedForms.filter((form) => !ownForms.has(normalizeLinkName(form)))];
  }

  return {
    languageForms: new Map([...part.languageForms].map(([language, forms]) => [language, addTo(forms)])),
    plainForms: addTo(part.plainForms)
  };
}

/**
 * Whether two lists hold the same strings in the same order.
 *
 * @param left - One list.
 * @param right - The other list, or nothing when there is none.
 * @returns Whether they are equal.
 */
function isSameList(left: readonly string[], right: readonly string[] | undefined): boolean {
  return left.length === right?.length && left.every((item, index) => item === right[index]);
}

/**
 * Whether the settings give the same {@link TitleSources} as the ones the sources were read from.
 *
 * @param left - The settings the sources were read from.
 * @param right - The current settings.
 * @returns Whether every value is equal.
 */
function isSameTitleSourceSettings(left: TitleSourceSettings, right: TitleSourceSettings): boolean {
  return left.isTitlesModuleEnabled === right.isTitlesModuleEnabled
    && left.aliasPropertiesPropertyName === right.aliasPropertiesPropertyName
    && isSameList(left.titlePropertyNames, right.titlePropertyNames)
    && left.titleNamePatterns.every((namePattern, index) => isSameList(namePattern, right.titleNamePatterns[index]))
    && left.titleNamePatterns.length === right.titleNamePatterns.length;
}

/**
 * Drops the blanks and repeats a free-text list of lists inevitably collects.
 *
 * @param rawLists - The lists as stored: name patterns, or groups of common aliases.
 * @returns The lists worth using, in their order.
 */
function normalizeLists(rawLists: readonly (readonly string[])[]): string[][] {
  const lists: string[][] = [];
  const seen = new Set<string>();

  for (const rawList of rawLists) {
    const list = rawList.map((item) => item.trim()).filter((item) => item !== '');
    const key = JSON.stringify(list);

    if (list.length === 0 || seen.has(key)) {
      continue;
    }

    seen.add(key);
    lists.push(list);
  }

  return lists;
}

/**
 * Reads the configured property names, dropping the blanks a free-text list inevitably collects.
 *
 * @param settings - The current effective settings.
 * @returns The property names worth asking about.
 */
function normalizePropertyNames(settings: ReadonlyPluginSettings<PluginSettings>): string[] {
  const propertyNames: string[] = [];
  const seen = new Set<string>();

  for (const rawPropertyName of settings.titlePropertyNames) {
    const propertyName = rawPropertyName.trim();

    if (!propertyName || seen.has(propertyName)) {
      continue;
    }

    seen.add(propertyName);
    propertyNames.push(propertyName);
  }

  return propertyNames;
}

/**
 * Reads the property paths a note lists as its own title properties.
 *
 * @param frontmatter - The note's frontmatter.
 * @param aliasPropertiesPropertyName - The key the list is read from; empty when notes cannot list any.
 * @returns The listed paths, trimmed, in their order, without blanks, repeats and the key itself, whose
 *   values are property names rather than names of the note.
 */
function readAliasProperties(frontmatter: FrontMatterCache, aliasPropertiesPropertyName: string): string[] {
  if (!aliasPropertiesPropertyName) {
    return [];
  }

  const rawValue: unknown = frontmatter[aliasPropertiesPropertyName];
  const propertyPaths: string[] = [];

  for (const rawPropertyPath of Array.isArray(rawValue) ? rawValue : [rawValue]) {
    if (typeof rawPropertyPath !== 'string') {
      continue;
    }

    const propertyPath = rawPropertyPath.trim();

    if (propertyPath && propertyPath !== aliasPropertiesPropertyName && !propertyPaths.includes(propertyPath)) {
      propertyPaths.push(propertyPath);
    }
  }

  return propertyPaths;
}

/**
 * Builds the names the common aliases add to one note.
 *
 * @param params - The note's frontmatter and file name, the sources of its titles, and the other forms of each form.
 * @returns The names that are no title of the note, without repeats.
 */
function readCommonAliasNames(params: ReadCommonAliasNamesParams): string[] {
  const { commonAliasLookup, fileBasename, frontmatter, sources } = params;

  if (!frontmatter) {
    return [];
  }

  const seen = new Set(readTitles({ fileBasename, frontmatter, sources }).map((title) => title.toLowerCase()));
  const names: string[] = [];

  for (const namePattern of sources.namePatterns) {
    for (const name of buildNames({ commonAliasLookup, fileBasename, frontmatter, namePattern })) {
      if (seen.has(name.toLowerCase())) {
        continue;
      }

      seen.add(name.toLowerCase());
      names.push(name);
    }
  }

  return names;
}

/**
 * Reads one name part's value.
 *
 * A string or a number is one plain form, and a list is several; either belongs to every language. A
 * mapping is keyed by the FORM and valued by its languages, a list of them or a single one, so a form
 * shared by several languages is written once: `{Наумов: [ru, uk], Naumov: [en]}`. Anything else
 * contributes nothing.
 *
 * @param rawValue - The raw frontmatter value.
 * @returns The part's plain forms and its forms per language.
 */
function readNamePart(rawValue: unknown): NamePart {
  const plainForms: string[] = [];
  const languageForms = new Map<string, string[]>();

  if (Array.isArray(rawValue) || typeof rawValue !== 'object' || rawValue === null) {
    for (const rawForm of Array.isArray(rawValue) ? rawValue : [rawValue]) {
      const form = toTitle(rawForm);

      if (form) {
        plainForms.push(form);
      }
    }

    return { languageForms, plainForms };
  }

  for (const [rawForm, rawLanguages] of Object.entries(rawValue)) {
    const form = rawForm.trim();

    if (!form) {
      continue;
    }

    for (const rawLanguage of Array.isArray(rawLanguages) ? rawLanguages : [rawLanguages]) {
      if (typeof rawLanguage !== 'string' || !rawLanguage.trim()) {
        continue;
      }

      const language = rawLanguage.trim();
      let forms = languageForms.get(language);

      if (!forms) {
        forms = [];
        languageForms.set(language, forms);
      }

      forms.push(form);
    }
  }

  return { languageForms, plainForms };
}

/**
 * Turns one raw frontmatter value into a title, or into nothing.
 *
 * A `number` is accepted alongside a `string` because an unquoted `title: 2026` parses as one, and a
 * user who typed it plainly meant the text. Everything else — a boolean, a nested mapping, `null` — is
 * not a name anybody typed, and guessing at one would put it in the name index under a name no
 * wikilink can say.
 *
 * @param rawTitle - The raw value read out of the frontmatter.
 * @returns The title, trimmed, or an empty string when the value is not one.
 */
function toTitle(rawTitle: unknown): string {
  if (typeof rawTitle === 'string') {
    return rawTitle.trim();
  }

  return typeof rawTitle === 'number' && Number.isFinite(rawTitle) ? String(rawTitle) : '';
}
