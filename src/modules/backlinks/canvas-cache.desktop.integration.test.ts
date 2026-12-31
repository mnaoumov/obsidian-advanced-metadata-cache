import {
  evalInObsidian,
  pollInObsidian
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

/*
 * Functional "still useful" guard for the getCache canvas patch
 * (MetadataCacheGetCachePatchComponent). It is not a perf optimization — it gives
 * canvas files a metadata cache (parsed node links) that Obsidian natively does not
 * provide (Obsidian resolves canvas backlinks natively since 1.12.4 but still leaves the
 * per-file getCache empty for canvas files). This test creates a canvas whose text node
 * links to a target note and asserts metadataCache.getCache for the canvas exposes that
 * link, so a regression that breaks canvas parsing is caught.
 *
 * It also asserts resolvedLinks for the canvas is NOT double-counted: Obsidian owns
 * resolvedLinks/unresolvedLinks for canvas natively, and the plugin must not mirror into
 * them on top (which would inflate the count from 1 to 2). And it asserts the cache is never
 * written into Obsidian's persisted fileCache/metadataCache.
 *
 * The second test guards the time BEFORE the plugin has parsed the canvas. Core `resolveLinks` drops a file whose
 * `getCache` is null, and Obsidian's canvas index queues a canvas for resolution only once, when its own parse ends.
 * So a null answered in that window lost the canvas its `resolvedLinks` for the whole session, whenever Obsidian's
 * parse ended first. The test asks inside the vault's `create` event, before any parse can end, so it does not
 * depend on which of the two wins.
 */

const TARGET_PATH = 'target.md';
const CANVAS_PATH = 'diagram.canvas';
const PENDING_CANVAS_PATH = 'pending.canvas';
const TARGET_LINK = 'target';
const CACHE_WAIT_IN_MS = 60_000;
const CACHE_POLL_IN_MS = 1000;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('getCache exposes canvas node links', () => {
  it('returns a metadata cache whose links include the canvas text-node link', async () => {
    // The wait runs in Node, one short eval per poll, so no single closure nears the transport's cap.
    const result = await pollInObsidian({
      input: {
        CANVAS_PATH,
        TARGET_LINK,
        TARGET_PATH
      },
      intervalInMilliseconds: CACHE_POLL_IN_MS,
      poll({ app, CANVAS_PATH: canvasPath, TARGET_LINK: targetLink, TARGET_PATH: targetPath }) {
        const cache = app.metadataCache.getCache(canvasPath);
        const links = cache?.frontmatterLinks ?? [];
        return {
          fileInfoHash: app.metadataCache.getFileInfo(canvasPath)?.hash ?? null,
          hasCache: !!cache,
          hasTargetLink: links.some((link) => link.link === targetLink),
          linkCount: links.length,
          resolvedTargetCount: app.metadataCache.resolvedLinks[canvasPath]?.[targetPath] ?? null
        };
      },
      async start({ app, CANVAS_PATH: canvasPath, TARGET_LINK: targetLink, TARGET_PATH: targetPath }) {
        await app.vault.create(targetPath, '');
        const canvasContent = JSON.stringify({
          edges: [],
          nodes: [{ height: 100, id: 'node-1', text: `[[${targetLink}]]`, type: 'text', width: 200, x: 0, y: 0 }]
        });
        await app.vault.create(canvasPath, canvasContent);
      },
      timeoutInMilliseconds: CACHE_WAIT_IN_MS,
      timeoutMessage: `the canvas ${CANVAS_PATH} never got both a metadata cache with links and a resolved link to ${TARGET_PATH}`,
      until: (status) => status.linkCount > 0 && status.resolvedTargetCount !== null,
      vaultPath: getTemporaryVault().path
    });

    // The patch built a metadata cache for the canvas file...
    expect(result.hasCache).toBe(true);
    // ...whose links include the canvas text node's link to the target.
    expect(result.hasTargetLink).toBe(true);
    // Obsidian owns resolvedLinks for canvas natively; the plugin no longer mirrors into it,
    // so the single `[[target]]` reference must resolve to a count of 1, not 2 (double-counted).
    expect(result.resolvedTargetCount).toBe(1);
    // ...and the links-only entry stays in memory. Obsidian keeps a canvas's persisted hash empty; a real one
    // there is the partial entry `Advanced Canvas` adopted in place of its own, frontmatter and all.
    expect(result.fileInfoHash).toBe('');
  }, SCENARIO_TIMEOUT_IN_MS);

  it('lets Obsidian resolve the links of a canvas the plugin has not parsed yet', async () => {
    const result = await evalInObsidian({
      async callback({ app, PENDING_CANVAS_PATH: pendingCanvasPath }) {
        const { metadataCache, vault } = app;
        let hasCacheOnCreate = false;
        let isResolvedOnCreate = false;
        // Obsidian's own `create` listener is registered first, so it has already announced the file to the cache.
        const eventReference = vault.on('create', (file) => {
          if (file.path !== pendingCanvasPath) {
            return;
          }
          hasCacheOnCreate = !!metadataCache.getCache(pendingCanvasPath);
          metadataCache.resolveLinks(pendingCanvasPath);
          isResolvedOnCreate = Object.hasOwn(metadataCache.resolvedLinks, pendingCanvasPath);
        });
        try {
          await vault.create(pendingCanvasPath, JSON.stringify({ edges: [], nodes: [] }));
        } finally {
          vault.offref(eventReference);
        }
        return { hasCacheOnCreate, isResolvedOnCreate };
      },
      input: { PENDING_CANVAS_PATH },
      vaultPath: getTemporaryVault().path
    });

    expect(result).toEqual({ hasCacheOnCreate: true, isResolvedOnCreate: true });
  }, SCENARIO_TIMEOUT_IN_MS);
});
