import type { PluginApiDeclaration } from '@mnaoumov/obsidian-lib/plugin/plugin-api';

import { OpenDemoVaultCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-demo-vault-command-handler';
import { CallbackMetadataCacheReadyComponent } from '@mnaoumov/obsidian-lib/components/metadata-cache-ready-component';
import { PluginSettingsTabComponent } from '@mnaoumov/obsidian-lib/components/plugin-settings-tab-component';
import { ReconfigurableEditorExtensionComponent } from '@mnaoumov/obsidian-lib/components/reconfigurable-editor-extension-component';
import { PluginDataHandler } from '@mnaoumov/obsidian-lib/data-handler';
import { PluginEditorExtensionRegistrar } from '@mnaoumov/obsidian-lib/editor-extension-registrar';
import { PluginEditorSuggestRegistrar } from '@mnaoumov/obsidian-lib/editor-suggest-registrar';
import { retryOnFileSystemTimeout } from '@mnaoumov/obsidian-lib/file-system-timeout';
import { PluginMarkdownCodeBlockProcessorRegistrar } from '@mnaoumov/obsidian-lib/markdown-code-block-processor-registrar';
import { PluginMarkdownPostProcessorRegistrar } from '@mnaoumov/obsidian-lib/markdown-post-processor-registrar';
import { PluginBase } from '@mnaoumov/obsidian-lib/plugin/plugin';
import { PluginEventSourceImpl } from '@mnaoumov/obsidian-lib/plugin/plugin-event-source';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { noop } from '@mnaoumov/typescript-lib/function';
import { normalizePath } from 'obsidian';

import type { BacklinkCacheComponent } from './modules/backlinks/backlink-cache-component.ts';

import { BacklinksModuleComponent } from './modules/backlinks/backlinks-module-component.ts';
import { BlockMetadataComponent } from './modules/block-metadata/block-metadata-component.ts';
import { registerBlockMetadataFormulaFunctions } from './modules/block-metadata/block-metadata-formula-functions.ts';
import { BlockMetadataIndex } from './modules/block-metadata/block-metadata-index.ts';
import { HeadingPropertySuggest } from './modules/block-metadata/heading-property-suggest.ts';
import { refreshOpenBases } from './modules/block-metadata/open-bases-refresh.ts';
import { CodeBlockLanguages } from './modules/code-block-links/code-block-languages.ts';
import { CodeBlockLinksComponent } from './modules/code-block-links/code-block-links-component.ts';
import { ExternalLinkIndexComponent } from './modules/external-links/external-link-index-component.ts';
import { HeadingTimesComponent } from './modules/headings/heading-times-component.ts';
import { HeadingTimesDisplayComponent } from './modules/headings/heading-times-display-component.ts';
import { HeadingTimesIndex } from './modules/headings/heading-times-index.ts';
import { HtmlIndexComponent } from './modules/html/html-index-component.ts';
import { LinkTextIndexComponent } from './modules/link-texts/link-text-index-component.ts';
import { LinkTextIndex } from './modules/link-texts/link-text-index.ts';
import { ModulesComponent } from './modules/modules-component.ts';
import { NameIndexComponent } from './modules/names/name-index-component.ts';
import { MetadataParsers } from './modules/non-markdown/metadata-parsers.ts';
import { NonMarkdownComponent } from './modules/non-markdown/non-markdown-component.ts';
import { PropertyValueIndexComponent } from './modules/properties/property-value-index-component.ts';
import { PropertyValueIndex } from './modules/properties/property-value-index.ts';
import { TagIndexComponent } from './modules/tags/tag-index-component.ts';
import { TitleIndexComponent } from './modules/titles/title-index-component.ts';
import { TitleIndex } from './modules/titles/title-index.ts';
import { TitleSettingsWatcherComponent } from './modules/titles/title-settings-watcher-component.ts';
import { UnlinkedMentionsComponent } from './modules/unlinked-mentions/unlinked-mentions-component.ts';
import { PluginDataFolderExclusionComponent } from './persistence/plugin-data-folder-exclusion-component.ts';
import { PluginDataSync } from './persistence/plugin-data-sync.ts';
import { PluginIndexStorage } from './persistence/plugin-index-storage.ts';
import { setPluginDataPathMatcher } from './persistence/storage-paths.ts';
import { PluginApiImpl } from './plugin-api-impl.ts';
import { PLUGIN_API_VERSION } from './plugin-api-version.ts';
import { PLUGIN_API_CONTRACT } from './plugin-api.ts';
import { PluginSettingsComponent } from './plugin-settings-component.ts';
import { PluginSettingsTab } from './plugin-settings-tab.ts';

const GITHUB_REPO = 'mnaoumov/obsidian-advanced-metadata-cache';

export class Plugin extends PluginBase {
  private pluginApi: null | PluginApiImpl = null;
  private pluginDataSync: null | PluginDataSync = null;

  protected override getGitHubRepo(): string {
    return GITHUB_REPO;
  }

  /**
   * Declares the API for the base to publish, once `onloadImpl` has built it.
   *
   * Published by the base rather than by hand: the `plugin-loaded` broadcast's `apiVersions` is derived
   * from this method alone, so a hand `publishPluginApi` call would announce this plugin as publishing
   * no API at all — while the registry still worked, which is what makes that mistake invisible.
   *
   * @returns The declaration, or none before the plugin has loaded.
   */
  protected override getPluginApis(): PluginApiDeclaration[] {
    if (!this.pluginApi) {
      return [];
    }

    return [
      {
        api: this.pluginApi,
        apiVersion: PLUGIN_API_VERSION,
        contract: PLUGIN_API_CONTRACT
      }
    ];
  }

  protected override async onloadImpl(): Promise<void> {
    const pluginSettingsComponent = this.addChild(
      new PluginSettingsComponent({
        dataHandler: new PluginDataHandler(this),
        pluginEventSource: new PluginEventSourceImpl(this)
      })
    );
    this.pluginSettingsComponent = pluginSettingsComponent;

    // Owned here: both shared stores open through it, and every index asks it which notes are the plugin's own.
    const pluginDataSync = new PluginDataSync({ app: this.app, pluginSettingsComponent });
    this.pluginDataSync = pluginDataSync;
    setPluginDataPathMatcher((path) => pluginDataSync.isPluginDataPath(path));
    this.registerAsyncCleanup(async () => {
      setPluginDataPathMatcher(null);
      const closing = this.pluginDataSync?.close();
      this.pluginDataSync = null;
      await closing;
    });
    // Read once the settings are, so the settings tab shows this device's choice even before any store opens.
    this.app.workspace.onLayoutReady(() => {
      invokeAsyncSafely(() =>
        retryOnFileSystemTimeout({
          operationFunction: () => pluginDataSync.ensureLoaded(),
          operationName: 'Read whether this device syncs'
        })
      );
    });
    this.addChild(new PluginDataFolderExclusionComponent({ app: this.app, pluginDataSync, pluginSettingsComponent }));

    const pluginSettingsTab = new PluginSettingsTab({
      plugin: this,
      pluginDataSync,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent
    });
    this.addChild(
      new PluginSettingsTabComponent({
        commandHandlerComponent: this.commandHandlerComponent,
        gitHubRepo: GITHUB_REPO,
        plugin: this,
        pluginSettingsTab
      })
    );

    /*
     * The one object two modules share, and the reason it is built here rather than inside either of
     * them: `names` reads titles while indexing, and `titles` keeps them current, but each is switched
     * on independently of the other. Owned by the plugin, gated on its own module's toggle, so either
     * module finds the same answer whatever the other is doing.
     */
    const titleIndex = new TitleIndex({ app: this.app, pluginSettingsComponent });
    // Owned here for the same reason: the published API reads it for the plugin's whole life.
    const headingTimesIndex = new HeadingTimesIndex({
      app: this.app,
      getDataFilePath: (): string => this.getDataFilePath('heading-times.json'),
      pluginSettingsComponent,
      storage: new PluginIndexStorage({ app: this.app, getLegacyPath: (): string => this.getDataFilePath('heading-times.json'), kind: 'headings', pluginDataSync, pluginId: this.manifest.id })
    });
    // Owned here too: a registration must outlive the module being switched off and on again.
    const propertyValueIndex = new PropertyValueIndex({
      app: this.app,
      getDataFilePath: (): string => this.getDataFilePath('property-values.json'),
      pluginSettingsComponent,
      storage: new PluginIndexStorage({ app: this.app, getLegacyPath: (): string => this.getDataFilePath('property-values.json'), kind: 'properties', pluginDataSync, pluginId: this.manifest.id })
    });
    // Owned here too: a consumer subscribes to its changes once, for the plugin's whole life.
    const linkTextIndex = new LinkTextIndex();
    // Owned here too, for the same reason.
    const blockMetadataIndex = new BlockMetadataIndex();
    // Owned here too: a plugin registers its languages once, for its whole life.
    const codeBlockLanguages = new CodeBlockLanguages();
    const metadataParsers = new MetadataParsers();
    // Each module that renders a language names itself as the lifetime owner, so its processor goes with it.
    const markdownCodeBlockProcessorRegistrar = new PluginMarkdownCodeBlockProcessorRegistrar(this);
    /*
     * Owned here, not by the `block-metadata` module: an editor suggest is registered for the plugin's whole life and
     * cannot be taken back. Only the module's `Add heading property` command opens it.
     */
    const headingPropertySuggest = new HeadingPropertySuggest(this.app);
    new PluginEditorSuggestRegistrar(this).registerEditorSuggest(headingPropertySuggest);
    /*
     * Owned here, not by the `heading-times-display` module: an editor extension and a post processor are registered for
     * the plugin's whole life and cannot be taken back. The module fills the extension on load and empties it on unload,
     * and the post processor asks for the loaded module on each call.
     */
    const headingTimesEditorExtensionComponent = this.addChild(
      new ReconfigurableEditorExtensionComponent({ app: this.app, editorExtensionRegistrar: new PluginEditorExtensionRegistrar(this) })
    );
    const modulesComponent = new ModulesComponent({
      moduleDefinitions: [
        {
          createComponent: (): BacklinksModuleComponent =>
            new BacklinksModuleComponent({
              abortSignalComponent: this.abortSignalComponent,
              app: this.app,
              commandHandlerComponent: this.commandHandlerComponent,
              consoleDebugComponent: this.consoleDebugComponent,
              pluginNoticeComponent: this.pluginNoticeComponent,
              pluginSettingsComponent
            }),
          getIsEnabled: (settings): boolean => settings.isBacklinksModuleEnabled,
          moduleId: 'backlinks'
        },
        {
          // The index component IS the module: unlike `backlinks` it registers no command, so a
          // wrapper component would own nothing but the child below.
          createComponent: (): NameIndexComponent =>
            new NameIndexComponent({
              app: this.app,
              pluginSettingsComponent,
              titleIndex
            }),
          getIsEnabled: (settings): boolean => settings.isNamesModuleEnabled,
          moduleId: 'names'
        },
        {
          createComponent: (): TitleIndexComponent => new TitleIndexComponent({ app: this.app, pluginSettingsComponent, titleIndex }),
          getIsEnabled: (settings): boolean => settings.isTitlesModuleEnabled,
          moduleId: 'titles'
        },
        {
          createComponent: (): HeadingTimesComponent => new HeadingTimesComponent({ app: this.app, commandHandlerComponent: this.commandHandlerComponent, headingTimesIndex, pluginSettingsComponent }),
          getIsEnabled: (settings): boolean => settings.isHeadingsModuleEnabled,
          moduleId: 'headings'
        },
        {
          createComponent: (): PropertyValueIndexComponent => new PropertyValueIndexComponent({ app: this.app, pluginSettingsComponent, propertyValueIndex }),
          getIsEnabled: (settings): boolean => settings.isPropertiesModuleEnabled,
          moduleId: 'properties'
        },
        {
          createComponent: (): UnlinkedMentionsComponent =>
            new UnlinkedMentionsComponent({
              app: this.app,
              getDataFilePath: (): string => this.getDataFilePath('unlinked-mentions.json'),
              storage: new PluginIndexStorage({ app: this.app, getLegacyPath: (): string => this.getDataFilePath('unlinked-mentions.json'), kind: 'mentions', pluginId: this.manifest.id })
            }),
          getIsEnabled: (settings): boolean => settings.isUnlinkedMentionsModuleEnabled,
          moduleId: 'unlinked-mentions'
        },
        {
          createComponent: (): LinkTextIndexComponent => new LinkTextIndexComponent({ app: this.app, linkTextIndex }),
          getIsEnabled: (settings): boolean => settings.isLinkTextsModuleEnabled,
          moduleId: 'link-texts'
        },
        {
          createComponent: (): CodeBlockLinksComponent => new CodeBlockLinksComponent({ app: this.app, codeBlockLanguages, pluginSettingsComponent }),
          getIsEnabled: (settings): boolean => settings.isCodeBlockLinksModuleEnabled,
          moduleId: 'code-block-links'
        },
        {
          createComponent: (): TagIndexComponent => new TagIndexComponent({ app: this.app }),
          getIsEnabled: (settings): boolean => settings.isTagsModuleEnabled,
          moduleId: 'tags'
        },
        {
          createComponent: (): ExternalLinkIndexComponent =>
            new ExternalLinkIndexComponent({
              app: this.app,
              storage: new PluginIndexStorage({ app: this.app, kind: 'external-links', pluginId: this.manifest.id })
            }),
          getIsEnabled: (settings): boolean => settings.isExternalLinksModuleEnabled,
          moduleId: 'external-links'
        },
        {
          createComponent: (): HtmlIndexComponent =>
            new HtmlIndexComponent({
              app: this.app,
              storage: new PluginIndexStorage({ app: this.app, kind: 'html', pluginId: this.manifest.id })
            }),
          getIsEnabled: (settings): boolean => settings.isHtmlModuleEnabled,
          moduleId: 'html'
        },
        {
          createComponent: (): NonMarkdownComponent => new NonMarkdownComponent({ app: this.app, metadataParsers, pluginSettingsComponent }),
          getIsEnabled: (settings): boolean => settings.isNonMarkdownModuleEnabled,
          moduleId: 'non-markdown'
        },
        {
          createComponent: (): BlockMetadataComponent =>
            new BlockMetadataComponent({
              app: this.app,
              blockMetadataIndex,
              codeBlockLanguages,
              commandHandlerComponent: this.commandHandlerComponent,
              headingPropertySuggest,
              markdownCodeBlockProcessorRegistrar,
              pluginSettingsComponent
            }),
          getIsEnabled: (settings): boolean => settings.isBlockMetadataModuleEnabled,
          moduleId: 'block-metadata'
        },
        {
          createComponent: (): HeadingTimesDisplayComponent =>
            new HeadingTimesDisplayComponent({
              app: this.app,
              headingTimesIndex,
              reconfigurableEditorExtensionComponent: headingTimesEditorExtensionComponent
            }),
          getIsEnabled: (settings): boolean => settings.isHeadingsModuleEnabled && settings.shouldShowHeadingTimes,
          moduleId: 'heading-times-display'
        }
      ],
      pluginSettingsComponent
    });

    this.pluginApi = new PluginApiImpl({
      app: this.app,
      blockMetadataIndex,
      codeBlockLanguages,
      getBacklinkCacheComponent: (): BacklinkCacheComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('backlinks');
        return moduleComponent instanceof BacklinksModuleComponent ? moduleComponent.backlinkCacheComponent : null;
      },
      getBlockMetadataComponent: (): BlockMetadataComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('block-metadata');
        return moduleComponent instanceof BlockMetadataComponent ? moduleComponent : null;
      },
      getCodeBlockLinksComponent: (): CodeBlockLinksComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('code-block-links');
        return moduleComponent instanceof CodeBlockLinksComponent ? moduleComponent : null;
      },
      getExternalLinkIndexComponent: (): ExternalLinkIndexComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('external-links');
        return moduleComponent instanceof ExternalLinkIndexComponent ? moduleComponent : null;
      },
      getHtmlIndexComponent: (): HtmlIndexComponent | null => {
        const component = modulesComponent.getModuleComponent('html');
        return component instanceof HtmlIndexComponent ? component : null;
      },
      getLinkTextIndexComponent: (): LinkTextIndexComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('link-texts');
        return moduleComponent instanceof LinkTextIndexComponent ? moduleComponent : null;
      },
      getNameIndexComponent: (): NameIndexComponent | null => {
        const moduleComponent = modulesComponent.getModuleComponent('names');
        return moduleComponent instanceof NameIndexComponent ? moduleComponent : null;
      },
      getPropertyValueIndexComponent: (): null | PropertyValueIndexComponent => {
        const moduleComponent = modulesComponent.getModuleComponent('properties');
        return moduleComponent instanceof PropertyValueIndexComponent ? moduleComponent : null;
      },
      getTagIndexComponent: (): null | TagIndexComponent => {
        const moduleComponent = modulesComponent.getModuleComponent('tags');
        return moduleComponent instanceof TagIndexComponent ? moduleComponent : null;
      },
      getUnlinkedMentionsComponent: (): null | UnlinkedMentionsComponent => {
        const moduleComponent = modulesComponent.getModuleComponent('unlinked-mentions');
        return moduleComponent instanceof UnlinkedMentionsComponent ? moduleComponent : null;
      },
      headingTimesIndex,
      linkTextIndex,
      metadataParsers,
      pluginSettingsComponent,
      propertyValueIndex,
      titleIndex
    });

    const pluginApi = this.pluginApi;
    /*
     * Owned here, not by the `block-metadata` module: Obsidian's formula registry is emptied only by the plugin's
     * unload. The functions answer `null` while the module is off, and open bases run their queries again whenever
     * the whole index changes: at the end of the build and when the module goes off.
     */
    registerBlockMetadataFormulaFunctions(this, (path) => pluginApi.getBlockMetadata(path));
    this.register(blockMetadataIndex.onChange((paths) => {
      if (paths === null) {
        refreshOpenBases(this.app);
      }
    }));

    this.addChild(modulesComponent);
    // After the modules, so a listener called for a saved setting finds the `Titles` module already switched.
    this.addChild(new TitleSettingsWatcherComponent({ pluginSettingsComponent, titleIndex }));
    // Every module waits for Obsidian's indexing on its own, so one component shows the indexing notice for all of them.
    this.addChild(
      new CallbackMetadataCacheReadyComponent(this.app, noop, {
        pluginNoticeComponent: this.pluginNoticeComponent,
        shouldShowIndexingNotice: (): boolean => modulesComponent.hasEnabledModule()
      })
    );
    new PluginMarkdownPostProcessorRegistrar(this).registerMarkdownPostProcessor({
      postProcessor: (el, context): void => {
        const moduleComponent = modulesComponent.getModuleComponent('heading-times-display');
        if (moduleComponent instanceof HeadingTimesDisplayComponent) {
          moduleComponent.processReadingView(el, context);
        }
      }
    });

    await this.commandHandlerComponent.registerCommandHandlers(() => [
      new OpenDemoVaultCommandHandler({
        app: this.app,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginVersion: this.manifest.version
      })
    ]);
  }

  /**
   * Where a module reads its legacy migration source: a file in this plugin's folder, so it never mixes into
   * `data.json`, which holds settings and is rewritten whenever one changes.
   *
   * @param fileName - The index file's name.
   * @returns The vault-relative path.
   */
  private getDataFilePath(fileName: string): string {
    return normalizePath(`${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/${fileName}`);
  }
}
