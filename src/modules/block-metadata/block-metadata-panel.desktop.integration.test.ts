/**
 * @file
 *
 * Integration suite for the `Block metadata` module's properties panel, against a real Obsidian:
 *
 * - A metadata fence renders as the folded panel in Reading view and in Live Preview, with a quoted wikilink as a
 *   link, and Source mode keeps the code block.
 * - A panel the user unfolded is still unfolded after opening another note in the same tab and going back, and after
 *   its YAML is edited and the module is switched off and on, since the state is in local storage by fence ordinal.
 * - With `blockMetadataSummaryPropertyNames` set, the folded line shows the chosen values in both views, a link by its
 *   text.
 * - A markdown link and a bare URL render as the Properties panel renders them, an embed and each link of a value
 *   holding several render as `Frontmatter Markdown Links` renders them (issue #15), an external link opens through
 *   `window.open`, and every link or embed of a note in the fence resolves as a link of the note.
 * - A date gets the Properties panel's daily note button only while the core Daily notes plugin is on, and a click
 *   creates and opens that day's note; a date with a time gets none.
 * - The code block processor lives exactly as long as the module: switching it off removes it from Obsidian's
 *   language map, so the fence renders as a code block again, and switching it on again registers it afresh, which
 *   would throw if the first registration had outlived the module.
 * - Source mode highlights the fence as YAML while the module is on, through the CodeMirror 5 mode registry, and the
 *   mode is gone once the module is off.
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
 * How many daily note buttons the panel showed with the core plugin off, then on, and which note the click opened.
 */
interface DailyNoteResult {
  readonly activePath: null | string;
  readonly buttonCounts: readonly number[];
  readonly error: null | string;
}

/**
 * Whether the panel was unfolded at each look, in the order the scenario looked.
 */
interface FoldResult {
  readonly error: null | string;
  readonly openStates: readonly (boolean | null)[];
}

/**
 * What the links note rendered, opened and resolved.
 */
interface LinksResult {
  readonly error: null | string;
  readonly links: readonly string[];
  readonly openedUrls: readonly string[];
  readonly resolvedTargets: readonly string[];
}

/**
 * What one look at the note answered.
 */
interface PanelResult {
  readonly error: null | string;
  readonly linkText: null | string;
  readonly livePreviewSummary: null | string;
  readonly readingSummary: null | string;
  readonly sourceModePanelCount: number;
}

/**
 * What rendering the fence answered, and whether Obsidian's language map holds the processor.
 */
interface ProcessorResult {
  readonly hasCodeBlock: boolean;
  readonly hasPanel: boolean;
  readonly isRegistered: boolean;
}

/**
 * What the vault's local storage held for the panels once one was unfolded.
 */
interface StoredFoldResult {
  readonly error: null | string;
  readonly stored: unknown;
}

/**
 * The folded line in Reading view, then in Live Preview.
 */
interface SummaryResult {
  readonly error: null | string;
  readonly summaries: readonly (null | string)[];
}

/**
 * The CodeMirror token classes Source mode gave the fence's key and quoted value.
 */
interface TokenResult {
  readonly error: null | string;
  readonly hasMode: boolean;
  readonly keyClasses: readonly string[];
  readonly quotedValueClasses: readonly string[];
}

const DAILY_NOTES_FOLDER_PATH = 'block-metadata-panel-daily-notes';
const LANGUAGE = 'advanced-metadata-cache';
const LINKS_FOLDER_PATH = 'block-metadata-panel-links';
const PANEL_SELECTOR = '.advanced-metadata-cache-block-metadata';
const SUMMARY_SELECTOR = '.advanced-metadata-cache-block-metadata-summary';
const NOTE_PATH = 'block-metadata-panel/note.md';
const NOTE_CONTENT = dedent`
  # Tasks

  \`\`\`advanced-metadata-cache
  status: open
  related: "[[target|The target]]"
  \`\`\`

  Body.\n
`;

