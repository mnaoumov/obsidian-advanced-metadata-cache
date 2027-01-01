import type { SettingsMigrationApi } from '@mnaoumov/obsidian-lib/plugin/settings-migration-api';
import type {
  CustomArrayDict,
  LinkSuggestion
} from '@obsidian-typings/obsidian-public-latest';
import type {
  App,
  Reference,
  TFile
} from 'obsidian';

import {
  getFileOrNull,
  getPath
} from '@mnaoumov/obsidian-lib/file-system';
import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';

import type { BacklinkCacheComponent } from './modules/backlinks/backlink-cache-component.ts';
import type { BlockMetadataComponent } from './modules/block-metadata/block-metadata-component.ts';
import type { BlockMetadataIndex } from './modules/block-metadata/block-metadata-index.ts';
import type { CodeBlockLanguages } from './modules/code-block-links/code-block-languages.ts';
import type { CodeBlockLinksComponent } from './modules/code-block-links/code-block-links-component.ts';
import type { ExternalLinkIndexComponent } from './modules/external-links/external-link-index-component.ts';
import type { HeadingTimesIndex } from './modules/headings/heading-times-index.ts';
import type { HtmlIndexComponent } from './modules/html/html-index-component.ts';
import type { LinkTextIndexComponent } from './modules/link-texts/link-text-index-component.ts';
import type { LinkTextIndex } from './modules/link-texts/link-text-index.ts';
import type { NameIndexComponent } from './modules/names/name-index-component.ts';
import type { MetadataParsers } from './modules/non-markdown/metadata-parsers.ts';
import type { PropertyValueIndexComponent } from './modules/properties/property-value-index-component.ts';
import type { PropertyValueIndex } from './modules/properties/property-value-index.ts';
import type { TagIndexComponent } from './modules/tags/tag-index-component.ts';
import type { TitleIndex } from './modules/titles/title-index.ts';
import type { MentionRange } from './modules/unlinked-mentions/unlinked-mention-ranges.ts';
import type { UnlinkedMentionsComponent } from './modules/unlinked-mentions/unlinked-mentions-component.ts';
import type {
  AdvancedMetadataCacheApi,
  AdvancedMetadataCacheMigratableSettings,
  BlockMetadata,
  BlockMetadataChangedCallback,
  BlockMetadataMatch,
  CodeBlockReference,
  CommonAliasNames,
  DatedValue,
  DatedValuesQuery,
  ExternalHostUsage,
  ExternalLink,
  ExternalUrlUsage,
  HeadingTimes,
  HostQueryOptions,
  HtmlDiagnostic,
  HtmlRange,
  LinkText,
  LinkTextsChangedCallback,
  MetadataParser,
  MigrateSettingsParams,
  MigrateSettingsResult,
  SimilarHost,
  TagQueryOptions,
  TitlesChangedCallback,
  UnlinkedMention,
  UnlinkedMentionRange
} from './plugin-api.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';

import { showSettingsMigrationModal } from './settings-migration-modal.ts';
import {
  getProposedTitlePropertyNames,
  mergeTitlePropertyNames
} from './settings-migration.ts';

interface PluginApiImplConstructorParams {
  readonly app: App;
  readonly blockMetadataIndex: BlockMetadataIndex;
  readonly codeBlockLanguages: CodeBlockLanguages;
  /**
   * Finds the `Backlinks` module's cache, or `null` while the module is off. Asked per call, because a
   * module switched off and on again is a fresh component.
   */
  readonly getBacklinkCacheComponent: () => BacklinkCacheComponent | null;
  /**
   * Finds the `Block metadata` module's component, or `null` while the module is off. Asked per call, for the same
   * reason.
   */
  readonly getBlockMetadataComponent: () => BlockMetadataComponent | null;
  /**
   * Finds the `Code block links` module's component, or `null` while the module is off. Asked per call, for the
   * same reason.
   */
  readonly getCodeBlockLinksComponent: () => CodeBlockLinksComponent | null;
  /**
   * Finds the `External links` module's component, or `null` while the module is off. Asked per call, for the
   * same reason.
   */
  readonly getExternalLinkIndexComponent: () => ExternalLinkIndexComponent | null;
  readonly getHtmlIndexComponent: () => HtmlIndexComponent | null;
  /**
   * Finds the `Link texts` module's component, or `null` while the module is off. Asked per call, for the same
   * reason.
   */
  readonly getLinkTextIndexComponent: () => LinkTextIndexComponent | null;
  /**
   * Finds the `Names` module's component, or `null` while the module is off. Asked per call, for the
   * same reason.
   */
  readonly getNameIndexComponent: () => NameIndexComponent | null;
  /**
   * Finds the `Properties` module's component, or `null` while the module is off. Asked per call, for the
   * same reason.
   */
  readonly getPropertyValueIndexComponent: () => null | PropertyValueIndexComponent;
  /**
   * Finds the `Tags` module's component, or `null` while the module is off. Asked per call, for the same reason.
   */
  readonly getTagIndexComponent: () => null | TagIndexComponent;
  /**
   * Finds the `Unlinked mentions` module's component, or `null` while the module is off. Asked per call, for the
   * same reason.
   */
  readonly getUnlinkedMentionsComponent: () => null | UnlinkedMentionsComponent;
  readonly headingTimesIndex: HeadingTimesIndex;
  readonly linkTextIndex: LinkTextIndex;
  readonly metadataParsers: MetadataParsers;
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly propertyValueIndex: PropertyValueIndex;
  readonly titleIndex: TitleIndex;
}

