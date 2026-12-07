/**
 * @file
 *
 * The big vault the desktop capture suites stage: one hub note, the notes linking to it, and thousands of
 * filler notes linking to each other, plus the timing of the backlink lookup both ways.
 *
 * Shared by the store screenshots (`screenshots.desktop-capture`) and the README film
 * (`captures/backlinks.desktop-capture`), so both photograph the same vault and the same measurement.
 * Lives under `scripts/helpers/` with the other suite helpers, outside the unit-coverage scope.
 */

import { sleep as sleepInNode } from '@mnaoumov/typescript-lib/async';
import dedent from 'dedent';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

import type { PluginApiRegistryHolder } from './plugin-api-registry.ts';

/**
 * The adapter's reconcile entry points, which `obsidian-typings` declares on `DataAdapterEx` rather
 * than on the `DataAdapter` that `app.vault.adapter` is typed as.
 */
interface ReconcilingAdapter {
  readonly reconcileFile: (this: void, normalizedPath: string, normalizedNewPath: string, shouldSkipDeletionTimeout: boolean) => Promise<void>;
  readonly reconcileFolderCreation: (this: void, normalizedPath: string, normalizedNewPath: string) => Promise<void>;
}

/**
 * The note everything points at, and the folder the pointing notes live in.
 */
export const HUB_NOTE_PATH = 'Projects/Website redesign.md';
export const LINKING_FOLDER = 'Journal';

/**
 * How many notes link to the hub. Enough that the Backlinks pane is worth looking
 * at, and enough that Obsidian's own scan has something to do.
 */
export const LINKING_NOTE_COUNT = 120;

/**
 * How many other notes the vault holds. This is the only reason any of this is
 * worth measuring: the plugin answers from an index, so its cost does not move
 * with this number, while Obsidian's own implementation walks all of it.
 */
export const FILLER_NOTE_COUNT = 4000;

/**
 * Where the measured numbers are written so they can be photographed. A `Notice`
 * would be the obvious place and is out of reach: a serialized closure has no
 * imports, so it cannot construct one.
 */
export const RESULT_NOTE_PATH = 'Measurements.md';

/**
 * How many notes are WRITTEN into the vault: the hub, the notes linking to it, and the filler.
 *
 * The notes are written into a vault that is already open, so left to itself Obsidian learns about
 * them only through the platform's directory-change watcher — which has a bounded buffer and silently
 * drops events when thousands of files land at once. Measured here: 4121 written, and 2546, 2638,
 * 2754 and 3308 seen on four runs. Frame 2 prints that count, so every re-shoot photographed a
 * different vault, with different timings beside it.
 *
 * So the watcher is not relied on: `reconcileStagedVault` hands Obsidian every staged path itself, and
 * the wait below holds out for ALL of them. The backlink count is no use as a settle signal on its
 * own: it reaches its own total while the filler is still arriving.
 */
const STAGED_NOTE_COUNT = 1 + LINKING_NOTE_COUNT + FILLER_NOTE_COUNT;

/**
 * How many staged paths one `reconcileStagedVault` closure hands Obsidian, which keeps each closure
 * well under the transport's per-call cap.
 */
const RECONCILE_BATCH_SIZE = 500;

/**
 * How many times each implementation is called before its average is taken.
 */
export const MEASUREMENT_ITERATIONS = 20;

/**
 * How long each implementation took, in milliseconds.
 */
export interface BacklinkMeasurement {
  readonly cachedInMilliseconds: number;
  readonly originalInMilliseconds: number;
}

/**
 * How far Obsidian has got through the staged vault.
 */
interface StagingProgress {
  readonly backlinkCount: number;
  readonly markdownFileCount: number;
}

/**
 * Times both implementations over the same note.
 *
 * @returns The two timings, in milliseconds.
 */
