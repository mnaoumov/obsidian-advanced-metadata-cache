/* eslint-disable @typescript-eslint/no-extraneous-class -- Test mocks of the plugin's own sibling modules need constructor-only classes. */
import type { PluginApiDeclaration } from '@mnaoumov/obsidian-lib/plugin/plugin-api';
import type {
  App as AppOriginal,
  MarkdownPostProcessorContext,
  PluginManifest
} from 'obsidian';

import { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Component } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { BlockMetadataIndex } from './modules/block-metadata/block-metadata-index.ts';
import type { HeadingTimesIndex } from './modules/headings/heading-times-index.ts';
import type { ModuleDefinition } from './modules/modules-component.ts';
import type { TitleIndex } from './modules/titles/title-index.ts';

import { NonMarkdownComponent } from './modules/non-markdown/non-markdown-component.ts';
import { PLUGIN_API_VERSION } from './plugin-api-version.ts';
import { PLUGIN_API_CONTRACT } from './plugin-api.ts';
import { PluginSettings } from './plugin-settings.ts';

// --- Mocks for the plugin's OWN sibling modules (allowed: not @mnaoumov/obsidian-lib / obsidian-test-mocks) ---

const hoisted = vi.hoisted(() => ({
  backlinkCacheComponent: { isBacklinkCacheComponent: true },
  backlinksModuleComponentConstructor: vi.fn(),
  hasEnabledModule: true,
  headingTimesComponentConstructor: vi.fn(),
  loadedModules: new Map<string>(),
  modulesComponentConstructor: vi.fn(),
  nameIndexComponentConstructor: vi.fn(),
  pluginDataSyncClose: vi.fn(),
  pluginSettingsComponentConstructor: vi.fn(),
  pluginSettingsTabConstructor: vi.fn(),
  refreshOpenBases: vi.fn(),
  registerBlockMetadataFormulaFunctions: vi.fn(),
  titleIndexComponentConstructor: vi.fn(),
  titleSettingsWatcherComponentConstructor: vi.fn()
}));

// `PluginDataHandler` and `PluginEventSourceImpl` are NOT stubbed: the base
// builds its own settings component out of them during `onload`, and that component really calls
// `pluginEventSource.on`, so a bare `vi.fn()` double makes the base throw before `onloadImpl` runs.
vi.mock('./plugin-settings-component.ts', () => ({
  // Extends the real obsidian-test-mocks Component so the real addChild lifecycle can load it.
  PluginSettingsComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.pluginSettingsComponentConstructor(params);
    }
  }
}));

vi.mock('./plugin-settings-tab.ts', () => ({
  PluginSettingsTab: class {
    public constructor(params: unknown) {
      hoisted.pluginSettingsTabConstructor(params);
    }
  }
}));

// The real component reads the settings component's own event surface, which the stub above does not
// carry; what this file is about is which modules the plugin declares, not how they are switched.
vi.mock('./modules/modules-component.ts', () => ({
  ModulesComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.modulesComponentConstructor(params);
    }

    public getModuleComponent(moduleId: string): unknown {
      return hoisted.loadedModules.get(moduleId) ?? null;
    }

    public hasEnabledModule(): boolean {
      return hoisted.hasEnabledModule;
    }
  }
}));

vi.mock('./modules/backlinks/backlinks-module-component.ts', () => ({
  BacklinksModuleComponent: class extends Component {
    public readonly backlinkCacheComponent = hoisted.backlinkCacheComponent;

    public constructor(params: unknown) {
      super();
      hoisted.backlinksModuleComponentConstructor(params);
    }
  }
}));

vi.mock('./modules/names/name-index-component.ts', () => ({
  NameIndexComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.nameIndexComponentConstructor(params);
    }
  }
}));

vi.mock('./modules/titles/title-index-component.ts', () => ({
  TitleIndexComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.titleIndexComponentConstructor(params);
    }
  }
}));

// The real component listens to the settings component's own event surface, which the stub above does not carry.
vi.mock('./modules/titles/title-settings-watcher-component.ts', () => ({
  TitleSettingsWatcherComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.titleSettingsWatcherComponentConstructor(params);
    }
  }
}));

