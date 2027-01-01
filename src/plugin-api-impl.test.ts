import type {
  CustomArrayDict,
  LinkSuggestion
} from '@obsidian-typings/obsidian-public-latest';
import type {
  App as AppOriginal,
  PluginManifest,
  Reference,
  TFile
} from 'obsidian';

import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { BacklinkCacheComponent } from './modules/backlinks/backlink-cache-component.ts';
import type { BlockMetadataComponent } from './modules/block-metadata/block-metadata-component.ts';
import type { CodeBlockLinksComponent } from './modules/code-block-links/code-block-links-component.ts';
import type { ExternalLinkIndexComponent } from './modules/external-links/external-link-index-component.ts';
import type { HtmlIndexComponent } from './modules/html/html-index-component.ts';
import type { LinkTextIndexComponent } from './modules/link-texts/link-text-index-component.ts';
import type { NameIndexComponent } from './modules/names/name-index-component.ts';
import type { NameIndex } from './modules/names/name-index.ts';
import type { PropertyValueIndexComponent } from './modules/properties/property-value-index-component.ts';
import type { TagIndexComponent } from './modules/tags/tag-index-component.ts';
import type {
  UnlinkedMentionMatch,
  UnlinkedMentionsComponent
} from './modules/unlinked-mentions/unlinked-mentions-component.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type {
  ApprovedSettingsMigration,
  ShowSettingsMigrationModalParams
} from './settings-migration-modal.ts';

import { BlockMetadataIndex } from './modules/block-metadata/block-metadata-index.ts';
import { CodeBlockLanguages } from './modules/code-block-links/code-block-languages.ts';
import { ExternalLinkIndex } from './modules/external-links/external-link-index.ts';
import { findExternalLinks } from './modules/external-links/external-links.ts';
import { HeadingTimesIndex } from './modules/headings/heading-times-index.ts';
import { findHtmlRanges } from './modules/html/html-ranges.ts';
import { HtmlValidation } from './modules/html/html-validation.ts';
import { LinkTextIndex } from './modules/link-texts/link-text-index.ts';
import { MetadataParsers } from './modules/non-markdown/metadata-parsers.ts';
import { PropertyValueIndex } from './modules/properties/property-value-index.ts';
import { TagIndex } from './modules/tags/tag-index.ts';
import { TitleIndex } from './modules/titles/title-index.ts';
import { PluginApiImpl } from './plugin-api-impl.ts';
import { PLUGIN_API_CONTRACT } from './plugin-api.ts';
import { PluginSettings } from './plugin-settings.ts';
import { showSettingsMigrationModal } from './settings-migration-modal.ts';

vi.mock('./settings-migration-modal.ts', () => ({
  showSettingsMigrationModal: vi.fn()
}));

interface BacklinksSource {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests replace core methods to exercise API fallback behavior.
  getBacklinksForFile: (file: TFile) => CustomArrayDict<Reference>;
}

interface LinkSuggestionsSource {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests replace core methods to exercise API fallback behavior.
  getLinkSuggestions: () => LinkSuggestion[];
}

const SOURCE_PLUGIN_ID = 'alias-quick-switcher';
const CACHED_BACKLINKS = castTo<CustomArrayDict<Reference>>({ source: 'cache' });
const CORE_BACKLINKS = castTo<CustomArrayDict<Reference>>({ source: 'core' });
const INDEXED_SUGGESTIONS: LinkSuggestion[] = [{ file: null, path: 'indexed' }];
const CORE_SUGGESTIONS: LinkSuggestion[] = [{ file: null, path: 'core' }];

