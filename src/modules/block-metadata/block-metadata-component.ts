import type { CommandHandlerComponent } from '@mnaoumov/obsidian-lib/command-handlers/command-handler-component';
import type { MarkdownCodeBlockProcessorRegistrar } from '@mnaoumov/obsidian-lib/markdown-code-block-processor-registrar';
import type {
  App,
  CachedMetadata,
  TAbstractFile,
  TFile
} from 'obsidian';

import { LayoutReadyComponent } from '@mnaoumov/obsidian-lib/components/layout-ready-component';
import {
  isFolder,
  isMarkdownFile
} from '@mnaoumov/obsidian-lib/file-system';
import { ensureMetadataCacheReady } from '@mnaoumov/obsidian-lib/metadata-cache';
import { noop } from '@mnaoumov/typescript-lib/function';

import type { NoteFoldState } from '../../note-fold-state.ts';
import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { CodeBlockLanguages } from '../code-block-links/code-block-languages.ts';
import type { BlockMetadataIndex } from './block-metadata-index.ts';
import type { HeadingPropertySuggest } from './heading-property-suggest.ts';

import { createOrdinalNoteFoldState } from '../../note-fold-state.ts';
import { NoteReaderComponent } from '../../note-reader-component.ts';
import {
  isPluginDataPath,
  PLUGIN_ID
} from '../../persistence/storage-paths.ts';
import { renderBlockMetadataPanel } from './block-metadata-panel.ts';
import {
  BLOCK_METADATA_LANGUAGE,
  findBlockMetadata,
  hasCodeSection
} from './block-metadata-parser.ts';
import { BlockMetadataSyntaxHighlightingComponent } from './block-metadata-syntax-highlighting-component.ts';
import { AddHeadingPropertyCommandHandler } from './command-handlers/add-heading-property-command-handler.ts';
import { getFenceOrdinal } from './fence-ordinal.ts';

/**
 * Where the panels' fold state is kept, in the vault's local storage.
 */
const BLOCK_METADATA_FOLD_STATE_LOCAL_STORAGE_KEY = `${PLUGIN_ID}:block-metadata-unfolded-v1`;

interface BlockMetadataComponentConstructorParams {
  readonly app: App;
  readonly blockMetadataIndex: BlockMetadataIndex;
  readonly codeBlockLanguages: CodeBlockLanguages;
  readonly commandHandlerComponent: CommandHandlerComponent;
  readonly headingPropertySuggest: HeadingPropertySuggest;
  readonly markdownCodeBlockProcessorRegistrar: MarkdownCodeBlockProcessorRegistrar;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

/**
 * The `Block metadata` module: keeps the plugin's {@link BlockMetadataIndex} current for as long as it is on.
 *
 * Built once the metadata cache is ready, reading only the notes whose cache lists a `code` section, since a metadata
 * fence is one; then kept current by `changed`, which hands over the note's text, so an edit reads nothing. A `delete`
 * or `rename` is handled at once, since Obsidian fires no `changed` for a note that only moved. Nothing is persisted:
 * the build reads the same notes `Code block links` reads.
 *
 * While it is on, it registers its language with `Code block links`, so a `[[link]]` written as a property value is a
 * link like any other: in backlinks, the graph and rename updates, as it is in frontmatter. That module does the work,
 * and does nothing while it is switched off.
 *
 * While it is on, it also renders each fence in Reading view and Live Preview as a folded properties panel. The code
 * block processor is registered with this component as its lifetime owner, so switching the module off removes it
 * and switching it on again registers it afresh; a processor owned by the plugin would outlive the module, and the
 * next registration of the language would throw.
 *
 * Each panel comes back the way it was left, folded or not, whenever it is rendered again, also after a restart, as the
 * note's Properties panel does: the state is kept in the vault's local storage per note and fence ordinal, carried on
 * rename, dropped on delete, and kept while the module is off (see {@link NoteFoldState}). The fence ordinal
 * (`getFenceOrdinal`) survives editing a fence's YAML or the text around it; adding or removing a metadata fence above
 * it shifts the ordinals below, as an edit above a folded heading shifts Obsidian's own line-keyed folds.
 *
 * While it is on, a child highlights the fence as YAML in the editor (Source mode, and Live Preview while the cursor is
 * inside it), through the CodeMirror 5 mode registry; unloading the child removes the mode again.
 */
export class BlockMetadataComponent extends LayoutReadyComponent {
  /**
   * Whether the index has been built since the module was switched on.
   */
  public get isBuilt(): boolean {
    return this.isBuiltValue;
  }