// The real one opens IndexedDB, which this environment has none of; what it does is covered by its own suite.
vi.mock('./persistence/plugin-data-sync.ts', () => ({
  PluginDataSync: class {
    public async close(): Promise<void> {
      hoisted.pluginDataSyncClose();
      await noopAsync();
    }

    public async ensureLoaded(): Promise<void> {
      await noopAsync();
    }

    public isPluginDataPath(path: string): boolean {
      return path === 'plugin-data-path';
    }
  }
}));

// The real component listens to the settings component's own event surface, which the stub above does not carry.
vi.mock('./persistence/plugin-data-folder-exclusion-component.ts', () => ({
  PluginDataFolderExclusionComponent: class extends Component {}
}));

vi.mock('./modules/block-metadata/block-metadata-formula-functions.ts', () => ({
  registerBlockMetadataFormulaFunctions: hoisted.registerBlockMetadataFormulaFunctions
}));

vi.mock('./modules/block-metadata/open-bases-refresh.ts', () => ({
  refreshOpenBases: hoisted.refreshOpenBases
}));

vi.mock('./modules/headings/heading-times-component.ts', () => ({
  HeadingTimesComponent: class extends Component {
    public constructor(params: unknown) {
      super();
      hoisted.headingTimesComponentConstructor(params);
    }
  }
}));

// eslint-disable-next-line import-x/first -- vi.mock must precede imports.
import { HeadingTimesDisplayComponent } from './modules/headings/heading-times-display-component.ts';
// eslint-disable-next-line import-x/first -- vi.mock must precede imports.
import { isPluginDataPath } from './persistence/storage-paths.ts';
// eslint-disable-next-line import-x/first -- vi.mock must precede imports.
import { Plugin } from './plugin.ts';

interface ApiModuleGetters {
  readonly getBacklinkCacheComponent: () => unknown;
  readonly getBlockMetadataComponent: () => unknown;
  readonly getCodeBlockLinksComponent: () => unknown;
  readonly getExternalLinkIndexComponent: () => unknown;
  readonly getHtmlIndexComponent: () => unknown;
  readonly getLinkTextIndexComponent: () => unknown;
  readonly getNameIndexComponent: () => unknown;
  readonly getPropertyValueIndexComponent: () => unknown;
  readonly getTagIndexComponent: () => unknown;
  readonly getUnlinkedMentionsComponent: () => unknown;
}

interface BlockMetadataIndexHolder {
  readonly blockMetadataIndex: BlockMetadataIndex;
}

interface HeadingTimesIndexHolder {
  readonly headingTimesIndex: HeadingTimesIndex;
}

interface HeadingTimesIndexPathReader {
  readonly getDataFilePath: () => string;
  readonly storage: LegacyPathStorage;
}
interface LegacyPathParams {
  readonly getLegacyPath: () => string;
}

interface LegacyPathStorage {
  readonly params: LegacyPathParams;
}

interface ModuleDefinitionsHolder {
  readonly moduleDefinitions: readonly ModuleDefinition[];
}

interface PluginApisReader {
  readonly getPluginApis: () => PluginApiDeclaration[];
}

interface PropertyValueIndexHolder {
  readonly propertyValueIndex: HeadingTimesIndexPathReader;
}

interface SettingTabsHolder {
  readonly settingTabs__: unknown[];
}

interface TitleIndexHolder {
  readonly titleIndex: TitleIndex;
}

function createApp(): AppOriginal {
  const appMock = App.createConfigured__();
  // The mock metadata cache lacks `initialized`, which the wait for Obsidian's indexing reads.
  Object.defineProperty(appMock.metadataCache, 'initialized', { configurable: true, value: true });
  appMock.workspace.onLayoutReady = vi.fn((callback: () => void) => {
    callback();
  });
  return appMock.asOriginalType__();
}