const POLL_IN_MS = 100;
const RENDER_WAIT_IN_MS = 7000;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Block metadata panel', () => {
  afterAll(async () => {
    // The vault is shared with every other suite in this project, and the module is off by default.
    await applyPluginSettings({ blockMetadataSummaryPropertyNames: [], isBlockMetadataModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('renders a fence as a folded panel in Reading view and Live Preview, and not in Source mode', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await evalInObsidian({
      async callback({
        app,
        lib: { waitUntil },
        NOTE_CONTENT: noteContent,
        NOTE_PATH: notePath,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs,
        SUMMARY_SELECTOR: summarySelector
      }): Promise<PanelResult> {
        const empty: PanelResult = { error: null, linkText: null, livePreviewSummary: null, readingSummary: null, sourceModePanelCount: 0 };
        const folderPath = notePath.slice(0, notePath.lastIndexOf('/'));
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        const file = await app.vault.create(notePath, noteContent);
        const leaf = app.workspace.getLeaf('tab');

        async function waitForSummary(mode: string): Promise<null | string> {
          // `source: false` is Live Preview when the mode is `source`, and ignored in Reading view.
          await leaf.setViewState({ state: { file: file.path, mode, source: false }, type: 'markdown' });
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: `the panel to render in ${mode} mode`,
            predicate: () => leaf.view.containerEl.querySelector(summarySelector) !== null,
            timeoutInMilliseconds: renderWaitMs
          });
          return leaf.view.containerEl.querySelector(summarySelector)?.textContent ?? null;
        }

        try {
          const readingSummary = await waitForSummary('preview');
          const linkText = leaf.view.containerEl.querySelector(`${panelSelector} a.internal-link`)?.textContent ?? null;
          const livePreviewSummary = await waitForSummary('source');
          await leaf.setViewState({ state: { file: file.path, mode: 'source', source: true }, type: 'markdown' });
          // Source mode re-renders the editor synchronously; one frame lets CodeMirror drop the widgets.
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
          const sourceModePanelCount = leaf.view.containerEl.querySelectorAll(`.cm-editor ${panelSelector}`).length;
          return { error: null, linkText, livePreviewSummary, readingSummary, sourceModePanelCount };
        } catch (error) {
          return { ...empty, error: String(error) };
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
      error: null,
      linkText: 'The target',
      livePreviewSummary: 'Metadata: status, related',
      readingSummary: 'Metadata: status, related',
      sourceModePanelCount: 0
    });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('keeps a panel unfolded after navigating away and back, in Reading view and Live Preview', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await evalInObsidian({
      async callback({
        app,
        lib: { waitUntil },
        NOTE_CONTENT: noteContent,
        NOTE_PATH: notePath,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs,
        SUMMARY_SELECTOR: summarySelector
      }): Promise<FoldResult> {
        const folderPath = notePath.slice(0, notePath.lastIndexOf('/'));
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        const file = await app.vault.create(notePath, noteContent);
        const otherFile = await app.vault.create(`${folderPath}/other.md`, 'Other.\n');
        const leaf = app.workspace.getLeaf('tab');
        const openStates: (boolean | null)[] = [];

        function getPanel(): HTMLDetailsElement | null {
          return leaf.view.containerEl.querySelector<HTMLDetailsElement>(panelSelector);
        }

        async function waitForPanel(message: string): Promise<HTMLDetailsElement> {
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message,
            predicate: () => getPanel() !== null && leaf.view.containerEl.querySelector(summarySelector) !== null,
            timeoutInMilliseconds: renderWaitMs
          });
          const panelEl = getPanel();
          if (!panelEl) {
            throw new Error(message);
          }
          return panelEl;
        }

        try {
          for (const mode of ['preview', 'source']) {
            await leaf.setViewState({ state: { file: file.path, mode, source: false }, type: 'markdown' });
            const panelEl = await waitForPanel(`the panel to render in ${mode} mode`);
            openStates.push(panelEl.open);
            if (!panelEl.open) {
              panelEl.querySelector<HTMLElement>(summarySelector)?.click();
            }
            // The `toggle` event is queued, so let it fire before navigating away.
            await waitUntil({
              intervalInMilliseconds: pollMs,
              message: 'the panel to unfold',
              predicate: () => getPanel()?.open === true,
              timeoutInMilliseconds: renderWaitMs
            });
            await new Promise<void>((resolve) => {
              setTimeout(resolve, pollMs);
            });

            await leaf.openFile(otherFile);
            await waitUntil({
              intervalInMilliseconds: pollMs,
              message: 'the other note to open',
              predicate: () => getPanel() === null,
              timeoutInMilliseconds: renderWaitMs
            });
            await leaf.history.back();
            const panelAfterBackEl = await waitForPanel(`the panel to render again in ${mode} mode`);
            openStates.push(panelAfterBackEl.open);
          }
          return { error: null, openStates };
        } catch (error) {
          return { error: String(error), openStates };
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

    // Folded at first sight, unfolded after back; Live Preview then starts unfolded, since the fence is the same.
    expect(result).toEqual({ error: null, openStates: [false, true, true, true] });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('keeps a panel unfolded after its YAML is edited and the module is switched off and on, as Properties does', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const unfoldResult = await evalInObsidian({
      async callback({
        app,
        lib: { waitUntil },
        NOTE_CONTENT: noteContent,
        NOTE_PATH: notePath,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs,
        SUMMARY_SELECTOR: summarySelector
      }): Promise<StoredFoldResult> {
        const folderPath = notePath.slice(0, notePath.lastIndexOf('/'));
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        const file = await app.vault.create(notePath, noteContent);
        const leaf = app.workspace.getLeaf('tab');
        try {
          await leaf.setViewState({ state: { file: file.path, mode: 'preview', source: false }, type: 'markdown' });
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to render',
            predicate: () => leaf.view.containerEl.querySelector(summarySelector) !== null,
            timeoutInMilliseconds: renderWaitMs
          });
          leaf.view.containerEl.querySelector<HTMLElement>(summarySelector)?.click();
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to unfold and its state to be stored',
            predicate: () =>
              leaf.view.containerEl.querySelector<HTMLDetailsElement>(panelSelector)?.open === true
              && app.loadLocalStorage('advanced-metadata-cache:block-metadata-unfolded-v1') !== null,
            timeoutInMilliseconds: renderWaitMs
          });
          return { error: null, stored: app.loadLocalStorage('advanced-metadata-cache:block-metadata-unfolded-v1') };
        } catch (error) {
          return { error: String(error), stored: null };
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
    expect(unfoldResult).toEqual({ error: null, stored: { [NOTE_PATH]: [0] } });

    // A new module lifetime reads the state from local storage, as a restart does.
    const switchOff = await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
    expect(switchOff.error).toBeNull();
    const switchOnAgain = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOnAgain.error).toBeNull();

    const openStates = await evalInObsidian({
      async callback({
        app,
        lib: { waitUntil },
        NOTE_PATH: notePath,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs,
        SUMMARY_SELECTOR: summarySelector
      }): Promise<FoldResult> {
        const file = app.vault.getFileByPath(notePath);
        if (!file) {
          return { error: 'the note is missing', openStates: [] };
        }
        await app.vault.process(file, (text) => text.replace('status: open\n', 'status: done\npriority: 2\n'));
        const leaf = app.workspace.getLeaf('tab');
        const openStatesValue: (boolean | null)[] = [];
        try {
          for (const mode of ['preview', 'source']) {
            await leaf.setViewState({ state: { file: file.path, mode, source: false }, type: 'markdown' });
            await waitUntil({
              intervalInMilliseconds: pollMs,
              message: `the edited panel to render in ${mode} mode`,
              predicate: () => leaf.view.containerEl.querySelector(summarySelector)?.textContent.includes('priority') === true,
              timeoutInMilliseconds: renderWaitMs
            });
            openStatesValue.push(leaf.view.containerEl.querySelector<HTMLDetailsElement>(panelSelector)?.open ?? null);
          }
          return { error: null, openStates: openStatesValue };
        } catch (error) {
          return { error: String(error), openStates: openStatesValue };
        } finally {
          leaf.detach();
        }
      },
      input: {
        NOTE_PATH,
        PANEL_SELECTOR,
        POLL_IN_MS,
        RENDER_WAIT_IN_MS,
        SUMMARY_SELECTOR
      },
      vaultPath: getTemporaryVault().path
    });
    expect(openStates).toEqual({ error: null, openStates: [true, true] });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('shows the values of the chosen properties in the folded line, in Reading view and Live Preview', async () => {
    const switchOn = await applyPluginSettings({ blockMetadataSummaryPropertyNames: ['related', 'missing'], isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    try {
      const result = await evalInObsidian({
        async callback({
          app,
          lib: { waitUntil },
          NOTE_CONTENT: noteContent,
          NOTE_PATH: notePath,
          POLL_IN_MS: pollMs,
          RENDER_WAIT_IN_MS: renderWaitMs,
          SUMMARY_SELECTOR: summarySelector
        }): Promise<SummaryResult> {
          const folderPath = notePath.slice(0, notePath.lastIndexOf('/'));
          const existingFolder = app.vault.getAbstractFileByPath(folderPath);
          if (existingFolder) {
            await app.fileManager.trashFile(existingFolder);
          }
          await app.vault.createFolder(folderPath);
          const file = await app.vault.create(notePath, noteContent);
          const leaf = app.workspace.getLeaf('tab');
          const summaries: (null | string)[] = [];

          try {
            for (const mode of ['preview', 'source']) {
              await leaf.setViewState({ state: { file: file.path, mode, source: false }, type: 'markdown' });
              await waitUntil({
                intervalInMilliseconds: pollMs,
                message: `the panel to render in ${mode} mode`,
                predicate: () => leaf.view.containerEl.querySelector(summarySelector) !== null,
                timeoutInMilliseconds: renderWaitMs
              });
              summaries.push(leaf.view.containerEl.querySelector(summarySelector)?.textContent ?? null);
            }
            return { error: null, summaries };
          } catch (error) {
            return { error: String(error), summaries };
          } finally {
            leaf.detach();
          }
        },
        input: {
          NOTE_CONTENT,
          NOTE_PATH,
          POLL_IN_MS,
          RENDER_WAIT_IN_MS,
          SUMMARY_SELECTOR
        },
        vaultPath: getTemporaryVault().path
      });

      expect(result).toEqual({ error: null, summaries: ['related The target · +1 more', 'related The target · +1 more'] });
    } finally {
      await applyPluginSettings({ blockMetadataSummaryPropertyNames: [] });
    }
  }, SCENARIO_TIMEOUT_IN_MS);

  it('renders external and markdown links as the Properties panel does, and opens an external one in a new window', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await evalInObsidian({
      async callback({
        app,
        lib: { waitUntil },
        LINKS_FOLDER_PATH: folderPath,
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs
      }): Promise<LinksResult> {
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        await app.vault.create(`${folderPath}/wiki target.md`, 'Wiki target.\n');
        await app.vault.create(`${folderPath}/markdown target.md`, 'Markdown target.\n');
        await app.vault.create(`${folderPath}/embed target.md`, 'Embed target.\n');
        await app.vault.create(`${folderPath}/first target.md`, 'First target.\n');
        await app.vault.create(`${folderPath}/second target.md`, 'Second target.\n');
        const content = [
          '```advanced-metadata-cache',
          'site: "[Example](https://example.com/page)"',
          'bare: https://example.com/bare',
          'wiki: "[[wiki target]]"',
          'note: "[Markdown target](markdown%20target.md)"',
          'embed: "![[embed target]]"',
          'several: "[[first target]] and [Second](second%20target.md)"',
          '```',
          ''
        ].join('\n');
        const file = await app.vault.create(`${folderPath}/note.md`, content);
        const leaf = app.workspace.getLeaf('tab');
        const originalOpen = window.open.bind(window);
        const openedUrls: string[] = [];

        window.open = (url?: string | URL): null => {
          openedUrls.push(String(url));
          return null;
        };

        try {
          await leaf.setViewState({ state: { file: file.path, mode: 'preview' }, type: 'markdown' });
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to render its links',
            predicate: () => leaf.view.containerEl.querySelectorAll(`${panelSelector} a`).length === 7,
            timeoutInMilliseconds: renderWaitMs
          });
          const linkEls = [...leaf.view.containerEl.querySelectorAll<HTMLAnchorElement>(`${panelSelector} a`)];
          const links = linkEls.map((linkEl) => `${linkEl.className}: ${linkEl.textContent}`);
          linkEls[0]?.click();

          // Whether the fence's links count as links is `code-block-links`' answer, through Obsidian's own worker.
          function isResolved(target: string): boolean {
            return (app.metadataCache.resolvedLinks[file.path]?.[target] ?? 0) > 0;
          }
          try {
            await waitUntil({
              intervalInMilliseconds: pollMs,
              message: 'the fence links to resolve',
              predicate: () => ['wiki', 'markdown', 'embed', 'first', 'second'].every((name) => isResolved(`${folderPath}/${name} target.md`)),
              timeoutInMilliseconds: renderWaitMs
            });
          } catch {
            // The assertion below reports which link did not resolve.
          }
          const resolvedTargets = Object.keys(app.metadataCache.resolvedLinks[file.path] ?? {}).sort();
          return { error: null, links, openedUrls, resolvedTargets };
        } catch (error) {
          return { error: String(error), links: [], openedUrls, resolvedTargets: [] };
        } finally {
          window.open = originalOpen;
          leaf.detach();
        }
      },
      input: {
        LINKS_FOLDER_PATH,
        PANEL_SELECTOR,
        POLL_IN_MS,
        RENDER_WAIT_IN_MS
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result).toEqual({
      error: null,
      links: [
        'external-link: Example',
        'external-link: https://example.com/bare',
        'internal-link: wiki target',
        'internal-link: Markdown target',
        'internal-link: embed target',
        'internal-link: first target',
        'internal-link: Second'
      ],
      openedUrls: ['https://example.com/page'],
      resolvedTargets: [
        `${LINKS_FOLDER_PATH}/embed target.md`,
        `${LINKS_FOLDER_PATH}/first target.md`,
        `${LINKS_FOLDER_PATH}/markdown target.md`,
        `${LINKS_FOLDER_PATH}/second target.md`,
        `${LINKS_FOLDER_PATH}/wiki target.md`
      ]
    });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('opens the daily note of a date through the button the Properties panel gives a date, creating it', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await evalInObsidian({
      async callback({
        app,
        DAILY_NOTES_FOLDER_PATH: folderPath,
        lib: { waitUntil },
        PANEL_SELECTOR: panelSelector,
        POLL_IN_MS: pollMs,
        RENDER_WAIT_IN_MS: renderWaitMs
      }): Promise<DailyNoteResult> {
        const empty: DailyNoteResult = { activePath: null, buttonCounts: [], error: null };
        const dailyNotesPlugin = app.internalPlugins.getPluginById('daily-notes');
        if (!dailyNotesPlugin) {
          return { ...empty, error: 'No Daily notes core plugin' };
        }
        const wasEnabled = dailyNotesPlugin.enabled;
        const originalOptions = { ...dailyNotesPlugin.instance.options };
        const existingFolder = app.vault.getAbstractFileByPath(folderPath);
        if (existingFolder) {
          await app.fileManager.trashFile(existingFolder);
        }
        await app.vault.createFolder(folderPath);
        const content = ['```advanced-metadata-cache', 'due: 2026-12-31', 'when: 2026-12-31T10:00', '```', ''].join('\n');
        const file = await app.vault.create(`${folderPath}/note.md`, content);
        const leaf = app.workspace.getLeaf('tab');
        const buttonSelector = `${panelSelector}-daily-note`;
        const buttonCounts: number[] = [];

        async function renderPanel(): Promise<void> {
          await leaf.setViewState({ state: { file: file.path, mode: 'preview' }, type: 'markdown' });
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to render',
            predicate: () => leaf.view.containerEl.querySelector(panelSelector) !== null,
            timeoutInMilliseconds: renderWaitMs
          });
        }

        try {
          if (wasEnabled) {
            dailyNotesPlugin.disable();
          }
          await renderPanel();
          buttonCounts.push(leaf.view.containerEl.querySelectorAll(buttonSelector).length);
          leaf.detach();

          await dailyNotesPlugin.enable();
          Object.assign(dailyNotesPlugin.instance.options, { folder: folderPath, format: 'YYYY-MM-DD', template: '' });
          const panelLeaf = app.workspace.getLeaf('tab');
          await panelLeaf.setViewState({ state: { file: file.path, mode: 'preview' }, type: 'markdown' });
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the panel to render with the button',
            predicate: () => panelLeaf.view.containerEl.querySelector(buttonSelector) !== null,
            timeoutInMilliseconds: renderWaitMs
          });
          buttonCounts.push(panelLeaf.view.containerEl.querySelectorAll(buttonSelector).length);
          app.workspace.setActiveLeaf(panelLeaf, { focus: true });
          panelLeaf.view.containerEl.querySelector<HTMLElement>(buttonSelector)?.click();
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the daily note to open',
            predicate: () => app.workspace.getActiveFile()?.path === `${folderPath}/2026-12-31.md`,
            timeoutInMilliseconds: renderWaitMs
          });
          const activePath = app.workspace.getActiveFile()?.path ?? null;
          panelLeaf.detach();
          return { activePath, buttonCounts, error: null };
        } catch (error) {
          return { ...empty, buttonCounts, error: String(error) };
        } finally {
          Object.assign(dailyNotesPlugin.instance.options, originalOptions);
          if (wasEnabled && !dailyNotesPlugin.enabled) {
            await dailyNotesPlugin.enable();
          } else if (!wasEnabled && dailyNotesPlugin.enabled) {
            dailyNotesPlugin.disable();
          }
          leaf.detach();
        }
      },
      input: {
        DAILY_NOTES_FOLDER_PATH,
        PANEL_SELECTOR,
        POLL_IN_MS,
        RENDER_WAIT_IN_MS
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result).toEqual({
      activePath: `${DAILY_NOTES_FOLDER_PATH}/2026-12-31.md`,
      buttonCounts: [0, 1],
      error: null
    });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('removes the processor when the module is switched off, and registers it again when switched on', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();
    expect(await renderFence()).toEqual({ hasCodeBlock: false, hasPanel: true, isRegistered: true });

    const switchOff = await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
    expect(switchOff.error).toBeNull();
    expect(await renderFence()).toEqual({ hasCodeBlock: true, hasPanel: false, isRegistered: false });

    // A processor that outlived the module would make this registration throw.
    const switchOnAgain = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOnAgain.error).toBeNull();
    expect(await renderFence()).toEqual({ hasCodeBlock: false, hasPanel: true, isRegistered: true });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('highlights the fence as YAML in Source mode while the module is on, and not once it is off', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();
    const whileOn = await readSourceModeTokens();

    const switchOff = await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
    expect(switchOff.error).toBeNull();
    const whileOff = await readSourceModeTokens();

    expect(whileOn).toEqual({
      error: null,
      hasMode: true,
      keyClasses: expect.arrayContaining(['cm-atom']) as unknown,
      quotedValueClasses: expect.arrayContaining(['cm-string']) as unknown
    });
    expect(whileOff).toEqual({
      error: null,
      hasMode: false,
      keyClasses: expect.not.arrayContaining(['cm-atom']) as unknown,
      quotedValueClasses: expect.not.arrayContaining(['cm-string']) as unknown
    });
  }, SCENARIO_TIMEOUT_IN_MS);
});

/**
 * Opens the fixture in Source mode and reads the CodeMirror token classes of the fence's key and quoted value.
 *
 * @returns The token classes, and whether the CodeMirror 5 mode registry holds the language.
 */
async function readSourceModeTokens(): Promise<TokenResult> {
  return evalInObsidian({
    async callback({
      app,
      LANGUAGE: language,
      lib: { waitUntil },
      NOTE_CONTENT: noteContent,
      POLL_IN_MS: pollMs,
      RENDER_WAIT_IN_MS: renderWaitMs
    }): Promise<TokenResult> {
      const notePath = 'block-metadata-panel/tokens.md';
      const existingFile = app.vault.getFileByPath(notePath);
      if (existingFile) {
        await app.fileManager.trashFile(existingFile);
      }
      if (!app.vault.getFolderByPath('block-metadata-panel')) {
        await app.vault.createFolder('block-metadata-panel');
      }
      const file = await app.vault.create(notePath, noteContent);
      const leaf = app.workspace.getLeaf('tab');

      function findLineEl(prefix: string): Element | null {
        return [...leaf.view.containerEl.querySelectorAll(':scope .cm-content .cm-line')].find((lineEl) => lineEl.textContent.startsWith(prefix)) ?? null;
      }

      function readClasses(prefix: string, text: string): string[] {
        const spanEls = [...(findLineEl(prefix)?.querySelectorAll('span') ?? [])].filter((spanEl) => spanEl.textContent.includes(text));
        return [...new Set(spanEls.flatMap((spanEl) => [...spanEl.classList]))].sort();
      }

      try {
        await leaf.setViewState({ state: { file: file.path, mode: 'source', source: true }, type: 'markdown' });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the fence lines to render in Source mode',
          predicate: () => findLineEl('related:') !== null,
          timeoutInMilliseconds: renderWaitMs
        });
        // Tokenizing is incremental; one more frame lets the fence's lines be styled.
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
        return {
          error: null,
          hasMode: Object.hasOwn(window.CodeMirror.modes, language),
          keyClasses: readClasses('status:', 'status'),
          quotedValueClasses: readClasses('related:', 'The target')
        };
      } catch (error) {
        return { error: String(error), hasMode: false, keyClasses: [], quotedValueClasses: [] };
      } finally {
        leaf.detach();
      }
    },
    input: {
      LANGUAGE,
      NOTE_CONTENT,
      POLL_IN_MS,
      RENDER_WAIT_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Renders the fixture's fence through Obsidian's own renderer, as Reading view does.
 *
 * @returns What it rendered, and whether the language map holds the processor.
 */
async function renderFence(): Promise<ProcessorResult> {
  return evalInObsidian({
    async callback({ app, LANGUAGE: language, NOTE_CONTENT: noteContent, obsidianModule, PANEL_SELECTOR: panelSelector }): Promise<ProcessorResult> {
      const component = new obsidianModule.Component();
      component.load();
      const el = createDiv();
      try {
        await obsidianModule.MarkdownRenderer.render(app, noteContent, el, 'block-metadata-panel/rendered.md', component);
        const processors = obsidianModule.MarkdownPreviewRenderer.codeBlockPostProcessors;
        return {
          hasCodeBlock: el.querySelector(`pre > code.language-${language}`) !== null,
          hasPanel: el.querySelector(panelSelector) !== null,
          isRegistered: Object.hasOwn(processors, language)
        };
      } finally {
        component.unload();
      }
    },
    input: {
      LANGUAGE,
      NOTE_CONTENT,
      PANEL_SELECTOR
    },
    vaultPath: getTemporaryVault().path
  });
}