  private readonly blockMetadataIndex: BlockMetadataIndex;
  private readonly builtPromise: Promise<void>;
  private readonly codeBlockLanguages: CodeBlockLanguages;
  private readonly commandHandlerComponent: CommandHandlerComponent;
  private readonly foldState: NoteFoldState<number>;
  private readonly headingPropertySuggest: HeadingPropertySuggest;
  private isBuiltValue = false;
  private readonly markdownCodeBlockProcessorRegistrar: MarkdownCodeBlockProcessorRegistrar;
  private readonly noteReader: NoteReaderComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private resolveBuiltPromise: () => void = noop;

  public constructor(params: BlockMetadataComponentConstructorParams) {
    super(params.app);

    this.blockMetadataIndex = params.blockMetadataIndex;
    this.codeBlockLanguages = params.codeBlockLanguages;
    this.commandHandlerComponent = params.commandHandlerComponent;
    this.headingPropertySuggest = params.headingPropertySuggest;
    this.markdownCodeBlockProcessorRegistrar = params.markdownCodeBlockProcessorRegistrar;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.noteReader = new NoteReaderComponent({ app: params.app, handleSkippedNote: this.processFromDisk.bind(this) });
    this.foldState = createOrdinalNoteFoldState({
      load: (): unknown => this.app.loadLocalStorage(BLOCK_METADATA_FOLD_STATE_LOCAL_STORAGE_KEY),
      save: (value): void => {
        this.app.saveLocalStorage(BLOCK_METADATA_FOLD_STATE_LOCAL_STORAGE_KEY, value);
      }
    });
    this.builtPromise = new Promise<void>((resolve) => {
      this.resolveBuiltPromise = resolve;
    });
  }

  public override onload(): void {
    super.onload();
    // Registered at once rather than on layout ready: a panel can be unfolded before the build starts.
    this.registerEvent(this.app.vault.on('delete', (abstractFile) => {
      this.foldState.deletePath(abstractFile.path, isFolder(abstractFile));
    }));
    this.registerEvent(this.app.vault.on('rename', (abstractFile, oldPath) => {
      this.foldState.renamePath(oldPath, abstractFile.path, isFolder(abstractFile));
    }));
    this.register(this.codeBlockLanguages.register(BLOCK_METADATA_LANGUAGE));
    this.markdownCodeBlockProcessorRegistrar.registerMarkdownCodeBlockProcessor({
      handler: (source, el, context): void => {
        // With no section info, as in some embeds, the fence's ordinal is unknown, so its state is neither read nor kept.
        const sectionInfo = context.getSectionInfo(el);
        const ordinal = sectionInfo ? getFenceOrdinal(sectionInfo.text, sectionInfo.lineStart, BLOCK_METADATA_LANGUAGE) : null;
        renderBlockMetadataPanel({
          app: this.app,
          el,
          isOpen: ordinal !== null && this.foldState.isOpen(context.sourcePath, ordinal),
          onOpenChange: (isOpen): void => {
            if (ordinal !== null) {
              this.foldState.setOpen(context.sourcePath, ordinal, isOpen);
            }
          },
          source,
          sourcePath: context.sourcePath,
          summaryPropertyNames: this.pluginSettingsComponent.settings.blockMetadataSummaryPropertyNames
        });
      },
      language: BLOCK_METADATA_LANGUAGE,
      lifetimeOwner: this
    });
    this.addChild(new BlockMetadataSyntaxHighlightingComponent());
  }