export async function measureBacklinkLookups(): Promise<BacklinkMeasurement> {
  return await evalInObsidian({
    async callback({ app, hubNotePath, iterations, resultNotePath }) {
      const FRACTION_DIGITS = 3;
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

      const records = (globalThis as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;
      if (!api) {
        throw new Error('The plugin has not published its API');
      }

      function measure(run: () => void): number {
        const start = performance.now();
        for (let iteration = 0; iteration < iterations; iteration++) {
          run();
        }

        return (performance.now() - start) / iterations;
      }

      const cachedInMilliseconds = measure(() => {
        app.metadataCache.getBacklinksForFile(file);
      });
      const originalInMilliseconds = measure(() => {
        api.getBacklinksForFileOriginal(file);
      });

      await writeResultNote([
        `# Backlinks for ${file.basename}`,
        '',
        `Averaged over ${String(iterations)} calls, in a vault of ${String(app.vault.getMarkdownFiles().length)} notes.`,
        '',
        '| Asked | Time |',
        '| --- | --- |',
        `| From the cache | ${cachedInMilliseconds.toFixed(FRACTION_DIGITS)} ms |`,
        `| Obsidian's own | ${originalInMilliseconds.toFixed(FRACTION_DIGITS)} ms |`
      ]);

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return { cachedInMilliseconds, originalInMilliseconds };
    },
    input: { hubNotePath: HUB_NOTE_PATH, iterations: MEASUREMENT_ITERATIONS, resultNotePath: RESULT_NOTE_PATH },
    vaultPath: vaultPath()
  });
}

/**
 * Writes the big vault, hands every note to Obsidian, and waits until the hub's backlinks are all indexed.
 *
 * The inline title is hidden, so each note's own `# heading` is the only title in the frame.
 */
export async function stageBigVault(): Promise<void> {
  const vault = getTemporaryVault();
  const stagedFiles = buildVault();

  vault.populate(stagedFiles);
  await vault.syncToDevice();
  await vault.syncToDevice();

  await evalInObsidian({
    async callback({ app, hubNotePath, lib: { waitUntil }, linkingNoteCount }) {
      /*
       * Under the transport's ~30s per-closure cap, not at it.
       * Read and deliberately left as it is. The ceiling below is the whole budget bar a 1_500 settle,
       * and unlike most ceilings in these suites it is not generous over sub-second work: what it waits
       * for is a vault of thousands of notes becoming readable, which is the slow step these shots exist
       * to photograph.
       * Tightening it would trade a failure that names the wait for one that photographs a half-indexed
       * vault, and there is no margin to buy: the settle is the only other cost.
       */
      const INDEX_TIMEOUT_IN_MILLISECONDS = 25_000;
      const SETTLE_DELAY_IN_MILLISECONDS = 1500;

      await waitUntil({
        message: 'the staged vault to appear',
        predicate: () => Boolean(app.vault.getFileByPath(hubNotePath)),
        timeoutInMilliseconds: INDEX_TIMEOUT_IN_MILLISECONDS
      });

      app.vault.setConfig('showInlineTitle', false);
      app.updateInlineTitleDisplay();

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return { linkingNoteCount };
    },
    input: { hubNotePath: HUB_NOTE_PATH, linkingNoteCount: LINKING_NOTE_COUNT },
    vaultPath: vaultPath()
  });

  await reconcileStagedVault(Object.keys(stagedFiles));

  // Indexing thousands of notes takes Obsidian a while, and every frame is meaningless until it has
  // finished: a Backlinks pane that is still filling in photographs as a plugin that found nothing.
  await waitForIndex();
}

/**
 * Builds the vault the shots are taken in.
 *
 * Named like a vault someone actually keeps: the frames show the file explorer,
 * and `big/dir-3/file-17.md` would photograph as a benchmark rather than as the
 * situation the reader is in.
 *
 * @returns A map of vault-relative paths to content.
 */
function buildVault(): Record<string, string> {
  const files: Record<string, string> = {
    [HUB_NOTE_PATH]: '# Website redesign\n\nThe project everything else refers back to.\n'
  };

  /*
   * The linking notes' dates cycle through the first 28 days of 12 months, and the filler spreads over 15
   * yearly folders from 2010, each note linking to its next neighbor and the one 7 further on.
   */
  const DAYS_PER_MONTH = 28;
  const MONTHS_PER_YEAR = 12;
  const DATE_PART_LENGTH = 2;
  const FIRST_ARCHIVE_YEAR = 2010;
  const ARCHIVE_YEAR_COUNT = 15;
  const SECOND_NEIGHBOR_OFFSET = 7;

  const topics = ['Standup', 'Review', 'Retro', 'Planning', 'Handover'];

  for (let index = 0; index < LINKING_NOTE_COUNT; index++) {
    const topic = topics[index % topics.length] ?? 'Standup';
    const day = (index % DAYS_PER_MONTH) + 1;
    const month = (index % MONTHS_PER_YEAR) + 1;
    const paddedMonth = String(month).padStart(DATE_PART_LENGTH, '0');
    const paddedDay = String(day).padStart(DATE_PART_LENGTH, '0');
    files[`${LINKING_FOLDER}/2026-${paddedMonth}/2026-${paddedMonth}-${paddedDay} ${topic}.md`] = `# ${topic}\n\nPicked up again on [[Website redesign]].\n`;
  }

  // The filler notes LINK to each other. An empty note costs Obsidian's own
  // implementation nothing to walk, so a vault of empty notes would have measured
  // A difference that no reader's vault would reproduce — real vaults are full of
  // links, and links are what that implementation re-reads on every question.
  for (let index = 0; index < FILLER_NOTE_COUNT; index++) {
    const folder = `Archive/${String(FIRST_ARCHIVE_YEAR + (index % ARCHIVE_YEAR_COUNT))}`;
    const firstNeighbor = (index + 1) % FILLER_NOTE_COUNT;
    const secondNeighbor = (index + SECOND_NEIGHBOR_OFFSET) % FILLER_NOTE_COUNT;
    files[`${folder}/Note ${String(index)}.md`] = dedent`
      # Note ${String(index)}

      Older material. See also [[Note ${String(firstNeighbor)}]] and [[Note ${String(secondNeighbor)}]].\n
    `;
  }

  return files;
}

/**
 * Asks how far the staging has got.
 *
 * Polled from the Node side: staging thousands of notes outlasts the transport's per-call cap, so the
 * wait cannot live inside one closure.
 *
 * @returns How much of the vault Obsidian has read, and how much of the hub's backlinks it has found.
 */
async function readStagingProgress(): Promise<StagingProgress> {
  return await evalInObsidian({
    callback({ app, hubNotePath }) {
      const file = app.vault.getFileByPath(hubNotePath);
      return {
        backlinkCount: file ? app.metadataCache.getBacklinksForFile(file).keys().length : 0,
        markdownFileCount: app.vault.getMarkdownFiles().length
      };
    },
    input: { hubNotePath: HUB_NOTE_PATH },
    vaultPath: vaultPath()
  });
}

/**
 * Hands Obsidian every staged note directly, instead of trusting the file watcher to report them.
 *
 * The notes land on disk while the vault is open, and the watcher drops events under a burst of
 * thousands (see `STAGED_NOTE_COUNT`). `reconcileFile` is the adapter's own entry point for "this path
 * changed on disk", and it is a no-op for a note the watcher did deliver. Folders go first, shallowest
 * first, so every note's parent is already in the tree.
 *
 * @param stagedPaths - The vault-relative paths of every staged note.
 */
async function reconcileStagedVault(stagedPaths: readonly string[]): Promise<void> {
  const folderPaths = new Set<string>();
  for (const stagedPath of stagedPaths) {
    const segments = stagedPath.split('/');
    for (let depth = 1; depth < segments.length; depth++) {
      folderPaths.add(segments.slice(0, depth).join('/'));
    }
  }

  await evalInObsidian({
    async callback({ app, paths }) {
      const adapter: unknown = app.vault.adapter;
      for (const path of paths) {
        await (adapter as ReconcilingAdapter).reconcileFolderCreation(path, path);
      }
    },
    input: { paths: [...folderPaths].sort((left, right) => left.split('/').length - right.split('/').length) },
    vaultPath: vaultPath()
  });

  for (let start = 0; start < stagedPaths.length; start += RECONCILE_BATCH_SIZE) {
    await evalInObsidian({
      async callback({ app, paths }) {
        const adapter: unknown = app.vault.adapter;
        for (const path of paths) {
          await (adapter as ReconcilingAdapter).reconcileFile(path, path, false);
        }
      },
      input: { paths: stagedPaths.slice(start, start + RECONCILE_BATCH_SIZE) },
      vaultPath: vaultPath()
    });
  }
}

function vaultPath(): string {
  return getTemporaryVault().path;
}

/**
 * Waits for Obsidian to have read the whole staged vault, and for the plugin's index to hold every
 * linking note.
 *
 * Both halves, because they finish at different times: a frame taken before the pane settles shows a
 * half-built list, and one taken before the vault settles reports a smaller vault than the caption
 * claims. There is no "it stopped growing" ending: `reconcileStagedVault` has already handed Obsidian
 * every staged note, so anything short of all of them is a failure rather than a smaller vault.
 */
async function waitForIndex(): Promise<void> {
  const ATTEMPTS = 60;
  const INTERVAL_IN_MILLISECONDS = 3000;

  let progress: StagingProgress = { backlinkCount: 0, markdownFileCount: 0 };

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    progress = await readStagingProgress();

    if (progress.markdownFileCount >= STAGED_NOTE_COUNT && progress.backlinkCount >= LINKING_NOTE_COUNT) {
      return;
    }

    await sleepInNode({ milliseconds: INTERVAL_IN_MILLISECONDS });
  }

  throw new Error(
    `The vault never finished indexing. Last seen: ${String(progress.markdownFileCount)} of ${String(STAGED_NOTE_COUNT)} notes, ${String(progress.backlinkCount)} of ${String(LINKING_NOTE_COUNT)} backlinks.`
  );
}
