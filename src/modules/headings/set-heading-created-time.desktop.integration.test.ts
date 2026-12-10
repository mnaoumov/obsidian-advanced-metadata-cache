import { evalInObsidian } from 'obsidian-integration-testing';
/**
 * @file
 *
 * `Set created time of the heading at the cursor`, end to end in a real Obsidian: the command is in the palette only
 * while the `Headings` module is on, it opens the prompt for the heading whose section holds the cursor, a time typed
 * there with trusted key presses reaches the published `getHeadingTimes` at once, and the note itself is untouched.
 */
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import { applyPluginSettings } from '../../../scripts/helpers/names-module.ts';

interface AdvancedMetadataCacheApi {
  readonly getHeadingTimes: (pathOrFile: string) => HeadingTimes[];
}

interface HeadingsModuleSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests toggle the module through the settings object.
  isHeadingsModuleEnabled: boolean;
}

interface HeadingsSettingsComponent {
  readonly editAndSave: (editor: (settings: HeadingsModuleSettings) => void) => Promise<void>;
}

interface HeadingTimes {
  readonly created: null | number;
  readonly heading: string;
}

interface ObsidianLibStateBag {
  readonly pluginApiRegistry?: PluginApiRegistryWrapper;
}

interface PluginApiRecord {
  readonly api: AdvancedMetadataCacheApi;
  readonly isRevoked: boolean;
}

interface PluginApiRegistry {
  readonly records?: Record<string, PluginApiRecord[] | undefined>;
}

interface PluginApiRegistryHolder {
  readonly __obsidianLib?: ObsidianLibStateBag;
}

interface PluginApiRegistryWrapper {
  readonly value?: PluginApiRegistry;
}

interface SetCreatedTimeResult {
  readonly contentAfter: string;
  readonly createdAfter: (null | number)[];
  readonly createdBefore: (null | number)[];
  readonly error: null | string;
  readonly expectedTime: number;
  readonly isCommandListedWhileOff: boolean;
  readonly isCommandListedWhileOn: boolean;
  readonly promptTitle: string;
}

interface SettingsPlugin {
  readonly pluginSettingsComponent: HeadingsSettingsComponent;
}

const COMMAND_ID = 'advanced-metadata-cache:set-heading-created-time';
const NOTE_PATH = 'set-heading-created-time.md';
const NOTE_CONTENT = '# Alpha\nalpha body\n\n# Beta\nbeta body\n';
// The cursor goes on Beta's body line, so the command works on Beta.
const CURSOR_LINE = 4;
// No space: a trusted key press types the literal key name, and the form accepts a `T` in its place.
const TYPED_TIME = '2020-05-01T08:15';

const API_WAIT_IN_MS = 2000;
const UI_WAIT_IN_MS = 5000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Set created time of the heading at the cursor', () => {
  beforeAll(async () => {
    const result = await applyPluginSettings({ isHeadingsModuleEnabled: true });
    expect(result.error).toBeNull();
  }, SCENARIO_TIMEOUT_IN_MS);

  afterAll(async () => {
    await applyPluginSettings({ isHeadingsModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('sets the created time of the heading under the cursor from the prompt, and writes nothing into the note', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.isCommandListedWhileOn).toBe(true);
    expect(result.promptTitle).toContain('Beta');
    // Alpha keeps its time; Beta had one stamped at creation and now has the earlier one typed.
    expect(result.createdBefore[1]).toEqual(expect.any(Number));
    expect(result.createdAfter).toEqual([result.createdBefore[0], result.expectedTime]);
    expect(result.contentAfter).toBe(NOTE_CONTENT);
    expect(result.isCommandListedWhileOff).toBe(false);
  }, SCENARIO_TIMEOUT_IN_MS);
});

