import type { CommandHandlerComponent } from '@mnaoumov/obsidian-lib/command-handlers/command-handler-component';
import type { MarkdownCodeBlockProcessorRegistrar } from '@mnaoumov/obsidian-lib/markdown-code-block-processor-registrar';
import type { DisposableEx } from '@mnaoumov/typescript-lib/disposable';
import type {
  Cm5EditorConfiguration,
  Cm5Mode,
  Cm5ModeFactory,
  CodeMirrorModule
} from '@obsidian-typings/obsidian-public-latest';
import type {
  App as AppOriginal,
  MarkdownPostProcessorContext
} from 'obsidian';
import type { TFile } from 'obsidian-test-mocks/obsidian';

import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';
import { noop } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import dedent from 'dedent';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';

import { skipNextRead } from '../../../scripts/helpers/skipped-note.ts';
import { PluginSettings } from '../../plugin-settings.ts';
import { CodeBlockLanguages } from '../code-block-links/code-block-languages.ts';
import { BlockMetadataIndex } from './block-metadata-index.ts';
import { HeadingPropertySuggest } from './heading-property-suggest.ts';

const hoisted = vi.hoisted(() => ({
  ensureMetadataCacheReady: vi.fn<() => Promise<void>>(async () => {
    // Ready at once unless a test says otherwise.
  })
}));

vi.mock('@mnaoumov/obsidian-lib/metadata-cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mnaoumov/obsidian-lib/metadata-cache')>()),
  ensureMetadataCacheReady: hoisted.ensureMetadataCacheReady
}));

/* eslint-disable import-x/first -- vi.mock must precede imports. */
import { BlockMetadataComponent } from './block-metadata-component.ts';
/* eslint-enable import-x/first -- End of the mocked imports. */

const NOTE = '# Tasks\n\n```advanced-metadata-cache\nstatus: done\n```\n\nBody\n';
const OTHER_NOTE = '# Tasks\n\n```advanced-metadata-cache\nstatus: open\n```\n';

