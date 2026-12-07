/**
 * @file
 *
 * Records the README's hero film: a note in a vault of four thousand notes, its Backlinks pane opened by
 * the `Backlinks: Show backlinks` command and filled from the index, and the lookup timed both ways.
 *
 * It stages the same vault as the store screenshots (`scripts/helpers/big-vault.ts`), and writes PNG frames
 * and a manifest into `demo-films/backlinks/` through `startFilm()`. `npm run capture:films` then encodes
 * them into `images/films/` with `encode-demo-films`. The frames are ignored by git; the GIF, the MP4 and
 * the poster are committed.
 *
 * **The film ends on the frame it began with**, so the GIF does not jump when it repeats: the last step
 * closes the pane and opens the note again, in Reading view so no caret blinks between the two shots.
 * `encode-demo-films --loop=fail` refuses the film otherwise.
 *
 * The timing frame is measured in the same run and asserted before it is shot: the cached lookup must be
 * faster than Obsidian's own, or the film is not recorded.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the
 * `capture-films:desktop` project in `scripts/vitest-config.ts`.
 */

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import { join } from 'node:path';
import process from 'node:process';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import {
  HUB_NOTE_PATH,
  LINKING_NOTE_COUNT,
  measureBacklinkLookups,
  stageBigVault
} from '../../scripts/helpers/big-vault.ts';

/**
 * The README film shape: 1200x720 CSS pixels, shown at width 600.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'backlinks';

/**
 * How much faster the cached lookup has to be before a frame may say so, as in the store screenshots.
 */
const REQUIRED_SPEEDUP = 2;

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 1500;

/**
 * The Backlinks pane fills from a vault of thousands of notes, which is the slow step, not a margin.
 */
const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;

const BACKLINK_TITLE_SELECTOR = '.backlink-pane .search-result-file-title';

beforeAll(async () => {
  await stageBigVault();
  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });
});

describe('desktop demo film', () => {
  it('backlinks - show the backlinks of a note in a big vault', async () => {
    await openHubNote();

    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'A note in a vault of 4,121 notes', hold: 1.5 });

    const backlinkCount = await showBacklinks();
    expect(backlinkCount).toBe(LINKING_NOTE_COUNT);
    await film.shot(await shoot(), { caption: 'Show backlinks: all 120, answered from the index', hold: 2.5 });

    const measurement = await measureBacklinkLookups();
    const speedup = measurement.originalInMilliseconds / measurement.cachedInMilliseconds;
    // The frame reports numbers; this is what stops it reporting a lie.
    expect(speedup).toBeGreaterThan(REQUIRED_SPEEDUP);
    await film.shot(await shoot(), { caption: 'The same lookup, timed both ways', hold: 3 });

    await openHubNote();
    await film.shot(await shoot(), { caption: 'A note in a vault of 4,121 notes', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(4);
  });
});

/**
 * Closes every Backlinks pane and both sidebars, and opens the hub note in Reading view, in a tab with no history.
 */
async function openHubNote(): Promise<void> {
  await pollInObsidian({
    input: { hubNotePath: HUB_NOTE_PATH },
    poll({ app }): string {
      const view = app.workspace.getMostRecentLeaf()?.view;
      const isReading = view?.getViewType() === 'markdown' && view.getState()['mode'] === 'preview';
      return isReading ? app.workspace.getActiveFile()?.path ?? '' : '';
    },
    async start({ app, hubNotePath }): Promise<void> {
      for (const backlinkLeaf of app.workspace.getLeavesOfType('backlink')) {
        backlinkLeaf.detach();
      }

      for (const noticeEl of document.querySelectorAll('.notice')) {
        noticeEl.detach();
      }

      app.workspace.leftSplit.collapse();
      app.workspace.rightSplit.collapse();

      /*
       * A fresh tab, and every other tab closed: a tab that has shown another note keeps it in its history,
       * and its lit back arrow would make the last frame differ from the first.
       */
      const hubLeaf = app.workspace.getLeaf('tab');
      const staleLeaves: typeof hubLeaf[] = [];
      app.workspace.iterateRootLeaves((leaf) => {
        if (leaf !== hubLeaf) {
          staleLeaves.push(leaf);
        }
      });
      for (const staleLeaf of staleLeaves) {
        staleLeaf.detach();
      }

      await hubLeaf.setViewState({
        active: true,
        state: { file: hubNotePath, mode: 'preview', source: false },
        type: 'markdown'
      });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the hub note never opened in Reading view',
    until: (path: string): boolean => path === HUB_NOTE_PATH,
    vaultPath: vaultPath()
  });
  await settle();
}

async function settle(): Promise<void> {
  await evalInObsidian({
    async callback({ settleDelayInMilliseconds }): Promise<void> {
      await sleep(settleDelayInMilliseconds);
    },
    input: { settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });
}

async function shoot(): Promise<Uint8Array> {
  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  return bytes;
}

/**
 * Runs `Backlinks: Show backlinks` on the hub note, and waits until the pane lists every linking note.
 *
 * @returns How many backlinks the cache answers for the hub note.
 */
async function showBacklinks(): Promise<number> {
  await pollInObsidian({
    input: { backlinkTitleSelector: BACKLINK_TITLE_SELECTOR },
    poll({ backlinkTitleSelector }): number {
      return document.querySelectorAll(backlinkTitleSelector).length;
    },
    start({ app }): void {
      app.commands.executeCommandById('backlink:open');
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the Backlinks pane never listed a backlink',
    until: (count: number): boolean => count > 0,
    vaultPath: vaultPath()
  });
  await settle();

  return await evalInObsidian({
    callback({ app, hubNotePath }): number {
      const file = app.vault.getFileByPath(hubNotePath);
      return file ? app.metadataCache.getBacklinksForFile(file).keys().length : 0;
    },
    input: { hubNotePath: HUB_NOTE_PATH },
    vaultPath: vaultPath()
  });
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