async function runScenario(): Promise<SetCreatedTimeResult> {
  return evalInObsidian({
    async callback({
      API_WAIT_IN_MS: apiWaitMs,
      app,
      COMMAND_ID: commandId,
      CURSOR_LINE: cursorLine,
      lib: { pressKey, waitUntil },
      NOTE_CONTENT: noteContent,
      NOTE_PATH: notePath,
      obsidianModule,
      POLL_IN_MS: pollMs,
      TYPED_TIME: typedTime,
      UI_WAIT_IN_MS: uiWaitMs
    }) {
      const empty: SetCreatedTimeResult = {
        contentAfter: '',
        createdAfter: [],
        createdBefore: [],
        error: null,
        expectedTime: 0,
        isCommandListedWhileOff: true,
        isCommandListedWhileOn: false,
        promptTitle: ''
      };

      function readLiveApi(): AdvancedMetadataCacheApi | null {
        const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
        return (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api ?? null;
      }

      try {
        const existing = app.vault.getAbstractFileByPath(notePath);
        if (existing) {
          await app.fileManager.trashFile(existing);
        }

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the plugin to publish its API to the registry',
          predicate: () => readLiveApi() !== null,
          timeoutInMilliseconds: apiWaitMs
        });
        const api = readLiveApi();
        if (!api) {
          return { ...empty, error: 'No live API record' };
        }

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the command to be registered with the module',
          predicate: () => app.commands.findCommand(commandId) !== undefined,
          timeoutInMilliseconds: uiWaitMs
        });
        const isCommandListedWhileOn = app.commands.findCommand(commandId) !== undefined;

        const file = await app.vault.create(notePath, noteContent);
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the new note`s headings to be stamped',
          predicate: () => api.getHeadingTimes(notePath).length === 2 && api.getHeadingTimes(notePath).every((heading) => heading.created !== null),
          timeoutInMilliseconds: uiWaitMs
        });
        const createdBefore = api.getHeadingTimes(notePath).map((heading) => heading.created);

        const leaf = app.workspace.getLeaf('tab');
        await leaf.openFile(file);
        app.workspace.setActiveLeaf(leaf, { focus: true });
        const view = leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) {
          return { ...empty, error: 'The note did not open in a Markdown view' };
        }
        view.editor.focus();
        view.editor.setCursor({ ch: 0, line: cursorLine });

        if (!app.commands.executeCommandById(commandId)) {
          return { ...empty, error: 'The command was not available under the heading' };
        }

        let inputEl: HTMLInputElement | null = null;
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the prompt to open with its input focused',
          predicate: () => {
            inputEl = activeDocument.querySelector('.modal-container')?.querySelector('input') ?? null;
            return inputEl !== null && activeDocument.activeElement === inputEl;
          },
          timeoutInMilliseconds: uiWaitMs
        });
        const promptTitle = activeDocument.querySelector('.modal-container')?.querySelector('.modal-title')?.textContent ?? '';

        // The prefill is selected, so the first key replaces it.
        for (const key of typedTime) {
          await pressKey({ key });
        }
        await pressKey({ key: 'Enter' });

        const expectedTime = new Date(2020, 4, 1, 8, 15).getTime();
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the typed created time to be answered',
          predicate: () => api.getHeadingTimes(notePath)[1]?.created === expectedTime,
          timeoutInMilliseconds: uiWaitMs
        });
        const createdAfter = api.getHeadingTimes(notePath).map((heading) => heading.created);
        const contentAfter = await app.vault.read(file);
        leaf.detach();

        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as null | SettingsPlugin;
        if (!plugin) {
          return { ...empty, error: 'Plugin not loaded' };
        }
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.isHeadingsModuleEnabled = false;
        });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the command to leave with the module',
          predicate: () => app.commands.findCommand(commandId) === undefined,
          timeoutInMilliseconds: uiWaitMs
        });
        const isCommandListedWhileOff = app.commands.findCommand(commandId) !== undefined;
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.isHeadingsModuleEnabled = true;
        });

        return { contentAfter, createdAfter, createdBefore, error: null, expectedTime, isCommandListedWhileOff, isCommandListedWhileOn, promptTitle };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      API_WAIT_IN_MS,
      COMMAND_ID,
      CURSOR_LINE,
      NOTE_CONTENT,
      NOTE_PATH,
      POLL_IN_MS,
      TYPED_TIME,
      UI_WAIT_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}