async function createLoadedPlugin(app: AppOriginal, manifest = createManifest()): Promise<Plugin> {
  const plugin = new Plugin(app, manifest);
  await plugin.onload();
  return plugin;
}

function createManifest(extra: Partial<PluginManifest> = {}): PluginManifest {
  return strictProxy<PluginManifest>({
    // eslint-disable-next-line unicorn/name-replacements -- Obsidian's own `PluginManifest` member.
    dir: 'plugins-root/advanced-metadata-cache',
    ...extra,
    id: 'advanced-metadata-cache',
    name: 'Advanced Metadata Cache',
    version: '1.0.0'
  });
}

function getModuleDefinitions(): readonly ModuleDefinition[] {
  return castTo<ModuleDefinitionsHolder>(hoisted.modulesComponentConstructor.mock.calls[0]?.[0]).moduleDefinitions;
}

async function waitForTimers(): Promise<void> {
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

afterEach(() => {
  vi.clearAllMocks();
  hoisted.loadedModules.clear();
  hoisted.hasEnabledModule = true;
});

describe('Plugin', () => {
  it('should create a plugin instance', async () => {
    const plugin = await createLoadedPlugin(createApp());
    expect(plugin).toBeInstanceOf(Plugin);
  });

  it('should answer which paths are its own data from its sync owner while loaded, and from the known folders after', async () => {
    // Loaded through `load()`, which is what makes `unload()` run the registered cleanups.
    const app = createApp();
    const trigger = vi.spyOn(app.workspace, 'trigger');
    const plugin = new Plugin(app, createManifest());
    plugin.load();
    // The base announces itself once its whole feature surface, where the cleanup is registered, is up.
    await vi.waitFor(() => {
      expect(trigger.mock.calls.some(([name]) => name.endsWith('plugin-loaded'))).toBe(true);
    });
    expect(isPluginDataPath('plugin-data-path')).toBe(true);
    expect(isPluginDataPath('Plugin data/advanced-metadata-cache/a.md')).toBe(false);

    plugin.unload();

    await vi.waitFor(() => {
      expect(hoisted.pluginDataSyncClose).toHaveBeenCalledOnce();
    });
    expect(isPluginDataPath('plugin-data-path')).toBe(false);
    expect(isPluginDataPath('Plugin data/advanced-metadata-cache/a.md')).toBe(true);
  });

  it('should wire up all components in onloadImpl', async () => {
    await createLoadedPlugin(createApp());
    expect(hoisted.pluginSettingsComponentConstructor).toHaveBeenCalledOnce();
    expect(hoisted.pluginSettingsTabConstructor).toHaveBeenCalledOnce();
    expect(hoisted.modulesComponentConstructor).toHaveBeenCalledOnce();
  });

  it('should add the plugin settings tab via its child component', async () => {
    const plugin = await createLoadedPlugin(createApp());
    expect(castTo<SettingTabsHolder>(plugin).settingTabs__).toHaveLength(1);
  });

  it.each([
    { expectedNoticeCount: 1, hasEnabledModule: true },
    { expectedNoticeCount: 0, hasEnabledModule: false }
  ])('should start $expectedNoticeCount indexing notice(s) when having an enabled module is $hasEnabledModule', async ({ expectedNoticeCount, hasEnabledModule }) => {
    const showNoticeAfterDelay = vi.spyOn(PluginNoticeComponent.prototype, 'showNoticeAfterDelay');
    hoisted.hasEnabledModule = hasEnabledModule;
    await createLoadedPlugin(createApp());
    await waitForTimers();
    expect(showNoticeAfterDelay).toHaveBeenCalledTimes(expectedNoticeCount);
    showNoticeAfterDelay.mockRestore();
  });

  it('should declare every module', async () => {
    await createLoadedPlugin(createApp());
    expect(getModuleDefinitions().map((moduleDefinition) => moduleDefinition.moduleId)).toStrictEqual(['backlinks', 'names', 'titles', 'headings', 'properties', 'unlinked-mentions', 'link-texts', 'code-block-links', 'tags', 'external-links', 'html', 'non-markdown', 'block-metadata', 'heading-times-display']);
  });

  it('should gate the block metadata module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const definition = getModuleDefinitions().find((candidate) => candidate.moduleId === 'block-metadata');
    const settings = new PluginSettings();
    expect(definition?.getIsEnabled(settings)).toBe(false);
    settings.isBlockMetadataModuleEnabled = true;
    expect(definition?.getIsEnabled(settings)).toBe(true);
  });

  it('should show heading times only while both the headings module and its setting are on, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const definition = getModuleDefinitions().find((candidate) => candidate.moduleId === 'heading-times-display');
    const settings = new PluginSettings();
    expect(definition?.getIsEnabled(settings)).toBe(false);
    settings.shouldShowHeadingTimes = true;
    expect(definition?.getIsEnabled(settings)).toBe(false);
    settings.isHeadingsModuleEnabled = true;
    expect(definition?.getIsEnabled(settings)).toBe(true);
    expect(definition?.createComponent().constructor.name).toBe('HeadingTimesDisplayComponent');
  });

  it('should hand a Reading view section to the heading times module only while it is loaded', async () => {
    const plugin = new Plugin(createApp(), createManifest());
    const registerMarkdownPostProcessor = vi.spyOn(plugin, 'registerMarkdownPostProcessor');
    await plugin.onload();
    const postProcessor = registerMarkdownPostProcessor.mock.calls.at(-1)?.[0];
    const el = createDiv();
    const context = strictProxy<MarkdownPostProcessorContext>({});

    await postProcessor?.(el, context);

    const moduleComponent = castTo<HeadingTimesDisplayComponent>(Object.create(HeadingTimesDisplayComponent.prototype));
    const processReadingView = vi.spyOn(moduleComponent, 'processReadingView').mockReturnValue(undefined);
    hoisted.loadedModules.set('heading-times-display', moduleComponent);
    await postProcessor?.(el, context);
    expect(processReadingView).toHaveBeenCalledExactlyOnceWith(el, context);
  });

  it('gates HTML indexing on its own opt-in setting and creates its component', async () => {
    await createLoadedPlugin(createApp());
    const definition = getModuleDefinitions().find((candidate) => candidate.moduleId === 'html');
    const settings = new PluginSettings();
    expect(definition?.getIsEnabled(settings)).toBe(false);
    settings.isHtmlModuleEnabled = true;
    expect(definition?.getIsEnabled(settings)).toBe(true);
    expect(definition?.createComponent().constructor.name).toBe('HtmlIndexComponent');
  });

  it('keeps non-Markdown registrations usable by default and gives their module its own toggle', async () => {
    await createLoadedPlugin(createApp());
    const definition = getModuleDefinitions().find((candidate) => candidate.moduleId === 'non-markdown');
    const settings = new PluginSettings();
    expect(definition?.getIsEnabled(settings)).toBe(true);
    settings.isNonMarkdownModuleEnabled = false;
    expect(definition?.getIsEnabled(settings)).toBe(false);
    expect(definition?.createComponent()).toBeInstanceOf(NonMarkdownComponent);
  });

  it('should gate the backlinks module on its own setting', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[0];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
    settings.isBacklinksModuleEnabled = false;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
  });

  it('should build the backlinks module on demand', async () => {
    await createLoadedPlugin(createApp());
    getModuleDefinitions()[0]?.createComponent();
    expect(hoisted.backlinksModuleComponentConstructor).toHaveBeenCalledOnce();
  });

  it('should gate the names module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[1];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isNamesModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should build the names module on demand, handing it the app', async () => {
    const app = createApp();
    await createLoadedPlugin(app);
    getModuleDefinitions()[1]?.createComponent();
    expect(hoisted.nameIndexComponentConstructor).toHaveBeenCalledWith(expect.objectContaining({ app }));
  });

  it('should gate the titles module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[2];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isTitlesModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should build the titles module on demand, handing it the app', async () => {
    const app = createApp();
    await createLoadedPlugin(app);
    getModuleDefinitions()[2]?.createComponent();
    expect(hoisted.titleIndexComponentConstructor).toHaveBeenCalledWith(expect.objectContaining({ app }));
  });

  it('should watch the settings for the same title index whatever the titles module is doing', async () => {
    await createLoadedPlugin(createApp());

    getModuleDefinitions().find((moduleDefinition) => moduleDefinition.moduleId === 'titles')?.createComponent();
    const titlesParams = castTo<TitleIndexHolder>(hoisted.titleIndexComponentConstructor.mock.calls[0]?.[0]);
    const watcherParams = castTo<TitleIndexHolder>(hoisted.titleSettingsWatcherComponentConstructor.mock.calls[0]?.[0]);

    expect(hoisted.titleSettingsWatcherComponentConstructor).toHaveBeenCalledOnce();
    expect(watcherParams.titleIndex).toBe(titlesParams.titleIndex);
  });

  it('should hand the names and titles modules the SAME title index, which is why either may be off', async () => {
    const app = createApp();
    await createLoadedPlugin(app);
    getModuleDefinitions()[1]?.createComponent();
    getModuleDefinitions()[2]?.createComponent();

    const namesParams = castTo<TitleIndexHolder>(hoisted.nameIndexComponentConstructor.mock.calls[0]?.[0]);
    const titlesParams = castTo<TitleIndexHolder>(hoisted.titleIndexComponentConstructor.mock.calls[0]?.[0]);

    expect(namesParams.titleIndex).toBe(titlesParams.titleIndex);
  });

  it('should gate the headings module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[3];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isHeadingsModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should build the headings module on demand, keeping its index in the plugin folder', async () => {
    const app = createApp();
    await createLoadedPlugin(
      app,
      createManifest({
        // eslint-disable-next-line unicorn/name-replacements -- Obsidian's own `PluginManifest` member.
        dir: 'plugins-root/custom-folder'
      })
    );
    getModuleDefinitions()[3]?.createComponent();

    const params = castTo<HeadingTimesIndexHolder>(hoisted.headingTimesComponentConstructor.mock.calls[0]?.[0]);
    expect(castTo<HeadingTimesIndexPathReader>(params.headingTimesIndex).getDataFilePath()).toBe('plugins-root/custom-folder/heading-times.json');
    expect(castTo<HeadingTimesIndexPathReader>(params.headingTimesIndex).storage.params.getLegacyPath()).toBe('plugins-root/custom-folder/heading-times.json');
  });

  it('should fall back to the folder named by the plugin id when the manifest names none', async () => {
    const app = createApp();
    await createLoadedPlugin(
      app,
      createManifest(castTo<Partial<PluginManifest>>({
        // eslint-disable-next-line unicorn/name-replacements -- Obsidian's own `PluginManifest` member.
        dir: undefined
      }))
    );
    getModuleDefinitions()[3]?.createComponent();

    const params = castTo<HeadingTimesIndexHolder>(hoisted.headingTimesComponentConstructor.mock.calls[0]?.[0]);
    expect(castTo<HeadingTimesIndexPathReader>(params.headingTimesIndex).getDataFilePath()).toBe(`${app.vault.configDir}/plugins/advanced-metadata-cache/heading-times.json`);
  });

  it('should gate the properties module on its own setting, and leave it on by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[4];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
    settings.isPropertiesModuleEnabled = false;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
  });

  it('should gate the unlinked mentions module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[5];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isUnlinkedMentionsModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should gate the link texts module on its own setting, and leave it on by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[6];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
    settings.isLinkTextsModuleEnabled = false;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
  });

  it('should gate the code block links module on its own setting, and leave it on by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[7];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
    settings.isCodeBlockLinksModuleEnabled = false;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
  });

  it('should gate the tags module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[8];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isTagsModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should gate the external links module on its own setting, and leave it off by default', async () => {
    await createLoadedPlugin(createApp());
    const settings = new PluginSettings();
    const moduleDefinition = getModuleDefinitions()[9];

    expect(moduleDefinition?.getIsEnabled(settings)).toBe(false);
    settings.isExternalLinksModuleEnabled = true;
    expect(moduleDefinition?.getIsEnabled(settings)).toBe(true);
  });

  it('should build the properties module on demand, keeping its index in the plugin folder', async () => {
    await createLoadedPlugin(
      createApp(),
      createManifest({
        // eslint-disable-next-line unicorn/name-replacements -- Obsidian's own `PluginManifest` member.
        dir: 'plugins-root/custom-folder'
      })
    );
    const component = getModuleDefinitions()[4]?.createComponent();

    expect(castTo<PropertyValueIndexHolder>(component).propertyValueIndex.storage.params.getLegacyPath()).toBe('plugins-root/custom-folder/property-values.json');
    expect(castTo<PropertyValueIndexHolder>(component).propertyValueIndex.getDataFilePath()).toBe(
      'plugins-root/custom-folder/property-values.json'
    );
  });

  it('should build the unlinked mentions module on demand, keeping its index in the plugin folder', async () => {
    await createLoadedPlugin(
      createApp(),
      createManifest({
        // eslint-disable-next-line unicorn/name-replacements -- Obsidian's own `PluginManifest` member.
        dir: 'plugins-root/custom-folder'
      })
    );
    const component = getModuleDefinitions()[5]?.createComponent();

    expect(castTo<HeadingTimesIndexPathReader>(component).getDataFilePath()).toBe('plugins-root/custom-folder/unlinked-mentions.json');
    expect(castTo<HeadingTimesIndexPathReader>(component).storage.params.getLegacyPath()).toBe('plugins-root/custom-folder/unlinked-mentions.json');
  });

  it('should publish its API under the contract it declares, and only once loaded', async () => {
    const plugin = new Plugin(createApp(), createManifest());

    expect(castTo<PluginApisReader>(plugin).getPluginApis()).toEqual([]);

    await plugin.onload();
    const pluginApis = castTo<PluginApisReader>(plugin).getPluginApis();

    expect(pluginApis).toHaveLength(1);
    expect(pluginApis[0]?.apiVersion).toBe(PLUGIN_API_VERSION);
    expect(pluginApis[0]?.contract).toBe(PLUGIN_API_CONTRACT);

    for (const methodName of Object.keys(PLUGIN_API_CONTRACT)) {
      expect(pluginApis[0]?.api).toHaveProperty(methodName, expect.any(Function));
    }
  });

  it('should hand the API the components of the modules running now, and null while they are off', async () => {
    const plugin = await createLoadedPlugin(createApp());
    const moduleGetters = castTo<ApiModuleGetters>(castTo<PluginApisReader>(plugin).getPluginApis()[0]?.api);

    expect(moduleGetters.getBacklinkCacheComponent()).toBeNull();
    expect(moduleGetters.getBlockMetadataComponent()).toBeNull();
    expect(moduleGetters.getCodeBlockLinksComponent()).toBeNull();
    expect(moduleGetters.getLinkTextIndexComponent()).toBeNull();
    expect(moduleGetters.getNameIndexComponent()).toBeNull();
    expect(moduleGetters.getPropertyValueIndexComponent()).toBeNull();
    expect(moduleGetters.getTagIndexComponent()).toBeNull();
    expect(moduleGetters.getExternalLinkIndexComponent()).toBeNull();
    expect(moduleGetters.getHtmlIndexComponent()).toBeNull();
    expect(moduleGetters.getUnlinkedMentionsComponent()).toBeNull();

    hoisted.loadedModules.set('backlinks', getModuleDefinitions()[0]?.createComponent());
    const nameIndexComponent = getModuleDefinitions()[1]?.createComponent();
    hoisted.loadedModules.set('names', nameIndexComponent);
    const propertyValueIndexComponent = getModuleDefinitions()[4]?.createComponent();
    hoisted.loadedModules.set('properties', propertyValueIndexComponent);
    const unlinkedMentionsComponent = getModuleDefinitions()[5]?.createComponent();
    hoisted.loadedModules.set('unlinked-mentions', unlinkedMentionsComponent);
    const linkTextIndexComponent = getModuleDefinitions()[6]?.createComponent();
    hoisted.loadedModules.set('link-texts', linkTextIndexComponent);
    const codeBlockLinksComponent = getModuleDefinitions()[7]?.createComponent();
    hoisted.loadedModules.set('code-block-links', codeBlockLinksComponent);
    const tagIndexComponent = getModuleDefinitions()[8]?.createComponent();
    hoisted.loadedModules.set('tags', tagIndexComponent);
    const externalLinkIndexComponent = getModuleDefinitions()[9]?.createComponent();
    hoisted.loadedModules.set('external-links', externalLinkIndexComponent);
    const htmlIndexComponent = getModuleDefinitions().find((definition) => definition.moduleId === 'html')?.createComponent();
    hoisted.loadedModules.set('html', htmlIndexComponent);
    const blockMetadataComponent = getModuleDefinitions().find((definition) => definition.moduleId === 'block-metadata')?.createComponent();
    hoisted.loadedModules.set('block-metadata', blockMetadataComponent);

    expect(moduleGetters.getBacklinkCacheComponent()).toBe(hoisted.backlinkCacheComponent);
    expect(moduleGetters.getNameIndexComponent()).toBe(nameIndexComponent);
    expect(moduleGetters.getPropertyValueIndexComponent()).toBe(propertyValueIndexComponent);
    expect(moduleGetters.getUnlinkedMentionsComponent()).toBe(unlinkedMentionsComponent);
    expect(moduleGetters.getLinkTextIndexComponent()).toBe(linkTextIndexComponent);
    expect(moduleGetters.getCodeBlockLinksComponent()).toBe(codeBlockLinksComponent);
    expect(moduleGetters.getTagIndexComponent()).toBe(tagIndexComponent);
    expect(moduleGetters.getExternalLinkIndexComponent()).toBe(externalLinkIndexComponent);
    expect(moduleGetters.getHtmlIndexComponent()).toBe(htmlIndexComponent);
    expect(moduleGetters.getBlockMetadataComponent()).toBe(blockMetadataComponent);
  });

  it('should register the block metadata formula functions, answering null while the module is off, and refresh open bases on a whole-index change', async () => {
    const app = createApp();
    const plugin = await createLoadedPlugin(app);
    const [registeredPlugin, getBlockMetadata] = castTo<[unknown, (path: string) => unknown]>(hoisted.registerBlockMetadataFormulaFunctions.mock.calls[0]);
    expect(registeredPlugin).toBe(plugin);
    expect(getBlockMetadata('Alpha.md')).toBeNull();

    const blockMetadataComponent = getModuleDefinitions().find((definition) => definition.moduleId === 'block-metadata')?.createComponent();
    hoisted.loadedModules.set('block-metadata', blockMetadataComponent);
    expect(getBlockMetadata('Alpha.md')).toEqual([]);

    const { blockMetadataIndex } = castTo<BlockMetadataIndexHolder>(blockMetadataComponent);
    blockMetadataIndex.notify(['Alpha.md']);
    expect(hoisted.refreshOpenBases).not.toHaveBeenCalled();
    blockMetadataIndex.notify(null);
    expect(hoisted.refreshOpenBases).toHaveBeenCalledWith(app);
  });

  it('should register the open demo vault command via its command handler', async () => {
    const plugin = new Plugin(createApp(), createManifest());
    const addCommandSpy = vi.spyOn(plugin, 'addCommand');
    await plugin.onload();
    expect(addCommandSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'open-demo-vault' }));
  });

  it('should register each community command once', async () => {
    const plugin = new Plugin(createApp(), createManifest());
    const addCommandSpy = vi.spyOn(plugin, 'addCommand');
    await plugin.onload();
    const commandIds = addCommandSpy.mock.calls.map(([command]) => command.id);
    for (const commandId of ['report-bug', 'request-feature', 'start-discussion']) {
      expect(commandIds.filter((id) => id === commandId)).toHaveLength(1);
    }
  });
});
/* eslint-enable @typescript-eslint/no-extraneous-class -- End of test file. */