/**
 * The published API, implemented over the indexes the modules own.
 *
 * It is published for the plugin's whole life rather than for a module's, and answers emptily, or with
 * `null` where empty would be a real answer, while the module behind it is off. A registry record that
 * came and went with a toggle would make "the plugin is not installed" and "you switched a module off"
 * the same observation for a consumer — the first is something to repair, the second is a setting, and
 * telling them apart is most of what the registry is for.
 *
 * It implements the library's `SettingsMigrationApi` as well as `AdvancedMetadataCacheApi`, which is the
 * compile-time tether between the two: `api.d.ts` restates that envelope rather than importing it, so it
 * stays copyable, and this `implements` fails to compile the moment the restatement drifts from what a
 * proposing plugin's `SettingsMigrationComponent` calls.
 */
export class PluginApiImpl implements AdvancedMetadataCacheApi, SettingsMigrationApi<AdvancedMetadataCacheMigratableSettings> {
  private readonly app: App;
  private readonly blockMetadataIndex: BlockMetadataIndex;
  private readonly codeBlockLanguages: CodeBlockLanguages;
  private readonly getBacklinkCacheComponent: () => BacklinkCacheComponent | null;
  private readonly getBlockMetadataComponent: () => BlockMetadataComponent | null;
  private readonly getCodeBlockLinksComponent: () => CodeBlockLinksComponent | null;
  private readonly getExternalLinkIndexComponent: () => ExternalLinkIndexComponent | null;
  private readonly getHtmlIndexComponent: () => HtmlIndexComponent | null;
  private readonly getLinkTextIndexComponent: () => LinkTextIndexComponent | null;
  private readonly getNameIndexComponent: () => NameIndexComponent | null;
  private readonly getPropertyValueIndexComponent: () => null | PropertyValueIndexComponent;
  private readonly getTagIndexComponent: () => null | TagIndexComponent;
  private readonly getUnlinkedMentionsComponent: () => null | UnlinkedMentionsComponent;
  private readonly headingTimesIndex: HeadingTimesIndex;
  private readonly linkTextIndex: LinkTextIndex;
  private readonly metadataParsers: MetadataParsers;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private readonly propertyValueIndex: PropertyValueIndex;

  /**
   * The tail of the dialog queue. Two proposals arriving at once would otherwise stack two dialogs, and the
   * second would merge into a list the first is about to change.
   */
  private queuedMigrations = noopAsync();

  private readonly titleIndex: TitleIndex;

  public constructor(params: PluginApiImplConstructorParams) {
    this.metadataParsers = params.metadataParsers;
    this.app = params.app;
    this.blockMetadataIndex = params.blockMetadataIndex;
    this.codeBlockLanguages = params.codeBlockLanguages;
    this.getBacklinkCacheComponent = params.getBacklinkCacheComponent;
    this.getBlockMetadataComponent = params.getBlockMetadataComponent;
    this.getCodeBlockLinksComponent = params.getCodeBlockLinksComponent;
    this.getExternalLinkIndexComponent = params.getExternalLinkIndexComponent;
    this.getHtmlIndexComponent = params.getHtmlIndexComponent;
    this.getLinkTextIndexComponent = params.getLinkTextIndexComponent;
    this.getNameIndexComponent = params.getNameIndexComponent;
    this.getPropertyValueIndexComponent = params.getPropertyValueIndexComponent;
    this.getTagIndexComponent = params.getTagIndexComponent;
    this.getUnlinkedMentionsComponent = params.getUnlinkedMentionsComponent;
    this.headingTimesIndex = params.headingTimesIndex;
    this.linkTextIndex = params.linkTextIndex;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.propertyValueIndex = params.propertyValueIndex;
    this.titleIndex = params.titleIndex;
  }