describe('BlockMetadataComponent', () => {
  let app: App;
  let blockMetadataIndex: BlockMetadataIndex;
  let codeBlockLanguages: CodeBlockLanguages;
  let component: BlockMetadataComponent;
  let markdownCodeBlockProcessorRegistrar: MarkdownCodeBlockProcessorRegistrar;
  let registerCommandHandlers: ReturnType<typeof vi.fn<CommandHandlerComponent['registerCommandHandlers']>>;
  let settings: PluginSettings;

  let codeMirrorModes: CodeMirrorModule['modes'];
  let getMode: ReturnType<typeof vi.fn<(config: Cm5EditorConfiguration, modeSpec: string) => Cm5Mode<unknown>>>;

  beforeEach(() => {
    vi.clearAllMocks();
    // `obsidian-test-mocks` has no `window.CodeMirror`, so the mode registry the highlighting child writes is supplied
    // here. `strictProxy` is not used: reading an unregistered mode as `undefined` is what the base component does.
    codeMirrorModes = {};
    getMode = vi.fn<(config: Cm5EditorConfiguration, modeSpec: string) => Cm5Mode<unknown>>(() => castTo<Cm5Mode<unknown>>({}));

    window.CodeMirror = castTo<CodeMirrorModule>({
      defineMode: (name: string, modeFactory: Cm5ModeFactory<unknown>): void => {
        codeMirrorModes[name] = modeFactory;
      },
      getMode,
      modes: codeMirrorModes
    });
    app = App.createConfigured__();
    blockMetadataIndex = new BlockMetadataIndex();
    codeBlockLanguages = new CodeBlockLanguages();
    markdownCodeBlockProcessorRegistrar = {
      registerMarkdownCodeBlockProcessor: vi.fn<MarkdownCodeBlockProcessorRegistrar['registerMarkdownCodeBlockProcessor']>(() => noop)
    };
    settings = new PluginSettings();
    registerCommandHandlers = vi.fn<CommandHandlerComponent['registerCommandHandlers']>().mockResolvedValue(strictProxy<DisposableEx>({}));
    component = createComponent();
  });

  it('should register Add heading property owned by itself', async () => {
    await load();

    expect(registerCommandHandlers).toHaveBeenCalledOnce();
    const [createHandlers, options] = ensureNonNullable(registerCommandHandlers.mock.calls[0]);
    expect(options).toEqual({ lifetimeOwner: component });
    const handlers = createHandlers();
    expect(handlers.map((handler) => handler.buildCommand().id)).toEqual(['add-heading-property']);
  });

  it('should register a code block processor owned by itself that renders the panel', async () => {
    await load();

    const registerMock = vi.mocked(markdownCodeBlockProcessorRegistrar.registerMarkdownCodeBlockProcessor);
    expect(registerMock).toHaveBeenCalledOnce();
    const params = ensureNonNullable(registerMock.mock.calls[0])[0];
    expect(params.language).toBe('advanced-metadata-cache');
    expect(params.lifetimeOwner).toBe(component);

    const el = createDiv();
    await params.handler('status: done\n', el, castTo<MarkdownPostProcessorContext>({ getSectionInfo: () => null, sourcePath: 'Alpha.md' }));
    expect(el.querySelector('.advanced-metadata-cache-block-metadata-summary')?.textContent).toBe('Metadata: status');

    // The setting is read at each render, so a change applies to the next one.
    settings.blockMetadataSummaryPropertyNames = ['status'];
    await params.handler('status: done\npriority: 2\n', el, castTo<MarkdownPostProcessorContext>({ getSectionInfo: () => null, sourcePath: 'Alpha.md' }));
    expect(el.querySelector('.advanced-metadata-cache-block-metadata-summary')?.textContent).toBe('status done · +1 more');
  });

  it('should restore a panel the user unfolded, by note and fence ordinal, after a re-render and a restart', async () => {
    createFile('Alpha.md', 'text');
    await load();
    const registerMock = vi.mocked(markdownCodeBlockProcessorRegistrar.registerMarkdownCodeBlockProcessor);
    const text = dedent`
      \`\`\`advanced-metadata-cache
      a: 1
      \`\`\`
      \`\`\`advanced-metadata-cache
      b: 2
      \`\`\`
    `;

    async function render(lineStart: number, source: string): Promise<HTMLDetailsElement> {
      const handler = ensureNonNullable(registerMock.mock.lastCall)[0].handler;
      const el = createDiv();
      await handler(
        source,
        el,
        castTo<MarkdownPostProcessorContext>({
          getSectionInfo: () => ({ lineEnd: lineStart + 2, lineStart, text }),
          sourcePath: 'Alpha.md'
        })
      );
      return ensureNonNullable(el.querySelector('details'));
    }

    const second = await render(3, 'b: 2\n');
    expect(second.open).toBe(false);
    second.open = true;
    second.dispatchEvent(new Event('toggle'));

    // The YAML changed; the ordinal did not.
    const editedPanel = await render(3, 'b: 2\nc: 3\n');
    expect(editedPanel.open).toBe(true);
    const firstPanel = await render(0, 'a: 1\n');
    expect(firstPanel.open).toBe(false);

    component.unload();
    component = createComponent();
    await load();
    const restartedPanel = await render(3, 'b: 2\n');
    expect(restartedPanel.open).toBe(true);

    // A note deleted while the module was off (the new component is not loaded yet) is forgotten at the next start.
    component.unload();
    component = createComponent();
    await app.vault.delete(ensureNonNullable(app.vault.getFileByPath('Alpha.md')));
    await load();
    createFile('Alpha.md', 'text');
    const recreatedPanel = await render(3, 'b: 2\n');
    expect(recreatedPanel.open).toBe(false);
  });

  it('should leave a panel folded and record nothing when the fence has no section info', async () => {
    await load();
    const handler = ensureNonNullable(vi.mocked(markdownCodeBlockProcessorRegistrar.registerMarkdownCodeBlockProcessor).mock.lastCall)[0].handler;
    const context = castTo<MarkdownPostProcessorContext>({ getSectionInfo: () => null, sourcePath: 'Alpha.md' });
    const el = createDiv();
    await handler('a: 1\n', el, context);
    const detailsEl = ensureNonNullable(el.querySelector('details'));
    detailsEl.open = true;
    detailsEl.dispatchEvent(new Event('toggle'));

    const el2 = createDiv();
    await handler('a: 1\n', el2, context);
    expect(el2.querySelector('details')?.open).toBe(false);
  });

  it('should build from the notes holding code sections, and tell listeners once it is built', async () => {
    createFile('Alpha.md', NOTE);
    createFile('Bravo.md', 'No code here');
    const listener = vi.fn();
    blockMetadataIndex.onChange(listener);

    await load();

    expect(component.isBuilt).toBe(true);
    expect(getStatusPaths()).toEqual(['Alpha.md']);
    expect(blockMetadataIndex.getBlockMetadata('Alpha.md')[0]?.target).toMatchObject({ heading: 'Tasks', level: 1, type: 'heading' });
    expect(listener).toHaveBeenLastCalledWith(null);
  });

  it('should wait for the metadata cache before building, and let a caller wait for the build', async () => {
    createFile('Alpha.md', NOTE);
    let resolveReady: () => void = noop;
    hoisted.ensureMetadataCacheReady.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        resolveReady = resolve;
      });
    });

    await component.loadWithPromises();
    app.workspace.setLayoutReady__();
    await setTimeoutAsync(0);

    expect(component.isBuilt).toBe(false);

    const waitPromise = component.waitForBuild();
    resolveReady();
    await waitPromise;

    expect(getStatusPaths()).toEqual(['Alpha.md']);
  });

  it('should build without a note the busy vault did not let it read, and add it later', async () => {
    createFile('Alpha.md', NOTE);
    const skippedNote = skipNextRead();

    await load();
    expect(component.isBuilt).toBe(true);
    expect(getStatusPaths()).toEqual([]);

    await skippedNote.handBack();
    expect(getStatusPaths()).toEqual(['Alpha.md']);
  });

  it('should re-read a note Obsidian parsed again', async () => {
    const alpha = createFile('Alpha.md', NOTE);
    await load();

    await app.vault.modify(alpha, OTHER_NOTE);

    expect(blockMetadataIndex.getBlockMetadataWithProperty('status', 'open').map((match) => match.path)).toEqual(['Alpha.md']);
    expect(blockMetadataIndex.getBlockMetadataWithProperty('status', 'done')).toEqual([]);
  });

  it('should drop a deleted note, and move a renamed one', async () => {
    const alpha = createFile('Alpha.md', NOTE);
    const bravo = createFile('Bravo.md', NOTE);
    await load();

    await app.fileManager.trashFile(alpha);
    await app.vault.rename(bravo, 'Renamed.md');

    expect(getStatusPaths()).toEqual(['Renamed.md']);
  });

  it('should move the notes of a renamed folder', async () => {
    await app.vault.createFolder('Folder');
    createFile('Folder/Alpha.md', NOTE);
    await load();

    const folder = app.vault.getFolderByPath('Folder');
    if (folder) {
      await app.vault.rename(folder, 'Moved');
    }

    expect(getStatusPaths()).toEqual(['Moved/Alpha.md']);
  });

  it('should drop a note renamed away from a note or into the plugin\'s own data folder', async () => {
    const alpha = createFile('Alpha.md', NOTE);
    const bravo = createFile('Bravo.md', NOTE);
    await app.vault.createFolder('Plugin data/advanced-metadata-cache');
    await load();

    await app.vault.rename(alpha, 'Alpha.txt');
    await app.vault.rename(bravo, 'Plugin data/advanced-metadata-cache/Bravo.md');

    expect(getStatusPaths()).toEqual([]);
  });

  it('should ignore the plugin\'s own data notes and a changed file that is no note', async () => {
    createFile('Plugin data/advanced-metadata-cache/journal.md', NOTE);
    const text = createFile('Alpha.txt', NOTE);
    await load();

    app.metadataCache.trigger('changed', text, NOTE, {});

    expect(getStatusPaths()).toEqual([]);
  });

  it('should skip a note whose cache changed while it was being read', async () => {
    const alpha = createFile('Alpha.md', NOTE);
    const cachedRead = app.vault.cachedRead.bind(app.vault);
    vi.spyOn(app.vault, 'cachedRead').mockImplementationOnce(async (file) => {
      const data = await cachedRead(file);
      app.metadataCache.cache__.set(alpha.path, {});
      return data;
    });

    await load();

    expect(getStatusPaths()).toEqual([]);
    expect(component.isBuilt).toBe(true);
  });

  it('should stop building when switched off during a read', async () => {
    createFile('Alpha.md', NOTE);
    const cachedRead = app.vault.cachedRead.bind(app.vault);
    vi.spyOn(app.vault, 'cachedRead').mockImplementationOnce(async (file) => {
      component.unload();
      return await cachedRead(file);
    });

    await load();

    expect(component.isBuilt).toBe(false);
    expect(getStatusPaths()).toEqual([]);
  });

  it('should register its language for code block links while it is on', async () => {
    await load();
    expect(codeBlockLanguages.getRegisteredLanguages()).toEqual(['advanced-metadata-cache']);

    component.unload();
    expect(codeBlockLanguages.getRegisteredLanguages()).toEqual([]);
  });

  it('should highlight the fence as YAML in the editor while it is on', async () => {
    await load();
    const config = castTo<Cm5EditorConfiguration>({ indentUnit: 2 });
    codeMirrorModes['advanced-metadata-cache']?.(config);
    expect(getMode).toHaveBeenCalledWith(config, 'yaml');

    component.unload();
    expect(Object.hasOwn(codeMirrorModes, 'advanced-metadata-cache')).toBe(false);
  });

  it('should clear the index and release waiters when switched off', async () => {
    createFile('Alpha.md', NOTE);
    await load();

    component.unload();
    await component.waitForBuild();

    expect(getStatusPaths()).toEqual([]);
  });

  it('should not build when switched off while waiting for the metadata cache', async () => {
    createFile('Alpha.md', NOTE);
    let resolveReady: () => void = noop;
    hoisted.ensureMetadataCacheReady.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        resolveReady = resolve;
      });
    });

    await component.loadWithPromises();
    app.workspace.setLayoutReady__();
    await setTimeoutAsync(0);
    component.unload();
    resolveReady();
    await waitForAllAsyncOperations();

    expect(component.isBuilt).toBe(false);
    expect(getStatusPaths()).toEqual([]);
  });

  function createFile(path: string, content: string): TFile {
    return app.vault.createSync__(path, content);
  }

  function getStatusPaths(): string[] {
    return blockMetadataIndex.getBlockMetadataWithProperty('status').map((match) => match.path);
  }

  function createComponent(): BlockMetadataComponent {
    return new BlockMetadataComponent({
      app: castTo<AppOriginal>(app),
      blockMetadataIndex,
      codeBlockLanguages,
      commandHandlerComponent: strictProxy<CommandHandlerComponent>({ registerCommandHandlers }),
      headingPropertySuggest: new HeadingPropertySuggest(castTo<AppOriginal>(app)),
      markdownCodeBlockProcessorRegistrar,
      pluginSettingsComponent: castTo<PluginSettingsComponent>({ settings })
    });
  }

  async function load(): Promise<void> {
    await component.loadWithPromises();
    app.workspace.setLayoutReady__();
    await setTimeoutAsync(0);
    await waitForAllAsyncOperations();
  }
});
