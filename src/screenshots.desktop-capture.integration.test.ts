/**
 * @file
 *
 * Produces the desktop screenshots the community-store listing needs,
 * driving a real Obsidian and writing
 * `images/screenshots/screenshot-desktop-N.png`.
 *
 * This plugin's payoff is SPEED, which a still frame cannot show by itself — and
 * a small vault has no payoff at all, as the plugin's own README says. So the
 * capture builds the condition the plugin is for: a vault of several thousand
 * notes, generated here rather than staged, with one note everything points at.
 *
 * The numbers in frame are measured in that vault, in the same run, on the same
 * note: the patched lookup, then Obsidian's own implementation reached through
 * the API's `getBacklinksForFileOriginal`. Nothing is quoted from a benchmark elsewhere,
 * and the assertion requires the patched path to actually be faster before the
 * frame claiming so is written.
 */

import {
  mkdirSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  labelScreenshot,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import type { BacklinkMeasurement } from '../scripts/helpers/big-vault.ts';
import type { PluginApiRegistryHolder } from '../scripts/helpers/plugin-api-registry.ts';

import {
  HUB_NOTE_PATH,
  LINKING_NOTE_COUNT,
  measureBacklinkLookups,
  RESULT_NOTE_PATH,
  stageBigVault
} from '../scripts/helpers/big-vault.ts';

const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 800;

/**
 * How much faster the cached lookup has to be before a frame may say so.
 */
const REQUIRED_SPEEDUP = 2;

/**
 * The plugin's own id, which is also the id of its settings tab.
 */
const PLUGIN_ID = 'advanced-metadata-cache';

/**
 * The module rows the settings tab leads with, in the order it renders them.
 *
 * Asserted rather than merely photographed: the frame's caption says every index is a module of its
 * own, and this is what stops that caption outliving the settings tab it describes.
 */
const EXPECTED_MODULE_SETTING_NAMES = ['Backlinks module', 'Names module', 'Titles module'];

/**
 * What every module row's name ends with, and so how a module row is told from the rows that
 * configure one.
 */
const MODULE_SETTING_NAME_SUFFIX = ' module';

const IMAGES_DIRECTORY = join(process.cwd(), 'images', 'screenshots');

/**
 * The measurement, taken once and reused by the frames that report it.
 */
let measurement: BacklinkMeasurement | null = null;

beforeAll(async () => {
  await stageBigVault();
  // Not a bare `app.changeTheme('obsidian')`: that only schedules the config save, so a config reload landing
  // first drops the theme and every frame comes out light. This saves at once, waits until the theme is on
  // screen and on disk, and makes `captureObsidianScreenshot` refuse any frame shot after the theme was lost.
  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });
});

describe('desktop store screenshots', () => {
  it('1 - the backlinks of a note in a big vault', async () => {
    const backlinkCount = await openBacklinksPane();
    expect(backlinkCount).toBe(LINKING_NOTE_COUNT);
    await shoot(1, 'The Backlinks module: all 120 backlinks in a big vault');
  });

  it('2 - how long each way takes', async () => {
    measurement = await measureBacklinkLookups();
    // The frame reports numbers; this is what stops it reporting a lie.
    expect(measurement.cachedInMilliseconds).toBeLessThan(measurement.originalInMilliseconds / REQUIRED_SPEEDUP);
    await shoot(2, 'Answered from an index, not a scan of every note');
  });

  it('3 - the same answer, either way', async () => {
    const counts = await compareBacklinkCounts();
    // Faster is only worth anything if it is also right.
    expect(counts.cached).toBe(counts.original);
    expect(counts.cached).toBe(LINKING_NOTE_COUNT);
    await shoot(3, 'The same answer as Obsidian, arrived at faster');
  });

  it('4 - every index is a module of its own', async () => {
    const moduleSettingNames = await openSettingsTab();

    // The whole point of the frame: three modules, and the backlink one leading. A set of frames
    // showing only backlinks would photograph the plugin this was ported FROM.
    expect(moduleSettingNames).toStrictEqual(EXPECTED_MODULE_SETTING_NAMES);
    await shoot(4, 'Every index is a module, switched on by itself');
  });
});

