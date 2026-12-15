/**
 * @file
 *
 * `Add heading property`, end to end in a real Obsidian, in Live Preview: the command creates the metadata fence under
 * the heading at or above the cursor, the name suggestions open there drawn from the vault's properties, a typed query
 * and Enter write the name and open that property's values, and a second Enter writes the value. A second run adds a
 * line to the same fence. The command leaves the palette with the module.
 */
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import { applyPluginSettings } from '../../../scripts/helpers/names-module.ts';

interface AddHeadingPropertyResult {
  readonly contentAfterName: string;
  readonly contentAfterSecondRun: string;
  readonly contentAfterValue: string;
  readonly error: null | string;
  readonly isCommandListedWhileOff: boolean;
  readonly isCommandListedWhileOn: boolean;
  readonly nameSuggestions: string[];
  readonly valueSuggestions: string[];
}

interface BlockMetadataModuleSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests toggle the module through the settings object.
  isBlockMetadataModuleEnabled: boolean;
}

interface BlockMetadataSettingsComponent {
  readonly editAndSave: (editor: (settings: BlockMetadataModuleSettings) => void) => Promise<void>;
}

interface SettingsPlugin {
  readonly pluginSettingsComponent: BlockMetadataSettingsComponent;
}

const COMMAND_ID = 'advanced-metadata-cache:add-heading-property';
const SOURCE_PATH = 'add-heading-property-source.md';
const SOURCE_CONTENT = '---\nworkflowStatus: waiting\n---\n';
const NOTE_PATH = 'add-heading-property.md';
const NOTE_CONTENT = 'intro\n\n# Tasks\nBody\n';
// The cursor goes on the body line, under the heading.
const CURSOR_LINE = 3;

const UI_WAIT_IN_MS = 3000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Add heading property', () => {
  beforeAll(async () => {
    const result = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(result.error).toBeNull();
  }, SCENARIO_TIMEOUT_IN_MS);

  afterAll(async () => {
    await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('creates the fence under the heading and writes a suggested name and value', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.isCommandListedWhileOn).toBe(true);
    expect(result.nameSuggestions).toContain('workflowStatus');
    expect(result.contentAfterName).toBe('intro\n\n# Tasks\n\n```advanced-metadata-cache\nworkflowStatus: \n```\n\nBody\n');
    expect(result.valueSuggestions).toContain('waiting');
    expect(result.contentAfterValue).toBe('intro\n\n# Tasks\n\n```advanced-metadata-cache\nworkflowStatus: waiting\n```\n\nBody\n');
    expect(result.contentAfterSecondRun).toBe('intro\n\n# Tasks\n\n```advanced-metadata-cache\nworkflowStatus: waiting\n\n```\n\nBody\n');
    expect(result.isCommandListedWhileOff).toBe(false);
  }, SCENARIO_TIMEOUT_IN_MS);
});

async function runScenario(): Promise<AddHeadingPropertyResult> {
  return evalInObsidian({
    async callback({
      app,
      COMMAND_ID: commandId,
      CURSOR_LINE: cursorLine,
      lib: { pressKey, waitUntil },
      NOTE_CONTENT: noteContent,
      NOTE_PATH: notePath,
      obsidianModule,
      POLL_IN_MS: pollMs,
      SOURCE_CONTENT: sourceContent,
      SOURCE_PATH: sourcePath,
      UI_WAIT_IN_MS: uiWaitMs
    }) {
      const empty: AddHeadingPropertyResult = {
        contentAfterName: '',
        contentAfterSecondRun: '',
        contentAfterValue: '',
        error: null,
        isCommandListedWhileOff: true,
        isCommandListedWhileOn: false,
        nameSuggestions: [],
        valueSuggestions: []
      };

      function readSuggestions(): string[] {
        return Array.from(activeDocument.body.querySelectorAll(':scope .suggestion-container .suggestion-item'), (el) => el.textContent);
      }

      async function waitForSuggestion(text: string, message: string): Promise<string[]> {
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message,
          predicate: () => readSuggestions().includes(text),
          timeoutInMilliseconds: uiWaitMs
        });
        return readSuggestions();
      }

      try {
        for (const path of [sourcePath, notePath]) {
          const existing = app.vault.getAbstractFileByPath(path);
          if (existing) {
            await app.fileManager.trashFile(existing);
          }
        }

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the command to be registered with the module',
          predicate: () => app.commands.findCommand(commandId) !== undefined,
          timeoutInMilliseconds: uiWaitMs
        });
        const isCommandListedWhileOn = app.commands.findCommand(commandId) !== undefined;

        await app.vault.create(sourcePath, sourceContent);
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the source note`s property to be known',
          predicate: () => app.metadataCache.getFrontmatterPropertyValuesForKey('workflowStatus').includes('waiting'),
          timeoutInMilliseconds: uiWaitMs
        });

        const file = await app.vault.create(notePath, noteContent);
        const leaf = app.workspace.getLeaf('tab');
        // `source: false` is Live Preview.
        await leaf.setViewState({ active: true, state: { file: file.path, mode: 'source', source: false }, type: 'markdown' });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        const view = leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) {
          return { ...empty, error: 'The note did not open in a Markdown view' };
        }
        const editor = view.editor;
        editor.focus();
        editor.setCursor({ ch: 0, line: cursorLine });

        if (!app.commands.executeCommandById(commandId)) {
          return { ...empty, error: 'The command was not available under the heading' };
        }
        const nameSuggestions = await waitForSuggestion('workflowStatus', 'the name suggestions to open');

        for (const key of 'workflowSt') {
          await pressKey({ key });
        }
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the typed query to put the property first',
          predicate: () => readSuggestions()[0] === 'workflowStatus',
          timeoutInMilliseconds: uiWaitMs
        });
        await pressKey({ key: 'Enter' });
        const valueSuggestions = await waitForSuggestion('waiting', 'the value suggestions to open');
        const contentAfterName = editor.getValue();

        await pressKey({ key: 'Enter' });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the value to be written',
          predicate: () => editor.getValue().includes('workflowStatus: waiting'),
          timeoutInMilliseconds: uiWaitMs
        });
        const contentAfterValue = editor.getValue();

        await pressKey({ key: 'Escape' });
        editor.setCursor({ ch: 0, line: cursorLine - 1 });
        if (!app.commands.executeCommandById(commandId)) {
          return { ...empty, error: 'The command was not available on the heading' };
        }
        const contentAfterSecondRun = editor.getValue();
        await pressKey({ key: 'Escape' });
        leaf.detach();

        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as null | SettingsPlugin;
        if (!plugin) {
          return { ...empty, error: 'Plugin not loaded' };
        }
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.isBlockMetadataModuleEnabled = false;
        });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the command to leave with the module',
          predicate: () => app.commands.findCommand(commandId) === undefined,
          timeoutInMilliseconds: uiWaitMs
        });
        const isCommandListedWhileOff = app.commands.findCommand(commandId) !== undefined;
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.isBlockMetadataModuleEnabled = true;
        });

        return {
          contentAfterName,
          contentAfterSecondRun,
          contentAfterValue,
          error: null,
          isCommandListedWhileOff,
          isCommandListedWhileOn,
          nameSuggestions,
          valueSuggestions
        };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      COMMAND_ID,
      CURSOR_LINE,
      NOTE_CONTENT,
      NOTE_PATH,
      POLL_IN_MS,
      SOURCE_CONTENT,
      SOURCE_PATH,
      UI_WAIT_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}