  /**
   * Registers `Add heading property` with this component as its lifetime owner, so switching the module off takes it
   * out of the palette. The suggest it opens is the plugin's, since an editor suggest cannot be taken back; only this
   * command opens it, so it is inert while the module is off.
   */
  public override async onloadAsync(): Promise<void> {
    await super.onloadAsync();
    await this.commandHandlerComponent.registerCommandHandlers(() => [
      new AddHeadingPropertyCommandHandler(this.headingPropertySuggest)
    ], { lifetimeOwner: this });
  }

  public override onunload(): void {
    this.blockMetadataIndex.clear();
    // A caller still waiting is answered by the API, which answers `null` while the module is off.
    this.resolveBuiltPromise();
    super.onunload();
  }

  /**
   * Waits for the build, or for the module to be switched off first.
   *
   * @returns A {@link Promise} that resolves once the index is built.
   */
  public async waitForBuild(): Promise<void> {
    await this.builtPromise;
  }

  protected override async onLayoutReady(): Promise<void> {
    this.addChild(this.noteReader);
    this.foldState.retainExistingPaths((path) => this.app.vault.getFileByPath(path) !== null);
    // Registered BEFORE the build waits for the cache: a note parsed meanwhile is read again by the build, and reading
    // it twice gives the same answer.
    this.registerEvent(this.app.metadataCache.on('changed', (file, data, cache) => {
      this.processNote(file, data, cache);
    }));

    this.registerEvent(this.app.vault.on('delete', (abstractFile) => {
      this.handlePathGone(abstractFile.path, isFolder(abstractFile), null);
    }));

    this.registerEvent(this.app.vault.on('rename', (abstractFile, oldPath) => {
      this.handlePathGone(oldPath, isFolder(abstractFile), abstractFile);
    }));

    await ensureMetadataCacheReady(this.app);

    for (const file of this.app.vault.getMarkdownFiles()) {
      if (this.isUnloaded()) {
        return;
      }

      await this.processFromDisk(file);
    }

    if (this.isUnloaded()) {
      return;
    }

    this.isBuiltValue = true;
    this.resolveBuiltPromise();
    this.blockMetadataIndex.notify(null);
  }

  /**
   * Drops what was at a path and, for a rename, carries it to the new one. A folder's files each fire an event of their
   * own too, in an order that is not a contract; every step here is a no-op for a path already handled.
   *
   * @param oldPath - The path that was deleted, or renamed away from.
   * @param isFolderPath - Whether it is a folder's.
   * @param renamedTo - The file or folder at its new path, for a rename.
   */
  private handlePathGone(oldPath: string, isFolderPath: boolean, renamedTo: null | TAbstractFile): void {
    for (const path of this.blockMetadataIndex.getPaths(oldPath, isFolderPath)) {
      const newPath = renamedTo ? renamedTo.path + path.slice(oldPath.length) : null;
      const newFile = newPath === null ? null : this.app.vault.getFileByPath(newPath);

      if (newPath !== null && newFile && isMarkdownFile(newFile) && !isPluginDataPath(newPath)) {
        this.blockMetadataIndex.movePath(path, newPath);
      } else {
        this.blockMetadataIndex.deletePath(path);
      }
    }
  }

  private async processFromDisk(file: TFile): Promise<void> {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache || !hasCodeSection(cache)) {
      return;
    }

    const data = await this.noteReader.read(file);
    // A note parsed again meanwhile was handled by its own `changed`, from text that matches its entry.
    if (data === null || this.isUnloaded() || this.app.metadataCache.getFileCache(file) !== cache) {
      return;
    }

    this.processNote(file, data, cache);
  }

  private processNote(file: TFile, data: string, cache: CachedMetadata): void {
    // The plugin's own sync transport is generated data, never a note a user wrote.
    if (!isMarkdownFile(file) || isPluginDataPath(file.path)) {
      return;
    }

    this.blockMetadataIndex.setPath(file.path, findBlockMetadata({ cache, text: data }));
  }
}