  /**
   * Reads a note's backlinks from the `Backlinks` module's cache.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The backlinks, or `null` while the `Backlinks` module is off.
   */
  public getBacklinksForFile(pathOrFile: string | TFile): CustomArrayDict<Reference> | null {
    return this.getBacklinkCacheComponent()?.getBacklinksForFileAsCore(pathOrFile) ?? null;
  }

  /**
   * Calls Obsidian's own `getBacklinksForFile()`, bypassing the cache.
   *
   * @param file - The note.
   * @returns Obsidian's answer.
   */
  public getBacklinksForFileOriginal(file: TFile): CustomArrayDict<Reference> {
    return this.getBacklinkCacheComponent()?.getBacklinksForFileOriginal(file) ?? this.app.metadataCache.getBacklinksForFile(file);
  }

  /**
   * Reads a note's backlinks once every change already reported to the cache has been processed.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The backlinks, or `null` while the `Backlinks` module is off.
   */
  public async getBacklinksForFileSafe(pathOrFile: string | TFile): Promise<CustomArrayDict<Reference> | null> {
    return await this.getBacklinkCacheComponent()?.getBacklinksForFileAsCoreSafe(pathOrFile) ?? null;
  }

  /**
   * Lists the metadata fences of a note.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The fences, or `null` while the `Block metadata` module is off.
   */
  public getBlockMetadata(pathOrFile: string | TFile): BlockMetadata[] | null {
    return this.getBlockMetadataComponent() ? this.blockMetadataIndex.getBlockMetadata(getPath(this.app, pathOrFile)) : null;
  }

  /**
   * Lists the metadata fences of a note, once every note has been read at startup.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The fences, or `null` while the `Block metadata` module is off.
   */
  public async getBlockMetadataSafe(pathOrFile: string | TFile): Promise<BlockMetadata[] | null> {
    await this.getBlockMetadataComponent()?.waitForBuild();
    return this.getBlockMetadata(pathOrFile);
  }

  /**
   * Finds every metadata fence naming a property, and holding a value when one is asked for.
   *
   * @param propertyName - The property name.
   * @param value - The value; omitted, any value matches.
   * @returns The matching fences, or `null` while the `Block metadata` module is off.
   */
  public getBlockMetadataWithProperty(propertyName: string, value?: string): BlockMetadataMatch[] | null {
    return this.getBlockMetadataComponent() ? this.blockMetadataIndex.getBlockMetadataWithProperty(propertyName, value) : null;
  }

  /**
   * Finds every metadata fence naming a property, once every note has been read at startup.
   *
   * @param propertyName - The property name.
   * @param value - The value; omitted, any value matches.
   * @returns The matching fences, or `null` while the `Block metadata` module is off.
   */
  public async getBlockMetadataWithPropertySafe(propertyName: string, value?: string): Promise<BlockMetadataMatch[] | null> {
    await this.getBlockMetadataComponent()?.waitForBuild();
    return this.getBlockMetadataWithProperty(propertyName, value);
  }

  /**
   * Lists the links and embeds the `Code block links` module found inside a note's code blocks.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The references, or `null` while the `Code block links` module is off.
   */
  public getCodeBlockReferences(pathOrFile: string | TFile): CodeBlockReference[] | null {
    return this.getCodeBlockLinksComponent()?.getCodeBlockReferences(getPath(this.app, pathOrFile)) ?? null;
  }

  /**
   * Lists the links and embeds found inside a note's code blocks, once every note has been read at startup.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The references, or `null` while the `Code block links` module is off.
   */
  public async getCodeBlockReferencesSafe(pathOrFile: string | TFile): Promise<CodeBlockReference[] | null> {
    await this.getCodeBlockLinksComponent()?.waitForBuild();
    return this.getCodeBlockReferences(pathOrFile);
  }

