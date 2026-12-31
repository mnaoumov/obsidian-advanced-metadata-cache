import type { BacklinkView } from '@obsidian-typings/obsidian-public-latest';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

/*
 * Guards issue #17. `Advanced Canvas`, with its `Metadata compatibility` option on (its default), answers `getCache`
 * for a canvas with an entry of its own, whose text-node links all carry `position.start.offset` 0 and differ only
 * in `position.nodeId`. Read through `getReferences`, which drops a reference at the same start offset as the one
 * before it, that entry kept only the canvas's FIRST link, so every other note the canvas links to lost the canvas
 * from its backlinks and from the Backlinks pane.
 *
 * The third-party plugin is not loaded here. The test replaces `getCache` with one answering such an entry for the
 * canvas, in the exact shape `Advanced Canvas` 7.1.4 builds (`computeCanvasMetadataAsync`), and fires the `changed`
 * that plugin fires. On the code before the fix the second target's backlinks came back empty.
 */

const FIRST_TARGET_PATH = 'foreign-entry-first.md';
const SECOND_TARGET_PATH = 'foreign-entry-second.md';
const CANVAS_PATH = 'foreign-entry.canvas';
const SETTLE_IN_MS = 3000;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

interface ScenarioResult {
  readonly firstTargetBacklinkPaths: string[];
  readonly paneMatchCount: number;
  readonly secondTargetBacklinkPaths: string[];
}

describe('canvas backlinks while another plugin answers the canvas entry', () => {
  it('keeps every target of the canvas, in the index and in the Backlinks pane', async () => {
    const result = await evalInObsidian({
      async callback({
        app,
        CANVAS_PATH: canvasPath,
        FIRST_TARGET_PATH: firstTargetPath,
        SECOND_TARGET_PATH: secondTargetPath,
        SETTLE_IN_MS: settleInMs
      }): Promise<ScenarioResult> {
        const firstTarget = await app.vault.create(firstTargetPath, '');
        const secondTarget = await app.vault.create(secondTargetPath, '');
        const firstLinkText = firstTarget.basename;
        const secondLinkText = secondTarget.basename;
        const canvas = await app.vault.create(
          canvasPath,
          JSON.stringify({
            edges: [],
            nodes: [
              { height: 60, id: 'first-node', text: `[[${firstLinkText}]]`, type: 'text', width: 260, x: 0, y: 0 },
              { height: 60, id: 'second-node', text: `[[${secondLinkText}]]`, type: 'text', width: 260, x: 0, y: 200 }
            ]
          })
        );
        await sleep(settleInMs);

        function createLink(linkText: string, nodeId: string, nodeIndex: number): unknown {
          return {
            displayText: linkText,
            link: linkText,
            original: `[[${linkText}]]`,
            position: {
              end: { col: 1, line: 0, offset: nodeIndex },
              nodeId,
              start: { col: 1, line: 0, offset: 0 }
            }
          };
        }

        const foreignEntry = {
          embeds: [],
          frontmatter: {},
          frontmatterLinks: [],
          frontmatterPosition: { end: { col: 0, line: 0, offset: 0 }, start: { col: 0, line: 0, offset: 0 } },
          links: [createLink(firstLinkText, 'first-node', 0), createLink(secondLinkText, 'second-node', 1)],
          nodes: {},
          v: 1
        };

        const metadataCache = app.metadataCache;
        const hasOwnGetCache = Object.getOwnPropertyDescriptor(metadataCache, 'getCache') !== undefined;
        const previousGetCache = metadataCache.getCache;
        metadataCache.getCache = function getCache(path: string): ReturnType<typeof previousGetCache> {
          return path === canvas.path ? foreignEntry as ReturnType<typeof previousGetCache> : previousGetCache.call(this, path);
        };

        try {
          metadataCache.trigger('changed', canvas, '', foreignEntry);
          await sleep(settleInMs);

          const firstTargetBacklinkPaths = metadataCache.getBacklinksForFile(firstTarget).keys();
          const secondTargetBacklinkPaths = metadataCache.getBacklinksForFile(secondTarget).keys();

          await app.workspace.getLeaf(false).openFile(secondTarget);
          app.internalPlugins.getPluginById('backlink')?.instance.openBacklinksForActiveFile(true);
          await sleep(settleInMs);
          const backlinkLeaf = app.workspace.getLeavesOfType('backlink')[0];
          await backlinkLeaf?.loadIfDeferred();
          const paneMatchCount = backlinkLeaf ? (backlinkLeaf.view as BacklinkView).backlink.backlinkDom.getMatchCount() : -1;

          return { firstTargetBacklinkPaths, paneMatchCount, secondTargetBacklinkPaths };
        } finally {
          if (hasOwnGetCache) {
            metadataCache.getCache = previousGetCache;
          } else {
            Reflect.deleteProperty(metadataCache, 'getCache');
          }
        }
      },
      input: {
        CANVAS_PATH,
        FIRST_TARGET_PATH,
        SECOND_TARGET_PATH,
        SETTLE_IN_MS
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result.firstTargetBacklinkPaths).toEqual([CANVAS_PATH]);
    expect(result.secondTargetBacklinkPaths).toEqual([CANVAS_PATH]);
    // The pane renders its results on demand, so the canvas's own row is not in the DOM to read; its node match is counted.
    expect(result.paneMatchCount).toBe(1);
  }, SCENARIO_TIMEOUT_IN_MS);
});