describe('PluginApiImpl', () => {
  let htmlIndexComponent: HtmlIndexComponent | null = null;
  let app: App;
  let backlinkCacheComponent: BacklinkCacheComponent | null;
  let blockMetadataComponent: BlockMetadataComponent | null;
  let blockMetadataIndex: BlockMetadataIndex;
  let codeBlockLanguages: CodeBlockLanguages;
  let metadataParsers: MetadataParsers;
  let codeBlockLinksComponent: CodeBlockLinksComponent | null;
  let editAndSaveCallCount: number;
  let linkTextIndex: LinkTextIndex;
  let linkTextIndexComponent: LinkTextIndexComponent | null;
  let nameIndexComponent: NameIndexComponent | null;
  let pluginApi: PluginApiImpl;
  let externalLinkIndexComponent: ExternalLinkIndexComponent | null;
  let propertyValueIndex: PropertyValueIndex;
  let propertyValueIndexComponent: null | PropertyValueIndexComponent;
  let settings: PluginSettings;
  let tagIndexComponent: null | TagIndexComponent;
  let titleIndex: TitleIndex;
  let unlinkedMentionsComponent: null | UnlinkedMentionsComponent;

  beforeEach(() => {
    htmlIndexComponent = null;
    vi.clearAllMocks();
    app = App.createConfigured__();
    settings = new PluginSettings();
    settings.isTitlesModuleEnabled = true;
    editAndSaveCallCount = 0;
    backlinkCacheComponent = null;
    blockMetadataComponent = null;
    blockMetadataIndex = new BlockMetadataIndex();
    codeBlockLanguages = new CodeBlockLanguages();
    codeBlockLinksComponent = null;
    linkTextIndex = new LinkTextIndex();
    linkTextIndexComponent = null;
    nameIndexComponent = null;
    propertyValueIndexComponent = null;
    tagIndexComponent = null;
    externalLinkIndexComponent = null;
    unlinkedMentionsComponent = null;

    const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
      async editAndSave(settingsEditor: (settingsToEdit: PluginSettings) => Promise<void> | void): Promise<void> {
        editAndSaveCallCount++;
        await settingsEditor(settings);
      },
      settings
    });

    titleIndex = new TitleIndex({
      app: castTo<AppOriginal>(app),
      pluginSettingsComponent
    });

    const headingTimesIndex = new HeadingTimesIndex({
      app: castTo<AppOriginal>(app),
      getDataFilePath: (): string => 'heading-times.json',
      pluginSettingsComponent
    });

    propertyValueIndex = new PropertyValueIndex({
      app: castTo<AppOriginal>(app),
      getDataFilePath: (): string => 'property-values.json',
      pluginSettingsComponent
    });

    metadataParsers = new MetadataParsers();
    pluginApi = new PluginApiImpl({
      app: castTo<AppOriginal>(app),
      blockMetadataIndex,
      codeBlockLanguages,
      getBacklinkCacheComponent: (): BacklinkCacheComponent | null => backlinkCacheComponent,
      getBlockMetadataComponent: (): BlockMetadataComponent | null => blockMetadataComponent,
      getCodeBlockLinksComponent: (): CodeBlockLinksComponent | null => codeBlockLinksComponent,
      getExternalLinkIndexComponent: (): ExternalLinkIndexComponent | null => externalLinkIndexComponent,
      getHtmlIndexComponent: (): HtmlIndexComponent | null => htmlIndexComponent,
      getLinkTextIndexComponent: (): LinkTextIndexComponent | null => linkTextIndexComponent,
      getNameIndexComponent: (): NameIndexComponent | null => nameIndexComponent,
      getPropertyValueIndexComponent: (): null | PropertyValueIndexComponent => propertyValueIndexComponent,
      getTagIndexComponent: (): null | TagIndexComponent => tagIndexComponent,
      getUnlinkedMentionsComponent: (): null | UnlinkedMentionsComponent => unlinkedMentionsComponent,
      headingTimesIndex,
      linkTextIndex,
      metadataParsers,
      pluginSettingsComponent,
      propertyValueIndex,
      titleIndex
    });
  });

  function approveAsShown(): void {
    vi.mocked(showSettingsMigrationModal).mockImplementation(
      (params: ShowSettingsMigrationModalParams): Promise<ApprovedSettingsMigration | null> =>
        Promise.resolve({
          shouldEnableTitlesModule: !params.isTitlesModuleEnabled,
          titlePropertyNames: [...params.mergedTitlePropertyNames]
        })
    );
  }

  it('should declare every method the contract names', () => {
    for (const methodName of Object.keys(PLUGIN_API_CONTRACT)) {
      expect(pluginApi).toHaveProperty(methodName, expect.any(Function));
    }
  });

  it('shares HTML candidates and diagnostics, awaits readiness and answers null while disabled', async () => {
    expect(pluginApi.getHtmlRanges('Alpha.md')).toBeNull();
    expect(await pluginApi.getHtmlRangesSafe('Alpha.md')).toBeNull();
    expect(pluginApi.getHtmlDiagnostics('Alpha.md')).toBeNull();
    expect(await pluginApi.getHtmlDiagnosticsSafe('Alpha.md')).toBeNull();
    const ranges = findHtmlRanges({ content: '<script>' });
    const waitForBuild = vi.fn(noopAsync);
    const validation = new HtmlValidation();
    htmlIndexComponent = strictProxy<HtmlIndexComponent>({
      getDiagnostics: (path) => path === 'Alpha.md' ? validation.diagnose(ranges) : null,
      getRanges: (path) => path === 'Alpha.md' ? ranges : null,
      waitForBuild
    });
    expect(pluginApi.getHtmlRanges('Alpha.md')).toEqual(ranges);
    expect(await pluginApi.getHtmlRangesSafe('Alpha.md')).toEqual(ranges);
    expect(pluginApi.getHtmlDiagnostics('Alpha.md')?.map((diagnostic) => diagnostic.kind)).toEqual(['sanitized']);
    expect(await pluginApi.getHtmlDiagnosticsSafe('Alpha.md')).toEqual(pluginApi.getHtmlDiagnostics('Alpha.md'));
    expect(pluginApi.getHtmlDiagnostics('Missing.md')).toBeNull();
    expect(waitForBuild).toHaveBeenCalledTimes(2);
  });

  describe('external links', () => {
    it('should answer null while the module is off', async () => {
      expect(pluginApi.getExternalLinks('Alpha.md')).toBeNull();
      expect(await pluginApi.getExternalLinksSafe('Alpha.md')).toBeNull();
      expect(pluginApi.getExternalLinkHosts()).toBeNull();
      expect(await pluginApi.getExternalLinkHostsSafe()).toBeNull();
      expect(pluginApi.getExternalLinkUrls()).toBeNull();
      expect(await pluginApi.getExternalLinkUrlsSafe('a.com')).toBeNull();
      expect(pluginApi.getPathsLinkingToHost('a.com')).toBeNull();
      expect(await pluginApi.getPathsLinkingToHostSafe('a.com')).toBeNull();
      expect(pluginApi.getPathsLinkingToUrl('a.com')).toBeNull();
      expect(await pluginApi.getPathsLinkingToUrlSafe('a.com')).toBeNull();
      expect(pluginApi.getSimilarHosts('a.com')).toBeNull();
      expect(await pluginApi.getSimilarHostsSafe('a.com')).toBeNull();
    });

    it('should answer from the module\'s index, waiting for its build in the Safe variants', async () => {
      const externalLinkIndex = new ExternalLinkIndex();
      externalLinkIndex.setPath('Alpha.md', findExternalLinks('See https://github.com/a and https://gist.github.com/b'));
      externalLinkIndex.setPath('Bravo.md', findExternalLinks('Typo https://githb.com/a'));
      const waitForBuild = vi.fn().mockResolvedValue(undefined);
      externalLinkIndexComponent = strictProxy<ExternalLinkIndexComponent>({ externalLinkIndex, waitForBuild });

      expect(pluginApi.getExternalLinks('Alpha.md')?.map((link) => link.url)).toEqual(['https://github.com/a', 'https://gist.github.com/b']);
      const bravoLinks = await pluginApi.getExternalLinksSafe('Bravo.md');
      expect(bravoLinks?.map((link) => link.host)).toEqual(['githb.com']);
      expect(pluginApi.getExternalLinkHosts()?.map((usage) => usage.host)).toEqual(['gist.github.com', 'githb.com', 'github.com']);
      const hosts = await pluginApi.getExternalLinkHostsSafe();
      expect(hosts).toHaveLength(3);
      expect(pluginApi.getExternalLinkUrls('github.com')?.map((usage) => usage.url)).toEqual(['https://github.com/a']);
      const urls = await pluginApi.getExternalLinkUrlsSafe();
      expect(urls).toHaveLength(3);
      expect(pluginApi.getPathsLinkingToHost('GitHub.com')).toEqual(['Alpha.md']);
      expect(await pluginApi.getPathsLinkingToHostSafe('githb.com', { shouldIncludeSubdomains: true })).toEqual(['Bravo.md']);
      expect(pluginApi.getPathsLinkingToUrl('https://www.github.com/a/')).toEqual(['Alpha.md']);
      expect(await pluginApi.getPathsLinkingToUrlSafe('https://githb.com/a')).toEqual(['Bravo.md']);
      expect(pluginApi.getSimilarHosts('githb.com')?.map((similarHost) => similarHost.host)).toEqual(['github.com']);
      expect(await pluginApi.getSimilarHostsSafe('github.com', 1)).toEqual([{ distance: 1, host: 'githb.com', noteCount: 1 }]);
      expect(waitForBuild).toHaveBeenCalledTimes(6);
    });
  });

  describe('tags', () => {
    it('should answer null while the module is off', async () => {
      expect(pluginApi.getPathsWithTag('#project')).toBeNull();
      expect(await pluginApi.getPathsWithTagSafe('#project')).toBeNull();
    });

    it('should answer from the module\'s index, waiting for its build in the Safe variant', async () => {
      const tagIndex = new TagIndex();
      tagIndex.setPath('Alpha.md', { bodyTags: new Set(['project/alpha']), frontmatterTags: new Set() });
      tagIndex.setPath('Bravo.md', { bodyTags: new Set(), frontmatterTags: new Set(['project']) });
      const waitForBuild = vi.fn().mockResolvedValue(undefined);
      tagIndexComponent = strictProxy<TagIndexComponent>({ tagIndex, waitForBuild });

      expect(pluginApi.getPathsWithTag('#Project')).toEqual(['Alpha.md', 'Bravo.md']);
      expect(pluginApi.getPathsWithTag('project', { shouldIncludeNestedTags: false })).toEqual(['Bravo.md']);
      expect(await pluginApi.getPathsWithTagSafe('project', { source: 'body' })).toEqual(['Alpha.md']);
      expect(waitForBuild).toHaveBeenCalledOnce();
    });
  });

  describe('block metadata', () => {
    const POSITION = { end: { col: 3, line: 3, offset: 30 }, start: { col: 0, line: 1, offset: 10 } };
    const BLOCK_METADATA = { error: null, position: POSITION, properties: { status: 'done' }, target: null };

    it('should answer null while the module is off', async () => {
      expect(pluginApi.getBlockMetadata('Alpha.md')).toBeNull();
      expect(await pluginApi.getBlockMetadataSafe('Alpha.md')).toBeNull();
      expect(pluginApi.getBlockMetadataWithProperty('status')).toBeNull();
      expect(await pluginApi.getBlockMetadataWithPropertySafe('status', 'done')).toBeNull();
    });

    it('should answer from the index, by path or by file, waiting for its build in the Safe variants', async () => {
      const waitForBuild = vi.fn(noopAsync);
      blockMetadataComponent = strictProxy<BlockMetadataComponent>({ waitForBuild });
      blockMetadataIndex.setPath('Alpha.md', [BLOCK_METADATA]);

      expect(pluginApi.getBlockMetadata('Alpha.md')).toEqual([BLOCK_METADATA]);
      await expect(pluginApi.getBlockMetadataSafe(castTo<TFile>(app.vault.createSync__('Alpha.md', '')))).resolves.toEqual([BLOCK_METADATA]);
      expect(pluginApi.getBlockMetadataWithProperty('status', 'other')).toEqual([]);
      await expect(pluginApi.getBlockMetadataWithPropertySafe('status', 'done')).resolves.toEqual([{ blockMetadata: BLOCK_METADATA, path: 'Alpha.md' }]);
      expect(waitForBuild).toHaveBeenCalledTimes(2);
    });

    it('should tell a subscriber which notes changed until it unsubscribes', () => {
      const callback = vi.fn();
      const unsubscribe = pluginApi.onBlockMetadataChanged(callback);

      blockMetadataIndex.notify(['Alpha.md']);
      unsubscribe();
      blockMetadataIndex.notify(null);

      expect(callback.mock.calls).toEqual([[['Alpha.md']]]);
    });
  });

  describe('code block links', () => {
    it('should answer null while the module is off', async () => {
      expect(pluginApi.getCodeBlockReferences('Alpha.md')).toBeNull();
      expect(await pluginApi.getCodeBlockReferencesSafe('Alpha.md')).toBeNull();
    });

    it('should answer from the module by path, waiting for its build in the Safe variant', async () => {
      const getCodeBlockReferences = vi.fn().mockReturnValue([]);
      const waitForBuild = vi.fn().mockResolvedValue(undefined);
      codeBlockLinksComponent = strictProxy<CodeBlockLinksComponent>({ getCodeBlockReferences, waitForBuild });

      expect(await pluginApi.getCodeBlockReferencesSafe('Alpha.md')).toEqual([]);
      expect(waitForBuild).toHaveBeenCalledOnce();
      expect(getCodeBlockReferences).toHaveBeenCalledWith('Alpha.md');
    });

    it('should register a language even while the module is off, until unregistered', () => {
      const unregister = pluginApi.registerCodeBlockLanguage('ad-*');

      expect(codeBlockLanguages.isIncluded([], 'ad-note')).toBe(true);
      unregister();
      expect(codeBlockLanguages.isIncluded([], 'ad-note')).toBe(false);
    });

    it('registers a metadata parser for the caller lifetime even while its module is off', () => {
      function parser(): null {
        return null;
      }
      const unregister = pluginApi.registerMetadataParser('story', parser);
      expect(metadataParsers.getRegistration('story')?.parser).toBe(parser);
      unregister();
      expect(metadataParsers.getRegistration('story')).toBeNull();
    });
  });

  describe('backlinks', () => {
    it('should answer from the module cache, by path or by file', async () => {
      const getBacklinksForFileAsCore = vi.fn().mockReturnValue(CACHED_BACKLINKS);
      const getBacklinksForFileAsCoreSafe = vi.fn().mockResolvedValue(CACHED_BACKLINKS);
      const getBacklinksForFileOriginal = vi.fn().mockReturnValue(CORE_BACKLINKS);
      backlinkCacheComponent = strictProxy<BacklinkCacheComponent>({
        getBacklinksForFileAsCore,
        getBacklinksForFileAsCoreSafe,
        getBacklinksForFileOriginal
      });
      const file = castTo<TFile>({ path: 'Alpha.md' });

      expect(pluginApi.getBacklinksForFile('Alpha.md')).toBe(CACHED_BACKLINKS);
      await expect(pluginApi.getBacklinksForFileSafe(file)).resolves.toBe(CACHED_BACKLINKS);
      expect(pluginApi.getBacklinksForFileOriginal(file)).toBe(CORE_BACKLINKS);
      expect(getBacklinksForFileAsCore).toHaveBeenCalledWith('Alpha.md');
      expect(getBacklinksForFileAsCoreSafe).toHaveBeenCalledWith(file);
      expect(getBacklinksForFileOriginal).toHaveBeenCalledWith(file);
    });

    it('should answer null while the module is off, and the original from core', async () => {
      const getBacklinksForFile = vi.fn().mockReturnValue(CORE_BACKLINKS);
      castTo<BacklinksSource>(app.metadataCache).getBacklinksForFile = getBacklinksForFile;
      const file = castTo<TFile>({ path: 'Alpha.md' });

      expect(pluginApi.getBacklinksForFile('Alpha.md')).toBeNull();
      await expect(pluginApi.getBacklinksForFileSafe('Alpha.md')).resolves.toBeNull();
      expect(pluginApi.getBacklinksForFileOriginal(file)).toBe(CORE_BACKLINKS);
      expect(getBacklinksForFile).toHaveBeenCalledWith(file);
    });

    it('should answer the unresolved backlinks from the module cache', async () => {
      const getUnresolvedBacklinks = vi.fn().mockReturnValue(CACHED_BACKLINKS);
      const getUnresolvedBacklinksSafe = vi.fn().mockResolvedValue(CACHED_BACKLINKS);
      backlinkCacheComponent = strictProxy<BacklinkCacheComponent>({ getUnresolvedBacklinks, getUnresolvedBacklinksSafe });

      expect(pluginApi.getUnresolvedBacklinks('Ghost')).toBe(CACHED_BACKLINKS);
      await expect(pluginApi.getUnresolvedBacklinksSafe('Ghost#Plan')).resolves.toBe(CACHED_BACKLINKS);
      expect(getUnresolvedBacklinks).toHaveBeenCalledWith('Ghost');
      expect(getUnresolvedBacklinksSafe).toHaveBeenCalledWith('Ghost#Plan');
    });

    it('should answer null for the unresolved backlinks while the module is off', async () => {
      expect(pluginApi.getUnresolvedBacklinks('Ghost')).toBeNull();
      await expect(pluginApi.getUnresolvedBacklinksSafe('Ghost')).resolves.toBeNull();
    });
  });

  describe('names', () => {
    it('should answer from the module index', async () => {
      const getPathsByName = vi.fn().mockReturnValue(['Indexed.md']);
      const getPathsByNameSafe = vi.fn().mockResolvedValue(['Safe.md']);
      nameIndexComponent = strictProxy<NameIndexComponent>({
        getLinkSuggestions: () => INDEXED_SUGGESTIONS,
        getLinkSuggestionsOriginal: () => CORE_SUGGESTIONS,
        getPathsByNameSafe,
        getSuggestionsSafe: () => Promise.resolve(INDEXED_SUGGESTIONS),
        nameIndex: strictProxy<NameIndex>({ getPathsByName })
      });

      expect(pluginApi.getLinkSuggestions()).toBe(INDEXED_SUGGESTIONS);
      await expect(pluginApi.getLinkSuggestionsSafe()).resolves.toBe(INDEXED_SUGGESTIONS);
      expect(pluginApi.getLinkSuggestionsOriginal()).toBe(CORE_SUGGESTIONS);
      expect(pluginApi.getPathsByName('alpha')).toEqual(['Indexed.md']);
      await expect(pluginApi.getPathsByNameSafe('alpha')).resolves.toEqual(['Safe.md']);
      expect(getPathsByName).toHaveBeenCalledWith('alpha');
      expect(getPathsByNameSafe).toHaveBeenCalledWith('alpha');
    });

    it('should answer null while the module is off, and the original from core', async () => {
      const getLinkSuggestions = vi.fn().mockReturnValue(CORE_SUGGESTIONS);
      castTo<LinkSuggestionsSource>(app.metadataCache).getLinkSuggestions = getLinkSuggestions;

      expect(pluginApi.getLinkSuggestions()).toBeNull();
      await expect(pluginApi.getLinkSuggestionsSafe()).resolves.toBeNull();
      expect(pluginApi.getPathsByName('alpha')).toBeNull();
      await expect(pluginApi.getPathsByNameSafe('alpha')).resolves.toBeNull();
      expect(pluginApi.getLinkSuggestionsOriginal()).toBe(CORE_SUGGESTIONS);
      expect(getLinkSuggestions).toHaveBeenCalledOnce();
    });
  });

  it('should read a note heading times by path as well as by file', () => {
    settings.isHeadingsModuleEnabled = true;
    const file = app.vault.createSync__('Alpha.md', '# One\n');
    const expected = [{ created: null, heading: 'One', level: 1, line: 0, modified: null, seen: null, spent: 0 }];

    expect(pluginApi.getHeadingTimes('Alpha.md')).toEqual(expected);
    expect(pluginApi.getHeadingTimes(castTo<never>(file))).toEqual(expected);
  });

  it('should answer no heading times for a path no file answers to', () => {
    settings.isHeadingsModuleEnabled = true;

    expect(pluginApi.getHeadingTimes('Never/Written.md')).toEqual([]);
  });

  it('should answer with the configured property names', () => {
    settings.titlePropertyNames = ['title', 'heading'];

    expect(pluginApi.getTitlePropertyNames()).toEqual(['title', 'heading']);
  });

  it('should read a note titles by path as well as by file', () => {
    const file = app.vault.createSync__('Alpha.md', '---\ntitle: The Real Name\n---\n');

    expect(pluginApi.getTitles('Alpha.md')).toEqual(['The Real Name']);
    expect(pluginApi.getTitles(castTo<never>(file))).toEqual(['The Real Name']);
  });

  it('should answer with nothing for a path no file answers to', () => {
    expect(pluginApi.getTitles('Never/Written.md')).toEqual([]);
  });

  it('should answer with nothing while the module is off', () => {
    app.vault.createSync__('Alpha.md', '---\ntitle: The Real Name\n---\n');
    settings.isTitlesModuleEnabled = false;

    expect(pluginApi.getTitlePropertyNames()).toEqual([]);
    expect(pluginApi.getTitles('Alpha.md')).toEqual([]);
  });

  it('should hand back a fresh array, so a caller may sort it', () => {
    app.vault.createSync__('Alpha.md', '---\ntitle: The Real Name\n---\n');

    const titles = pluginApi.getTitles('Alpha.md');
    titles.length = 0;

    expect(pluginApi.getTitles('Alpha.md')).toEqual(['The Real Name']);
  });

  describe('common aliases', () => {
    beforeEach(() => {
      settings.titleNamePatterns = [['firstName', 'lastName']];
      settings.commonAliases = [['Alexander', 'Alex', 'Sasha']];
      app.vault.createSync__('Alpha.md', '---\nfirstName: Alexander\nlastName: Kovalenko\n---\n');
      app.vault.createSync__('Bravo.md', '---\nfirstName: Peter\nlastName: Kovalenko\n---\n');
      app.vault.createSync__('Charlie.md', '---\nfirstName: Sasha\nlastName: Bondar\n---\n');
    });

    it('should answer for many notes by path as well as by file, listing only the ones that have such names', () => {
      const charlie = castTo<TFile>(app.vault.getFileByPath('Charlie.md'));

      expect(pluginApi.getCommonAliasNames([charlie, 'Bravo.md', 'Missing.md', 'Alpha.md'])).toEqual([
        { names: ['Alexander Bondar', 'Alex Bondar'], path: 'Charlie.md' },
        { names: ['Alex Kovalenko', 'Sasha Kovalenko'], path: 'Alpha.md' }
      ]);
      expect(pluginApi.getTitles('Alpha.md')).toEqual(['Alexander Kovalenko']);
    });

    it('should hand back fresh arrays, so a caller cannot change what is remembered', () => {
      const names = castTo<string[]>(pluginApi.getCommonAliasNames(['Alpha.md'])[0]?.names);
      names.length = 0;

      expect(pluginApi.getCommonAliasNames(['Alpha.md'])).toEqual([{ names: ['Alex Kovalenko', 'Sasha Kovalenko'], path: 'Alpha.md' }]);
    });

    it('should answer with nothing while the module is off', () => {
      settings.isTitlesModuleEnabled = false;

      expect(pluginApi.getCommonAliasNames(['Alpha.md'])).toEqual([]);
    });
  });

  it('should answer a consumer that asks from its own `changed` listener with what the note says now', async () => {
    settings.titleNamePatterns = [['firstName', 'lastName']];
    settings.commonAliases = [['Alexander', 'Alex'], ['Peter', 'Pete']];
    const file = app.vault.createSync__('Alpha.md', '---\nfirstName: Alexander\nlastName: Kovalenko\n---\n');
    expect(pluginApi.getTitles('Alpha.md')).toEqual(['Alexander Kovalenko']);
    expect(pluginApi.getCommonAliasNames(['Alpha.md'])).toEqual([{ names: ['Alex Kovalenko'], path: 'Alpha.md' }]);

    // No listener of this plugin has run: the consumer's was registered first.
    await app.vault.modify(file, '---\nfirstName: Peter\nlastName: Kovalenko\n---\n');

    expect(pluginApi.getCommonAliasNames(['Alpha.md'])).toEqual([{ names: ['Pete Kovalenko'], path: 'Alpha.md' }]);
    expect(pluginApi.getTitles('Alpha.md')).toEqual(['Peter Kovalenko']);
  });

  it('should tell a subscriber that the titles changed with the settings until it unsubscribes', () => {
    const callback = vi.fn();
    const unsubscribe = pluginApi.onTitlesChanged(callback);

    titleIndex.notify();
    unsubscribe();
    titleIndex.notify();

    expect(callback.mock.calls).toEqual([[null]]);
  });

  describe('properties', () => {
    it('should answer null for a property nobody registered', async () => {
      expect(pluginApi.getPathsByPropertyValue('keys', 'a')).toBeNull();
      expect(pluginApi.getPathsWithProperty('keys')).toBeNull();
      expect(await pluginApi.getPathsByPropertyValueSafe('keys', 'a')).toBeNull();
      expect(await pluginApi.getPathsWithPropertySafe('keys')).toBeNull();
    });

    it('should register into the index while the module is off, and answer null until it is on', () => {
      settings.isPropertiesModuleEnabled = false;
      pluginApi.registerPropertyName('keys');
      propertyValueIndex.refresh({ frontmatter: { keys: ['a'] }, path: 'Alpha.md' });

      expect(pluginApi.getPathsByPropertyValue('keys', 'a')).toBeNull();

      settings.isPropertiesModuleEnabled = true;
      expect(pluginApi.getPathsByPropertyValue('keys', 'a')).toEqual(['Alpha.md']);
      expect(pluginApi.getPathsWithProperty('keys')).toEqual(['Alpha.md']);
    });

    it('should register through the module component while the module is on', () => {
      const registerPropertyName = vi.fn();
      propertyValueIndexComponent = strictProxy<PropertyValueIndexComponent>({ registerPropertyName });

      pluginApi.registerPropertyName('keys');

      expect(registerPropertyName).toHaveBeenCalledWith('keys');
      expect(propertyValueIndex.getPropertyNames()).toEqual([]);
    });

    it('should wait for the build before a safe answer', async () => {
      pluginApi.registerPropertyName('keys');
      let resolveBuild: () => void = noop;
      const buildPromise = new Promise<void>((resolve) => {
        resolveBuild = resolve;
      });
      propertyValueIndexComponent = strictProxy<PropertyValueIndexComponent>({
        waitForBuild: async (): Promise<void> => {
          await buildPromise;
        }
      });

      const byValuePromise = pluginApi.getPathsByPropertyValueSafe('keys', 'a');
      const withPropertyPromise = pluginApi.getPathsWithPropertySafe('keys');
      propertyValueIndex.refresh({ frontmatter: { keys: 'a' }, path: 'Alpha.md' });
      resolveBuild();

      expect(await byValuePromise).toEqual(['Alpha.md']);
      expect(await withPropertyPromise).toEqual(['Alpha.md']);
    });

    it('should list dated values, at once and after the build, and null while the module is off', async () => {
      pluginApi.registerPropertyName('due');
      propertyValueIndexComponent = strictProxy<PropertyValueIndexComponent>({ waitForBuild: noopAsync });
      propertyValueIndex.refresh({ frontmatter: { due: '2026-10-26' }, path: 'Alpha.md' });
      const expected = [{ path: 'Alpha.md', propertyName: 'due', value: '2026-10-26' }];

      expect(pluginApi.getDatedValues({ from: '2026-10' })).toEqual(expected);
      expect(await pluginApi.getDatedValuesSafe({ isRecurring: true, to: '10-26' })).toEqual(expected);
      expect(pluginApi.getDatedValues({ propertyNames: ['other'] })).toBeNull();

      settings.isPropertiesModuleEnabled = false;
      expect(pluginApi.getDatedValues({})).toBeNull();
    });

    it('should list the values of a date property that are not dates, at once and after the build, and null while the module is off', async () => {
      // The mocks have no `metadataTypeManager`; no type is assigned, so `birthDate` is a date property by its name.
      castTo<Record<'metadataTypeManager', unknown>>(app).metadataTypeManager = { getAssignedWidget: (): null => null };
      pluginApi.registerPropertyName('birthDate');
      pluginApi.registerPropertyName('keys');
      propertyValueIndexComponent = strictProxy<PropertyValueIndexComponent>({ waitForBuild: noopAsync });
      propertyValueIndex.refresh({ frontmatter: { birthDate: ['1990-10-26', 'unknown'], keys: 'abc' }, path: 'Alpha.md' });
      const expected = [{ path: 'Alpha.md', propertyName: 'birthDate', value: 'unknown' }];

      expect(pluginApi.getNonDateValues()).toEqual(expected);
      expect(await pluginApi.getNonDateValuesSafe()).toEqual(expected);

      settings.isPropertiesModuleEnabled = false;
      expect(pluginApi.getNonDateValues()).toBeNull();
    });
  });

  describe('link texts', () => {
    it('should answer from the index, by path or by file, once the module is on', async () => {
      const waitForBuild = vi.fn(noopAsync);
      linkTextIndexComponent = strictProxy<LinkTextIndexComponent>({ waitForBuild });
      linkTextIndex.setSource('Charlie.md', [{ targetPath: 'Bravo.md', text: 'alpha' }]);

      expect(pluginApi.getLinkTexts('Bravo.md')).toEqual([{ count: 1, sourcePaths: ['Charlie.md'], text: 'alpha' }]);
      await expect(pluginApi.getLinkTextsSafe(castTo<TFile>(app.vault.createSync__('Bravo.md', '')))).resolves.toEqual([{ count: 1, sourcePaths: ['Charlie.md'], text: 'alpha' }]);
      expect(waitForBuild).toHaveBeenCalledOnce();
      expect(pluginApi.getLinkTexts('Unknown.md')).toEqual([]);
    });

    it('should answer null while the module is off', async () => {
      expect(pluginApi.getLinkTexts('Bravo.md')).toBeNull();
      await expect(pluginApi.getLinkTextsSafe('Bravo.md')).resolves.toBeNull();
    });

    it('should tell a subscriber which targets changed until it unsubscribes', () => {
      const callback = vi.fn();
      const unsubscribe = pluginApi.onLinkTextsChanged(callback);

      linkTextIndex.notify(['Bravo.md']);
      unsubscribe();
      linkTextIndex.notify(null);

      expect(callback.mock.calls).toEqual([[['Bravo.md']]]);
    });
  });

  describe('unlinked mentions', () => {
    it('should answer null while the module is off', async () => {
      await expect(pluginApi.getUnlinkedMentions('Alpha.md')).resolves.toBeNull();
    });

    it('should answer empty for a path no file answers to', async () => {
      const getUnlinkedMentions = vi.fn();
      unlinkedMentionsComponent = strictProxy<UnlinkedMentionsComponent>({ getUnlinkedMentions });

      await expect(pluginApi.getUnlinkedMentions('Missing.md')).resolves.toEqual([]);
      expect(getUnlinkedMentions).not.toHaveBeenCalled();
    });

    it('should order the notes by path and their spans by position, each span once', async () => {
      const file = app.vault.createSync__('Alpha.md', '');
      const matches: UnlinkedMentionMatch[] = [
        { content: '', file: castTo<TFile>({ path: 'b.md' }), ranges: [[10, 15], [0, 5], [0, 3], [0, 5]] },
        { content: '', file: castTo<TFile>({ path: 'B.md' }), ranges: [[1, 2]] },
        { content: '', file: castTo<TFile>({ path: 'a.md' }), ranges: [[1, 2]] },
        { content: '', file: castTo<TFile>({ path: 'a.md' }), ranges: [[1, 2]] }
      ];
      const getUnlinkedMentions = vi.fn().mockResolvedValue(matches);
      unlinkedMentionsComponent = strictProxy<UnlinkedMentionsComponent>({ getUnlinkedMentions });

      await expect(pluginApi.getUnlinkedMentions(castTo<TFile>(file))).resolves.toEqual([
        { path: 'B.md', ranges: [{ end: 2, start: 1 }] },
        { path: 'a.md', ranges: [{ end: 2, start: 1 }] },
        { path: 'a.md', ranges: [{ end: 2, start: 1 }] },
        { path: 'b.md', ranges: [{ end: 3, start: 0 }, { end: 5, start: 0 }, { end: 15, start: 10 }] }
      ]);
      expect(getUnlinkedMentions).toHaveBeenCalledWith(file);
    });
  });

  describe('migrateSettings', () => {
    it('should add the proposed name to the list, keeping the current one', async () => {
      approveAsShown();

      const result = await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['subtitle'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: true });
      expect(settings.titlePropertyNames).toEqual(['title', 'subtitle']);
      expect(editAndSaveCallCount).toBe(1);
      expect(vi.mocked(showSettingsMigrationModal)).toHaveBeenCalledWith(expect.objectContaining({
        currentTitlePropertyNames: ['title'],
        mergedTitlePropertyNames: ['title', 'subtitle'],
        proposedTitlePropertyNames: ['subtitle']
      }));
    });

    it('should write what the user edited the list to', async () => {
      vi.mocked(showSettingsMigrationModal).mockResolvedValue({
        shouldEnableTitlesModule: false,
        titlePropertyNames: ['heading']
      });

      await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['subtitle'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(settings.titlePropertyNames).toEqual(['heading']);
    });

    it('should write nothing and report it when the user cancels', async () => {
      vi.mocked(showSettingsMigrationModal).mockResolvedValue(null);

      const result = await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['subtitle'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: false });
      expect(settings.titlePropertyNames).toEqual(['title']);
      expect(editAndSaveCallCount).toBe(0);
    });

    it('should ask nothing when the name is already listed in another casing and the module is on', async () => {
      const result = await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['Title'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: true });
      expect(vi.mocked(showSettingsMigrationModal)).not.toHaveBeenCalled();
      expect(editAndSaveCallCount).toBe(0);
    });

    it('should ask nothing when nothing is proposed', async () => {
      settings.isTitlesModuleEnabled = false;

      const result = await pluginApi.migrateSettings({
        proposedSettings: {},
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: true });
      expect(vi.mocked(showSettingsMigrationModal)).not.toHaveBeenCalled();
    });

    it('should still ask, and offer the module, when the name is listed but the module is off', async () => {
      settings.isTitlesModuleEnabled = false;
      approveAsShown();

      const result = await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['title'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: true });
      expect(vi.mocked(showSettingsMigrationModal)).toHaveBeenCalledWith(expect.objectContaining({ isTitlesModuleEnabled: false }));
      expect(settings.isTitlesModuleEnabled).toBe(true);
    });

    it('should name the proposing plugin by its manifest name, falling back to its id', async () => {
      approveAsShown();
      app.plugins.manifests[SOURCE_PLUGIN_ID] = castTo<PluginManifest>({ name: 'Alias Quick Switcher' });

      await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['subtitle'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });
      await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['heading'] },
        sourcePluginId: 'unknown-plugin'
      });

      expect(vi.mocked(showSettingsMigrationModal).mock.calls.map(([params]) => params.sourcePluginName)).toEqual([
        'Alias Quick Switcher',
        'unknown-plugin'
      ]);
    });

    it('should refuse a proposal whose names are not strings', async () => {
      await expect(pluginApi.migrateSettings({
        proposedSettings: castTo<never>({ titlePropertyNames: [42] }),
        sourcePluginId: SOURCE_PLUGIN_ID
      })).rejects.toThrow(TypeError);
    });

    it('should show two proposals one after another, the second merging into what the first wrote', async () => {
      approveAsShown();

      await Promise.all([
        pluginApi.migrateSettings({ proposedSettings: { titlePropertyNames: ['subtitle'] }, sourcePluginId: SOURCE_PLUGIN_ID }),
        pluginApi.migrateSettings({ proposedSettings: { titlePropertyNames: ['heading'] }, sourcePluginId: 'another-plugin' })
      ]);

      expect(settings.titlePropertyNames).toEqual(['title', 'subtitle', 'heading']);
    });

    it('should release the queue after a failure, so the next proposal still runs', async () => {
      await expect(pluginApi.migrateSettings({
        proposedSettings: castTo<never>({ titlePropertyNames: 'subtitle' }),
        sourcePluginId: SOURCE_PLUGIN_ID
      })).rejects.toThrow(TypeError);

      approveAsShown();
      const result = await pluginApi.migrateSettings({
        proposedSettings: { titlePropertyNames: ['subtitle'] },
        sourcePluginId: SOURCE_PLUGIN_ID
      });

      expect(result).toEqual({ isApplied: true });
    });
  });
});
