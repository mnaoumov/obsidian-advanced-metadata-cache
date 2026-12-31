import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

import {
  PERFORMANCE_VAULT_FILLER_FOLDER,
  PERFORMANCE_VAULT_LINKER_FOLDER
} from '../../../scripts/helpers/generate-performance-vault.ts';

/*
 * Real-Obsidian regression guard that the `getCache` patch
 * (src/get-cache-patch-component.ts) is O(1) per call and does
 * NOT scale with vault size — including for paths that do not resolve to a file.
 *
 * This guards the bulk-deletion fix. The patch previously
 * decided canvas routing with `isCanvasFile(app, path)`, which resolves the path via a
 * case-insensitive `getAbstractFileByPath` lookup. That lookup is O(1) on a HIT but does
 * an O(vault) scan on a MISS — and during/after deletion (real or `Advanced Exclude`'s
 * synthetic hide) the path is exactly a miss, so `getCache` became O(vault) per call
 * (measured ~4.5 ms/call at 20k files vs ~0.0005 ms native). The patch looks the path up in
 * its own map instead and never resolves it, so both hits and misses are O(1).
 *
 * The MISSING path below is the case that regressed; run at two scales (BC_PERF_VAULT_SIZE)
 * to confirm flatness. The absolute cap has a wide margin over the observed ~0.001 ms/call
 * and would fire if canvas routing ever went back to resolving the file per call.
 */

const PLUGIN_ID = 'advanced-metadata-cache';
const WITH_CACHE_PATH = `${PERFORMANCE_VAULT_LINKER_FOLDER}/link-0.md`;
const MISSING_PATH = `${PERFORMANCE_VAULT_FILLER_FOLDER}/does-not-exist.md`;

const INDEX_WAIT_IN_MS = 240_000;
const INDEX_POLL_IN_MS = 2000;
const ITERATIONS = 5000;
const SCENARIO_TIMEOUT_IN_MS = 600_000;

/*
 * Absolute per-call ceiling for the patched `getCache`. Observed ~0.001 ms/call at both
 * 300 and 20k files; this leaves a wide margin while still catching an O(vault) regression.
 */
const MAX_PATCHED_GET_CACHE_PER_CALL_IN_MS = 0.05;

const CANVAS_PATH = 'get-cache-patch-overhead.canvas';
const WALK_ROUNDS = 60;

/*
 * Ceiling for what the patches add to one `getFileCache` of a Markdown note, in nanoseconds.
 */
const MAX_ADDED_PER_CALL_IN_NS = 150;

