/**
 * @file
 *
 * Integration suite for the `Block metadata` panel in Live Preview: opening and closing the panel with a trusted
 * click (a touch tap on mobile) leaves the editor focused. On a phone, focus leaving the editor's contenteditable is
 * what closes the on-screen keyboard, so this is the check that tapping the folded line keeps the keyboard up.
 *
 * Named `*.cross-platform.integration.test.ts` so the desktop AND android projects both collect it.
 */

import dedent from 'dedent';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  describe,
  expect,
  it
} from 'vitest';

import { applyPluginSettings } from '../../../scripts/helpers/names-module.ts';

/**
 * Whether the panel was open and the editor focused, after each click.
 */
interface FocusResult {
  readonly afterClose: FocusState | null;
  readonly afterOpen: FocusState | null;
  readonly error: null | string;
  readonly isFocusedBefore: boolean;
}

interface FocusState {
  readonly isEditorFocused: boolean;
  readonly isOpen: boolean;
}

const PANEL_SELECTOR = '.advanced-metadata-cache-block-metadata';
const SUMMARY_SELECTOR = '.advanced-metadata-cache-block-metadata-summary';
const NOTE_PATH = 'block-metadata-panel-focus/note.md';
const NOTE_CONTENT = dedent`
  # Tasks

  \`\`\`advanced-metadata-cache
  status: open
  \`\`\`

  Body.\n
`;

const POLL_IN_MS = 100;
const RENDER_WAIT_IN_MS = 7000;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Block metadata panel focus', () => {
  afterAll(async () => {
    // The vault is shared with every other suite in this project, and the module is off by default.
    await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('keeps the editor focused when the folded line is clicked open and closed in Live Preview', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await evalInObsidian({
      async callback({
        app,
        lib: { clickElement, waitUntil },
        NOTE_CONTENT: noteContent,
        NOTE_PATH: notePath,
        obsidianModule,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs,
        SUMMARY_SELECTOR: summarySelector
      }): Promise<FocusResult> {
        const folderPath = notePath.slice(0, notePath.lastIndexOf('/'));
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        const file = await app.vault.create(notePath, noteContent);
        const leaf = app.workspace.getLeaf('tab');

        try {
          await leaf.setViewState({ active: true, state: { file: file.path, mode: 'source', source: false }, type: 'markdown' });
          const view = leaf.view;
          if (!(view instanceof obsidianModule.MarkdownView)) {
            throw new TypeError('The leaf holds no markdown view');
          }
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to render in Live Preview',
            predicate: () => view.containerEl.querySelector(`.cm-editor ${summarySelector}`) !== null,
            timeoutInMilliseconds: renderWaitMs
          });

          // The cursor sits on the last line, away from the fence, so Live Preview keeps the panel.
          const lastLine = view.editor.lastLine();
          view.editor.setCursor({ ch: 0, line: lastLine });
          view.editor.focus();
          const contentEl = view.containerEl.querySelector('.cm-content');
          const editor = view.editor;

          // The panel is a widget INSIDE `.cm-content`, so a focused summary is contained by it too: only the
          // contenteditable itself holding focus keeps the on-screen keyboard up.
          function isEditorFocused(): boolean {
            return contentEl !== null && activeDocument.activeElement === contentEl && editor.hasFocus();
          }

          function readState(): FocusState {
            const panelEl = view.containerEl.querySelector(`.cm-editor ${panelSelector}`);
            return { isEditorFocused: isEditorFocused(), isOpen: panelEl instanceof HTMLDetailsElement && panelEl.open };
          }

          const isFocusedBefore = isEditorFocused();

          async function clickSummary(isOpenExpected: boolean): Promise<FocusState> {
            const summaryEl = view.containerEl.querySelector<HTMLElement>(`.cm-editor ${summarySelector}`);
            if (!summaryEl) {
              throw new Error('The panel summary is gone');
            }
            await clickElement({ element: summaryEl });
            await waitUntil({
              intervalInMilliseconds: pollMs,
              message: `the panel to be ${isOpenExpected ? 'open' : 'closed'}`,
              predicate: () => readState().isOpen === isOpenExpected,
              timeoutInMilliseconds: renderWaitMs
            });
            // Focus moves with the click itself; one more poll lets any late blur land before it is read.
            await sleep(pollMs);
            return readState();
          }

          const afterOpen = await clickSummary(true);
          const afterClose = await clickSummary(false);
          return { afterClose, afterOpen, error: null, isFocusedBefore };
        } catch (error) {
          return { afterClose: null, afterOpen: null, error: String(error), isFocusedBefore: false };
        } finally {
          leaf.detach();
        }
      },
      input: {
        NOTE_CONTENT,
        NOTE_PATH,
        PANEL_SELECTOR,
        POLL_IN_MS,
        RENDER_WAIT_IN_MS,
        SUMMARY_SELECTOR
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result).toEqual({
      afterClose: { isEditorFocused: true, isOpen: false },
      afterOpen: { isEditorFocused: true, isOpen: true },
      error: null,
      isFocusedBefore: true
    });
  }, SCENARIO_TIMEOUT_IN_MS);
});