/**
 * What each implementation answered.
 */
interface BacklinkCounts {
  readonly cached: number;
  readonly original: number;
}

/**
 * Asks for the backlink count both ways.
 *
 * @returns What each implementation answered.
 */
async function compareBacklinkCounts(): Promise<BacklinkCounts> {
  return await evalInObsidian({
    async callback({ app, hubNotePath, resultNotePath }) {
      const SETTLE_DELAY_IN_MILLISECONDS = 1500;
      const RESIZE_SETTLE_DELAY_IN_MILLISECONDS = 2000;

      await sleep(RESIZE_SETTLE_DELAY_IN_MILLISECONDS);

      // Shot 1 left a Backlinks tab and an expanded right dock behind. They would
      // sit in this frame reporting "No backlinks found" for the results note,
      // which is true and completely beside the point.
      for (const backlinkLeaf of app.workspace.getLeavesOfType('backlink')) {
        backlinkLeaf.detach();
      }

      app.workspace.rightSplit.collapse();
      app.workspace.leftSplit.collapse();

      /**
       * Writes the measured numbers into a note and opens it, which is what the
       * shot photographs. Defined here rather than at module scope because a
       * serialized closure carries no outer functions with it.
       *
       * @param lines - The note's Markdown, line by line.
       */
      async function writeResultNote(lines: string[]): Promise<void> {
        const content = lines.join('\n');
        const existing = app.vault.getFileByPath(resultNotePath);
        const resultFile = existing ?? await app.vault.create(resultNotePath, content);
        if (existing) {
          await app.vault.modify(existing, content);
        }

        await app.workspace.getLeaf(false).openFile(resultFile);
        await app.workspace.getLeaf(false).setViewState({
          state: { file: resultNotePath, mode: 'preview', source: false },
          type: 'markdown'
        });
      }

      const file = app.vault.getFileByPath(hubNotePath);
      if (!file) {
        throw new Error(`Note is missing from the vault: ${hubNotePath}`);
      }

      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;
      if (!api) {
        throw new Error('The plugin has not published its API');
      }

      const cached = app.metadataCache.getBacklinksForFile(file).keys().length;
      const original = api.getBacklinksForFileOriginal(file).keys().length;

      await writeResultNote([
        '# Backlinks for Website redesign',
        '',
        '| Asked | Answer |',
        '| --- | --- |',
        `| From the cache | ${String(cached)} backlinks |`,
        `| Obsidian's own | ${String(original)} backlinks |`
      ]);

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return { cached, original };
    },
    input: { hubNotePath: HUB_NOTE_PATH, resultNotePath: RESULT_NOTE_PATH },
    vaultPath: vaultPath()
  });
}

/**
 * Opens the hub note with the Backlinks pane beside it.
 *
 * @returns How many backlinks the pane is showing.
 */