  /**
   * Builds the names the user's common aliases give notes: guesses for a search, never names of the notes.
   *
   * @param pathsOrFiles - The vault-relative paths of the notes, or the notes themselves.
   * @returns The names of each note that has any, empty while the `Titles` module is off.
   */
  public getCommonAliasNames(pathsOrFiles: readonly (string | TFile)[]): CommonAliasNames[] {
    const files = pathsOrFiles.map((pathOrFile) => getFileOrNull({ app: this.app, pathOrFile })).filter((file) => file !== null);

    for (const file of files) {
      this.titleIndex.invalidateIfReread(file);
    }

    return [...this.titleIndex.getCommonAliasNames(files)].map(([file, names]) => ({ names: [...names], path: file.path }));
  }

  /**
   * Lists the date-shaped values of the indexed properties that fall in a range, in order.
   *
   * @param query - The range, and the properties to read.
   * @returns The values, or `null` for an unregistered property and while the `Properties` module is off.
   */
  public getDatedValues(query: DatedValuesQuery): DatedValue[] | null {
    return this.propertyValueIndex.getDatedValues(query);
  }

  /**
   * Lists the date-shaped values of the indexed properties that fall in a range, once the index is rebuilt.
   *
   * @param query - The range, and the properties to read.
   * @returns The values, or `null` for an unregistered property and while the `Properties` module is off.
   */
  public async getDatedValuesSafe(query: DatedValuesQuery): Promise<DatedValue[] | null> {
    await this.getPropertyValueIndexComponent()?.waitForBuild();
    return this.propertyValueIndex.getDatedValues(query);
  }

  /**
   * Lists every host the vault links to.
   *
   * @returns The hosts, or `null` while the `External links` module is off.
   */
  public getExternalLinkHosts(): ExternalHostUsage[] | null {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getHosts() ?? null;
  }