describe('getCache patch per-call overhead', () => {
  it('is O(1) and sub-millisecond in isolation, not scaling with vault size', async () => {
    const result = await evalInObsidian({
      async callback({
        app,
        INDEX_POLL_IN_MS: pollMs,
        INDEX_WAIT_IN_MS: waitMs,
        ITERATIONS: iterations,
        MISSING_PATH: missingPath,
        PLUGIN_ID: pluginId,
        WITH_CACHE_PATH: withCachePath
      }) {
        const metadataCache = app.metadataCache;

        // Wait until Obsidian has indexed the linker note so getCache returns its cache.
        const deadline = Date.now() + waitMs;
        while (!metadataCache.getCache(withCachePath) && Date.now() < deadline) {
          await sleep(pollMs);
        }

        const fileCount = app.vault.getFiles().length;
        const isCacheReady = !!metadataCache.getCache(withCachePath);

        // ENABLED: patched getCache.
        const patchedWithCacheMs = measure(() => {
          metadataCache.getCache(withCachePath);
        });
        const patchedMissingMs = measure(() => {
          metadataCache.getCache(missingPath);
        });

        await app.plugins.disablePlugin(pluginId);

        // DISABLED: Obsidian's native getCache.
        const nativeWithCacheMs = measure(() => {
          metadataCache.getCache(withCachePath);
        });
        const nativeMissingMs = measure(() => {
          metadataCache.getCache(missingPath);
        });

        await app.plugins.enablePlugin(pluginId);

        return {
          cacheReady: isCacheReady,
          fileCount,
          nativeMissingPerCallMs: nativeMissingMs / iterations,
          nativeWithCachePerCallMs: nativeWithCacheMs / iterations,
          patchedMissingPerCallMs: patchedMissingMs / iterations,
          patchedWithCachePerCallMs: patchedWithCacheMs / iterations
        };

        function measure(action: () => void): number {
          const start = performance.now();
          for (let iteration = 0; iteration < iterations; iteration++) {
            action();
          }
          return performance.now() - start;
        }
      },
      input: {
        INDEX_POLL_IN_MS,
        INDEX_WAIT_IN_MS,
        ITERATIONS,
        MISSING_PATH,
        PLUGIN_ID,
        WITH_CACHE_PATH
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result.cacheReady).toBe(true);

    console.warn('[getCache overhead]', {
      fileCount: result.fileCount,
      nativeMissingPerCallMs: result.nativeMissingPerCallMs.toFixed(6),
      nativeWithCachePerCallMs: result.nativeWithCachePerCallMs.toFixed(6),
      patchedMissingPerCallMs: result.patchedMissingPerCallMs.toFixed(6),
      patchedWithCachePerCallMs: result.patchedWithCachePerCallMs.toFixed(6)
    });

    /*
     * The patched getCache is cheap per call regardless of vault size: an O(vault)
     * regression (e.g. a non-cached file scan) would blow past this cap.
     */
    expect(result.patchedWithCachePerCallMs).toBeLessThan(MAX_PATCHED_GET_CACHE_PER_CALL_IN_MS);
    expect(result.patchedMissingPerCallMs).toBeLessThan(MAX_PATCHED_GET_CACHE_PER_CALL_IN_MS);
  }, SCENARIO_TIMEOUT_IN_MS);

  /*
   * Every `getFileCache` of every plugin pays for the patches, and plugins walk the whole vault with it. The best
   * round of many is compared, on and off, because a loaded machine only ever makes a round slower.
   */
  it('adds next to nothing to a walk over every Markdown note', async () => {
    const result = await evalInObsidian({
      async callback({
        app,
        CANVAS_PATH: canvasPath,
        INDEX_POLL_IN_MS: pollMs,
        INDEX_WAIT_IN_MS: waitMs,
        PLUGIN_ID: pluginId,
        WALK_ROUNDS: rounds,
        WITH_CACHE_PATH: withCachePath
      }) {
        const metadataCache = app.metadataCache;
        const deadline = Date.now() + waitMs;
        while (!metadataCache.getCache(withCachePath) && Date.now() < deadline) {
          await sleep(pollMs);
        }

        // With one canvas in the vault the plugin has an entry to supply, so the patch cannot take its empty path.
        const canvas = await app.vault.create(
          canvasPath,
          JSON.stringify({ edges: [], nodes: [{ file: withCachePath, height: 100, id: 'node', type: 'file', width: 100, x: 0, y: 0 }] })
        );
        try {
          while (!metadataCache.getFileCache(canvas)?.frontmatterLinks && Date.now() < deadline) {
            await sleep(pollMs);
          }
          const isCanvasSupplied = !!metadataCache.getFileCache(canvas)?.frontmatterLinks;

          const notes = app.vault.getMarkdownFiles();
          const patchedMs = measureBestWalk();
          await app.plugins.disablePlugin(pluginId);
          const nativeMs = measureBestWalk();
          await app.plugins.enablePlugin(pluginId);

          return { isCanvasSupplied, nativeMs, noteCount: notes.length, patchedMs };

          function measureBestWalk(): number {
            let best = Infinity;
            for (let round = 0; round < rounds; round++) {
              const start = performance.now();
              for (const note of notes) {
                metadataCache.getFileCache(note);
              }
              best = Math.min(best, performance.now() - start);
            }
            return best;
          }
        } finally {
          await app.vault.delete(canvas);
        }
      },
      input: {
        CANVAS_PATH,
        INDEX_POLL_IN_MS,
        INDEX_WAIT_IN_MS,
        PLUGIN_ID,
        WALK_ROUNDS,
        WITH_CACHE_PATH
      },
      vaultPath: getTemporaryVault().path
    });

    const NANOSECONDS_PER_MILLISECOND = 1_000_000;
    const addedPerCallInNs = (result.patchedMs - result.nativeMs) / result.noteCount * NANOSECONDS_PER_MILLISECOND;
    console.warn('[getFileCache walk]', { ...result, addedPerCallInNs });

    expect(result.isCanvasSupplied).toBe(true);
    expect(addedPerCallInNs).toBeLessThan(MAX_ADDED_PER_CALL_IN_NS);
  }, SCENARIO_TIMEOUT_IN_MS);
});