async function openBacklinksPane(): Promise<number> {
  return await evalInObsidian({
    async callback({ app, hubNotePath, lib: { waitUntil } }) {
      /*
       * Under the transport's ~30s per-closure cap, not at it.
       * Read and deliberately left as it is, for the same reason as the staging closure above: the
       * ceiling waits for the Backlinks pane to fill from a vault of thousands of notes, which is the
       * slow step rather than a generous margin over a quick one.
       * A pane still filling in is what this frame must never show, so the budget stays and the 2_000
       * settle after it is the only other cost.
       */
      const RENDER_TIMEOUT_IN_MILLISECONDS = 25_000;
      const SETTLE_DELAY_IN_MILLISECONDS = 2000;

      const file = app.vault.getFileByPath(hubNotePath);
      if (!file) {
        throw new Error(`Note is missing from the vault: ${hubNotePath}`);
      }

      await app.workspace.getLeaf(false).openFile(file);

      // ONE pane, in the right dock where Obsidian normally keeps it. The
      // `backlink:open-backlinks` command opens a second one as a tab in the main
      // area, and a frame showing the same list twice reads as a mistake.
      for (const staleLeaf of app.workspace.getLeavesOfType('backlink')) {
        staleLeaf.detach();
      }

      app.workspace.rightSplit.expand();
      const backlinkLeaf = app.workspace.getRightLeaf(false);
      if (!backlinkLeaf) {
        throw new Error('Obsidian offered no right-dock leaf for the backlinks pane.');
      }

      await backlinkLeaf.setViewState({ active: true, type: 'backlink' });
      await app.workspace.revealLeaf(backlinkLeaf);

      // The file explorer would otherwise take a third of the frame for folders
      // nobody is reading.
      app.workspace.leftSplit.collapse();

      await waitUntil({
        message: 'the backlinks pane to fill',
        predicate: () => document.querySelectorAll('.backlink-pane .search-result-file-title').length > 0,
        timeoutInMilliseconds: RENDER_TIMEOUT_IN_MILLISECONDS
      });

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return app.metadataCache.getBacklinksForFile(file).keys().length;
    },
    input: { hubNotePath: HUB_NOTE_PATH },
    vaultPath: vaultPath()
  });
}

/**
 * Opens the plugin's own settings tab, which is where the modules are switched on and off.
 *
 * Left in its default state deliberately — Backlinks on, Names and Titles off — because that IS the
 * shape a reader meets: one module doing the work it was installed for, and two more they can switch
 * on. Toggling one here would photograph a vault nobody has.
 *
 * @returns The names of the rendered module rows, in render order.
 */
async function openSettingsTab(): Promise<string[]> {
  return await evalInObsidian({
    async callback({ app, lib: { waitUntil }, moduleSettingNameSuffix, pluginId }) {
      const RENDER_TIMEOUT_IN_MILLISECONDS = 20_000;
      const OPEN_DELAY_IN_MILLISECONDS = 500;
      const SETTLE_DELAY_IN_MILLISECONDS = 1500;

      // The earlier frames left a results note, a Backlinks tab and an expanded dock behind. The
      // settings modal covers all of it, but a notice would sit on TOP of the modal.
      for (const noticeEl of document.querySelectorAll('.notice')) {
        noticeEl.detach();
      }

      app.setting.open();
      await sleep(OPEN_DELAY_IN_MILLISECONDS);
      app.setting.openTabById(pluginId);

      await waitUntil({
        message: 'the settings tab to render its module rows',
        predicate: () =>
          [...document.querySelectorAll('.setting-item-name')]
            .some((settingNameEl) => settingNameEl.textContent.endsWith(moduleSettingNameSuffix)),
        timeoutInMilliseconds: RENDER_TIMEOUT_IN_MILLISECONDS
      });

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return [...document.querySelectorAll('.setting-item-name')]
        .map((settingNameEl) => settingNameEl.textContent)
        .filter((settingName) => settingName.endsWith(moduleSettingNameSuffix));
    },
    input: { moduleSettingNameSuffix: MODULE_SETTING_NAME_SUFFIX, pluginId: PLUGIN_ID },
    vaultPath: vaultPath()
  });
}

/**
 * Captures the window, captions it, and writes it as
 * `images/screenshots/screenshot-desktop-<index>.png`.
 *
 * @param index - The 1-based listing position.
 * @param caption - The caption drawn across the bottom of the frame.
 */
async function shoot(index: number, caption: string): Promise<void> {
  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  const labeled = await labelScreenshot(bytes, { text: caption });

  expect(readPngDimensions(labeled)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  mkdirSync(IMAGES_DIRECTORY, { recursive: true });
  writeFileSync(join(IMAGES_DIRECTORY, `screenshot-desktop-${String(index)}.png`), labeled);
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