  /**
   * Lists every host the vault links to, once the index is built.
   *
   * @returns The hosts, or `null` while the `External links` module is off.
   */
  public async getExternalLinkHostsSafe(): Promise<ExternalHostUsage[] | null> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getExternalLinkHosts();
  }

  /**
   * Reads a note's external links.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The links, or `null` while the `External links` module is off.
   */
  public getExternalLinks(pathOrFile: string | TFile): ExternalLink[] | null {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getLinks(getPath(this.app, pathOrFile)) ?? null;
  }

  /**
   * Reads a note's external links, once the index is built.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The links, or `null` while the `External links` module is off.
   */
  public async getExternalLinksSafe(pathOrFile: string | TFile): Promise<ExternalLink[] | null> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getExternalLinks(pathOrFile);
  }

  /**
   * Lists every URL the vault links to, or those on one host.
   *
   * @param host - The host whose URLs to list; omitted, every host.
   * @returns The URLs, or `null` while the `External links` module is off.
   */
  public getExternalLinkUrls(host?: string): ExternalUrlUsage[] | null {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getUrls(host) ?? null;
  }

  /**
   * Lists every URL the vault links to, or those on one host, once the index is built.
   *
   * @param host - The host whose URLs to list; omitted, every host.
   * @returns The URLs, or `null` while the `External links` module is off.
   */
  public async getExternalLinkUrlsSafe(host?: string): Promise<ExternalUrlUsage[] | null> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getExternalLinkUrls(host);
  }

  /**
   * Reads when each of a note's headings was created, last modified and last seen.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns Its headings in document order, empty for a path no file answers to and while the `Headings`
   *   module is off.
   */
  public getHeadingTimes(pathOrFile: string | TFile): HeadingTimes[] {
    const file = getFileOrNull({ app: this.app, pathOrFile });

    return file ? this.headingTimesIndex.getHeadingTimes(file) : [];
  }

  /**
   * Shares runtime fragment validation across consumers.
   * @param pathOrFile - A note or its path.
   * @returns Findings, or `null` when unknown.
   */
  public getHtmlDiagnostics(pathOrFile: string | TFile): HtmlDiagnostic[] | null {
    return this.getHtmlIndexComponent()?.getDiagnostics(getPath(this.app, pathOrFile)) ?? null;
  }

  /**
   * Waits for HTML startup reconciliation before validation.
   * @param pathOrFile - A note or its path.
   * @returns Findings, or `null` when unknown.
   */
  public async getHtmlDiagnosticsSafe(pathOrFile: string | TFile): Promise<HtmlDiagnostic[] | null> {
    await this.getHtmlIndexComponent()?.waitForBuild();
    return this.getHtmlDiagnostics(pathOrFile);
  }

  /**
   * Reads indexed HTML candidates without reading a note.
   * @param pathOrFile - A note or its path.
   * @returns Detached ranges, or `null` when unknown.
   */
  public getHtmlRanges(pathOrFile: string | TFile): HtmlRange[] | null {
    return this.getHtmlIndexComponent()?.getRanges(getPath(this.app, pathOrFile)) ?? null;
  }

  /**
   * Waits for HTML startup reconciliation.
   * @param pathOrFile - A note or its path.
   * @returns Detached ranges, or `null` when unknown.
   */
  public async getHtmlRangesSafe(pathOrFile: string | TFile): Promise<HtmlRange[] | null> {
    await this.getHtmlIndexComponent()?.waitForBuild();
    return this.getHtmlRanges(pathOrFile);
  }

  /**
   * Every link target the `[[` autocomplete can offer, from the `Names` module's index.
   *
   * @returns The link suggestions, or `null` while the `Names` module is off.
   */
  public getLinkSuggestions(): LinkSuggestion[] | null {
    return this.getNameIndexComponent()?.getLinkSuggestions() ?? null;
  }

  /**
   * Calls Obsidian's own `getLinkSuggestions()`, bypassing the index.
   *
   * @returns Obsidian's answer.
   */
  public getLinkSuggestionsOriginal(): LinkSuggestion[] {
    return this.getNameIndexComponent()?.getLinkSuggestionsOriginal() ?? this.app.metadataCache.getLinkSuggestions();
  }

  /**
   * Every link target the `[[` autocomplete can offer, once the index is built.
   *
   * @returns The link suggestions, or `null` while the `Names` module is off.
   */
  public async getLinkSuggestionsSafe(): Promise<LinkSuggestion[] | null> {
    return await this.getNameIndexComponent()?.getSuggestionsSafe() ?? null;
  }

  /**
   * Reads the display texts that links pointing at a file use instead of its name.
   *
   * @param pathOrFile - The vault-relative path of any file, or the file itself.
   * @returns The distinct texts, or `null` while the `Link texts` module is off.
   */
  public getLinkTexts(pathOrFile: string | TFile): LinkText[] | null {
    return this.getLinkTextIndexComponent() ? this.linkTextIndex.getLinkTexts(getPath(this.app, pathOrFile)) : null;
  }

  /**
   * Reads the display texts that links pointing at a file use instead of its name, once the index is built.
   *
   * @param pathOrFile - The vault-relative path of any file, or the file itself.
   * @returns The distinct texts, or `null` while the `Link texts` module is off.
   */
  public async getLinkTextsSafe(pathOrFile: string | TFile): Promise<LinkText[] | null> {
    await this.getLinkTextIndexComponent()?.waitForBuild();
    return this.getLinkTexts(pathOrFile);
  }

  /**
   * Lists the values of the date properties that are not date-shaped.
   *
   * @returns The values, or `null` while the `Properties` module is off.
   */
  public getNonDateValues(): DatedValue[] | null {
    return this.propertyValueIndex.getNonDateValues();
  }

  /**
   * Lists the values of the date properties that are not date-shaped, once the index is rebuilt.
   *
   * @returns The values, or `null` while the `Properties` module is off.
   */
  public async getNonDateValuesSafe(): Promise<DatedValue[] | null> {
    await this.getPropertyValueIndexComponent()?.waitForBuild();
    return this.propertyValueIndex.getNonDateValues();
  }

  /**
   * Finds every note that answers to a name.
   *
   * @param name - A basename, alias or title, in any casing and spacing.
   * @returns The vault-relative paths, or `null` while the `Names` module is off.
   */
  public getPathsByName(name: string): null | string[] {
    return this.getNameIndexComponent()?.nameIndex.getPathsByName(name) ?? null;
  }

  /**
   * Finds every note that answers to a name, once the index is built.
   *
   * @param name - A basename, alias or title, in any casing and spacing.
   * @returns The vault-relative paths, or `null` while the `Names` module is off.
   */
  public async getPathsByNameSafe(name: string): Promise<null | string[]> {
    return await this.getNameIndexComponent()?.getPathsByNameSafe(name) ?? null;
  }

  /**
   * Finds every note whose frontmatter property holds a value.
   *
   * @param propertyName - The property name.
   * @param value - The value to look for.
   * @returns The vault-relative paths, or `null` for an unregistered property and while the `Properties`
   *   module is off.
   */
  public getPathsByPropertyValue(propertyName: string, value: string): null | string[] {
    return this.propertyValueIndex.getPathsByPropertyValue(propertyName, value);
  }

  /**
   * Finds every note whose frontmatter property holds a value, once the index is rebuilt.
   *
   * @param propertyName - The property name.
   * @param value - The value to look for.
   * @returns The vault-relative paths, or `null` for an unregistered property and while the `Properties`
   *   module is off.
   */
  public async getPathsByPropertyValueSafe(propertyName: string, value: string): Promise<null | string[]> {
    await this.getPropertyValueIndexComponent()?.waitForBuild();
    return this.propertyValueIndex.getPathsByPropertyValue(propertyName, value);
  }

  /**
   * Finds every note linking to a host.
   *
   * @param host - The host.
   * @param options - Whether the links to a subdomain count.
   * @returns The vault-relative paths, or `null` while the `External links` module is off.
   */
  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- The type is the published contract's, shared with the interface this class implements.
  public getPathsLinkingToHost(host: string, options?: HostQueryOptions): null | string[] {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getPathsLinkingToHost(host, options) ?? null;
  }

  /**
   * Finds every note linking to a host, once the index is built.
   *
   * @param host - The host.
   * @param options - Whether the links to a subdomain count.
   * @returns The vault-relative paths, or `null` while the `External links` module is off.
   */
  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Same published contract type.
  public async getPathsLinkingToHostSafe(host: string, options?: HostQueryOptions): Promise<null | string[]> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getPathsLinkingToHost(host, options);
  }

  /**
   * Finds every note linking to a URL.
   *
   * @param url - The URL.
   * @returns The vault-relative paths, or `null` while the `External links` module is off.
   */
  public getPathsLinkingToUrl(url: string): null | string[] {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getPathsLinkingToUrl(url) ?? null;
  }

  /**
   * Finds every note linking to a URL, once the index is built.
   *
   * @param url - The URL.
   * @returns The vault-relative paths, or `null` while the `External links` module is off.
   */
  public async getPathsLinkingToUrlSafe(url: string): Promise<null | string[]> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getPathsLinkingToUrl(url);
  }

  /**
   * Finds every note carrying a frontmatter property.
   *
   * @param propertyName - The property name.
   * @returns The vault-relative paths, or `null` for an unregistered property and while the `Properties`
   *   module is off.
   */
  public getPathsWithProperty(propertyName: string): null | string[] {
    return this.propertyValueIndex.getPathsWithProperty(propertyName);
  }

  /**
   * Finds every note carrying a frontmatter property, once the index is rebuilt.
   *
   * @param propertyName - The property name.
   * @returns The vault-relative paths, or `null` for an unregistered property and while the `Properties`
   *   module is off.
   */
  public async getPathsWithPropertySafe(propertyName: string): Promise<null | string[]> {
    await this.getPropertyValueIndexComponent()?.waitForBuild();
    return this.propertyValueIndex.getPathsWithProperty(propertyName);
  }

  /**
   * Finds every note carrying a tag.
   *
   * @param tag - The tag, with or without its `#`, in any casing.
   * @param options - Which source counts, and whether nested tags answer for their parent.
   * @returns The vault-relative paths, or `null` while the `Tags` module is off.
   */
  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- The type is the published contract's, shared with the interface this class implements.
  public getPathsWithTag(tag: string, options?: TagQueryOptions): null | string[] {
    return this.getTagIndexComponent()?.tagIndex.getPathsWithTag(tag, options) ?? null;
  }

  /**
   * Finds every note carrying a tag, once the index is built.
   *
   * @param tag - The tag, with or without its `#`, in any casing.
   * @param options - Which source counts, and whether nested tags answer for their parent.
   * @returns The vault-relative paths, or `null` while the `Tags` module is off.
   */
  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Same published contract type.
  public async getPathsWithTagSafe(tag: string, options?: TagQueryOptions): Promise<null | string[]> {
    await this.getTagIndexComponent()?.waitForBuild();
    return this.getPathsWithTag(tag, options);
  }

  /**
   * Finds the hosts a few edits away from one.
   *
   * @param host - The host.
   * @param maxDistance - The most edits that still count as similar.
   * @returns The hosts, or `null` while the `External links` module is off.
   */
  public getSimilarHosts(host: string, maxDistance?: number): null | SimilarHost[] {
    return this.getExternalLinkIndexComponent()?.externalLinkIndex.getSimilarHosts(host, maxDistance) ?? null;
  }

  /**
   * Finds the hosts a few edits away from one, once the index is built.
   *
   * @param host - The host.
   * @param maxDistance - The most edits that still count as similar.
   * @returns The hosts, or `null` while the `External links` module is off.
   */
  public async getSimilarHostsSafe(host: string, maxDistance?: number): Promise<null | SimilarHost[]> {
    await this.getExternalLinkIndexComponent()?.waitForBuild();
    return this.getSimilarHosts(host, maxDistance);
  }

  /**
   * The frontmatter properties whose values currently count as a note's title.
   *
   * @returns The configured property names, empty while the `Titles` module is off.
   */
  public getTitlePropertyNames(): string[] {
    return this.titleIndex.getTitlePropertyNames();
  }

  /**
   * Reads one note's titles.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns Its titles, empty for a path no file answers to and while the `Titles` module is off.
   */
  public getTitles(pathOrFile: string | TFile): string[] {
    const file = getFileOrNull({ app: this.app, pathOrFile });

    if (!file) {
      return [];
    }

    this.titleIndex.invalidateIfReread(file);
    return [...this.titleIndex.getTitles(file)];
  }

  /**
   * Finds every note that mentions a note without linking to it.
   *
   * @param pathOrFile - The vault-relative path of a note, or the note itself.
   * @returns The mentioning notes ordered by path, each with its spans ordered by position; empty for a path no file
   *   answers to, and `null` while the `Unlinked mentions` module is off.
   */
  public async getUnlinkedMentions(pathOrFile: string | TFile): Promise<null | UnlinkedMention[]> {
    const unlinkedMentionsComponent = this.getUnlinkedMentionsComponent();
    if (!unlinkedMentionsComponent) {
      return null;
    }

    const file = getFileOrNull({ app: this.app, pathOrFile });
    if (!file) {
      return [];
    }

    const unlinkedMentionMatches = await unlinkedMentionsComponent.getUnlinkedMentions(file);
    return unlinkedMentionMatches
      .map((unlinkedMentionMatch) => ({
        path: unlinkedMentionMatch.file.path,
        ranges: toUnlinkedMentionRanges(unlinkedMentionMatch.ranges)
      }))
      .sort((a, b) => compareByCodeUnits(a.path, b.path));
  }

  /**
   * Finds the links and embeds that point at a name no file answers to, from the `Backlinks` module's cache.
   *
   * @param linkPath - The link path, with or without a `#` subpath.
   * @returns The unresolved references, or `null` while the `Backlinks` module is off.
   */
  public getUnresolvedBacklinks(linkPath: string): CustomArrayDict<Reference> | null {
    return this.getBacklinkCacheComponent()?.getUnresolvedBacklinks(linkPath) ?? null;
  }

  /**
   * Finds the links and embeds that point at a name no file answers to, once every change already reported to the
   * cache has been processed.
   *
   * @param linkPath - The link path, with or without a `#` subpath.
   * @returns The unresolved references, or `null` while the `Backlinks` module is off.
   */
  public async getUnresolvedBacklinksSafe(linkPath: string): Promise<CustomArrayDict<Reference> | null> {
    return await this.getBacklinkCacheComponent()?.getUnresolvedBacklinksSafe(linkPath) ?? null;
  }

  /**
   * Offers the user title properties another plugin proposes, and adds the ones they approve.
   *
   * @param params - The proposal.
   * @returns Whether the user applied it.
   */
  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- The type is the published contract's, shared with the interface this class implements; renaming it per class+method would rename it in every consumer.
  public async migrateSettings(params: MigrateSettingsParams): Promise<MigrateSettingsResult> {
    const previousMigrations = this.queuedMigrations;
    let releaseQueue: () => void = noop;
    this.queuedMigrations = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });

    await previousMigrations;

    try {
      return await this.migrateSettingsWithoutQueueing(params);
    } finally {
      releaseQueue();
    }
  }

  /**
   * Subscribes to changes of the block metadata.
   *
   * @param callback - Called with the changed paths, or `null` for any of them.
   * @returns A function that ends the subscription.
   */
  public onBlockMetadataChanged(callback: BlockMetadataChangedCallback): () => void {
    return this.blockMetadataIndex.onChange(callback);
  }

  /**
   * Subscribes to changes of the link texts.
   *
   * @param callback - Called with the changed paths, or `null` for any of them.
   * @returns A function that ends the subscription.
   */
  public onLinkTextsChanged(callback: LinkTextsChangedCallback): () => void {
    return this.linkTextIndex.onChange(callback);
  }

  /**
   * Subscribes to the changes of the notes' titles and common alias names that come from the settings.
   *
   * @param callback - Called with `null` for any note.
   * @returns A function that ends the subscription.
   */
  public onTitlesChanged(callback: TitlesChangedCallback): () => void {
    return this.titleIndex.onChange(callback);
  }

  /**
   * Asks the `Code block links` module to treat the content of code blocks of a language as markdown.
   *
   * @param language - The language, or a `*` pattern.
   * @returns A function that unregisters it.
   */
  public registerCodeBlockLanguage(language: string): () => void {
    return this.codeBlockLanguages.register(language);
  }

  public registerMetadataParser(extension: string, parser?: MetadataParser): () => void {
    return this.metadataParsers.register(extension, parser);
  }

  /**
   * Asks the `Properties` module to index a frontmatter property.
   *
   * @param propertyName - The property name.
   */
  public registerPropertyName(propertyName: string): void {
    const propertyValueIndexComponent = this.getPropertyValueIndexComponent();

    if (propertyValueIndexComponent) {
      propertyValueIndexComponent.registerPropertyName(propertyName);
    } else {
      // Kept for when the module is switched on, which loads the saved index and rebuilds it.
      this.propertyValueIndex.register(propertyName);
    }
  }

  private getSourcePluginName(sourcePluginId: string): string {
    return this.app.plugins.manifests[sourcePluginId]?.name ?? sourcePluginId;
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Same published contract type, one call deeper.
  private async migrateSettingsWithoutQueueing(params: MigrateSettingsParams): Promise<MigrateSettingsResult> {
    const settings = this.pluginSettingsComponent.settings;
    const proposedTitlePropertyNames = getProposedTitlePropertyNames(params.proposedSettings);
    const currentTitlePropertyNames = [...settings.titlePropertyNames];
    const mergedTitlePropertyNames = mergeTitlePropertyNames({ currentTitlePropertyNames, proposedTitlePropertyNames });

    const areAllProposedNamesListed = mergedTitlePropertyNames.length === mergeTitlePropertyNames({ currentTitlePropertyNames, proposedTitlePropertyNames: [] }).length;

    /*
     * Nothing is proposed, or every proposed name is already on the list and the module that reads the list
     * is on, so there is nothing to ask about. The migration counts as done — the proposing plugin may
     * retire its value.
     */
    if (proposedTitlePropertyNames.length === 0 || (areAllProposedNamesListed && settings.isTitlesModuleEnabled)) {
      return { isApplied: true };
    }

    const approvedSettingsMigration = await showSettingsMigrationModal({
      app: this.app,
      currentTitlePropertyNames,
      isTitlesModuleEnabled: settings.isTitlesModuleEnabled,
      mergedTitlePropertyNames,
      proposedTitlePropertyNames,
      sourcePluginName: this.getSourcePluginName(params.sourcePluginId)
    });

    if (!approvedSettingsMigration) {
      return { isApplied: false };
    }

    await this.pluginSettingsComponent.editAndSave((settingsToEdit) => {
      settingsToEdit.titlePropertyNames = approvedSettingsMigration.titlePropertyNames;

      if (approvedSettingsMigration.shouldEnableTitlesModule) {
        settingsToEdit.isTitlesModuleEnabled = true;
      }
    });

    return { isApplied: true };
  }
}

// The same order on every machine, whatever its locale.
function compareByCodeUnits(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/*
 * Obsidian lists a note's spans name by name, so a span two names both match appears twice; the API orders them by
 * position and lists each span once.
 */
function toUnlinkedMentionRanges(mentionRanges: readonly MentionRange[]): UnlinkedMentionRange[] {
  const unlinkedMentionRanges: UnlinkedMentionRange[] = [];
  const sortedMentionRanges = [...mentionRanges].sort(([startA, endA], [startB, endB]) => startA - startB || endA - endB);
  for (const [start, end] of sortedMentionRanges) {
    const previous = unlinkedMentionRanges.at(-1);
    if (previous?.start !== start || previous.end !== end) {
      unlinkedMentionRanges.push({ end, start });
    }
  }

  return unlinkedMentionRanges;
}
