/**
 * @file
 *
 * Integration suite for the Bases formula functions of the `Block metadata` module, against a real Obsidian:
 *
 * - A real `.base` evaluates `file.blockMetadata()`, `file.blockProperty(name)` and `file.hasBlockProperty(name, value?)`,
 *   in a formula and in a filter.
 * - An edit of a fence reaches an open base: Bases scans the note again after the `changed` that updated the index.
 * - Switching the module off makes every function answer `null`, and switching it on brings the answers back, with
 *   nothing edited: the plugin runs the open base's query again on a whole-index change.
 *
 * Named `*.cross-platform.integration.test.ts` so the desktop AND android projects both collect it.
 */

import type { BasesView } from '@obsidian-typings/obsidian-public-latest';
import type {
  BasesEntry,
  Value
} from 'obsidian';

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
 * What one base answered, per row, once it matched what a phase waits for.
 */
interface BaseAnswer {
  readonly error: null | string;
  readonly filteredPaths: string[];
  readonly rows: Record<string, RowAnswer>;
}

/**
 * The formulas of one row, as plain data: a list is an array, `null` is the null value, anything else its text.
 */
interface RowAnswer {
  readonly hasStatus: unknown;
  readonly isOpen: unknown;
  readonly meta: unknown;
  readonly statuses: unknown;
}

const FOLDER_PATH = 'block-metadata-formulas';
const ALPHA_PATH = `${FOLDER_PATH}/alpha.md`;
const BRAVO_PATH = `${FOLDER_PATH}/bravo.md`;
const BASE_PATH = `${FOLDER_PATH}/blocks.base`;
const FILTERED_BASE_PATH = `${FOLDER_PATH}/archived.base`;
const ALPHA_CONTENT = dedent`
  # Tasks

  \`\`\`advanced-metadata-cache
  status: open
  \`\`\`

  A paragraph. ^para

  \`\`\`advanced-metadata-cache
  status: [done, archived]
  \`\`\`\n
`;
const BASE_CONTENT = dedent`
  filters:
    and:
      - file.inFolder("${FOLDER_PATH}")
      - file.ext == "md"
  formulas:
    meta: file.blockMetadata()
    statuses: file.blockProperty("status")
    isOpen: file.hasBlockProperty("status", "open")
    hasStatus: file.hasBlockProperty("status")
  views:
    - type: table
      name: Blocks\n
`;
const FILTERED_BASE_CONTENT = dedent`
  filters:
    and:
      - file.inFolder("${FOLDER_PATH}")
      - file.hasBlockProperty("status", "archived")
  views:
    - type: table
      name: Archived\n
`;

/**
 * What a phase waits for before it answers.
 */
type Phase = 'edited' | 'off' | 'on' | 'open';

const API_WAIT_IN_MS = 5000;
// Each phase is its own closure, under the transport's 30 s per-eval cap.
const BASE_WAIT_IN_MS = 20_000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Block metadata formula functions', () => {
  afterAll(async () => {
    await evalInObsidian({
      async callback({ app, BASE_PATH: basePath, FILTERED_BASE_PATH: filteredBasePath, FOLDER_PATH: folderPath }) {
        for (const leaf of app.workspace.getLeavesOfType('bases')) {
          const path = (leaf.view as BasesView).file?.path;
          if (path === basePath || path === filteredBasePath) {
            leaf.detach();
          }
        }
        const folder = app.vault.getAbstractFileByPath(folderPath);
        if (folder) {
          await app.fileManager.trashFile(folder);
        }
      },
      input: { BASE_PATH, FILTERED_BASE_PATH, FOLDER_PATH },
      vaultPath: getTemporaryVault().path
    });
    // The vault is shared with every other suite in this project, and the module is off by default.
    await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('evaluates the functions in a base, follows an edit, and answers null while the module is off', async () => {
    const switchOnResult = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOnResult.error).toBeNull();

    const opened = await runPhase('open');
    expect(opened.error).toBeNull();
    expect(opened.rows[ALPHA_PATH]).toEqual({
      hasStatus: 'true',
      isOpen: 'true',
      meta: [
        { blockId: null, heading: 'Tasks', line: 2, status: 'open' },
        { blockId: 'para', heading: null, line: 8, status: ['done', 'archived'] }
      ],
      statuses: ['open', 'done', 'archived']
    });
    expect(opened.rows[BRAVO_PATH]).toEqual({ hasStatus: 'false', isOpen: 'false', meta: [], statuses: [] });
    expect(opened.filteredPaths).toEqual([ALPHA_PATH]);

    const edited = await runPhase('edited');
    expect(edited.error).toBeNull();
    expect(edited.rows[ALPHA_PATH]).toMatchObject({ isOpen: 'false', statuses: ['closed', 'done', 'archived'] });

    const switchOffResult = await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
    expect(switchOffResult.error).toBeNull();
    const off = await runPhase('off');
    expect(off.error).toBeNull();
    expect(off.rows[ALPHA_PATH]).toEqual({ hasStatus: null, isOpen: null, meta: null, statuses: null });

    const switchOnAgainResult = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOnAgainResult.error).toBeNull();
    const on = await runPhase('on');
    expect(on.error).toBeNull();
    expect(on.rows[ALPHA_PATH]).toMatchObject({ hasStatus: 'true', isOpen: 'false' });
  }, SCENARIO_TIMEOUT_IN_MS);
});

/**
 * Runs one phase: the first creates the notes and opens the bases, the edit phase edits the first fence, and every
 * phase then waits for the open bases to answer what it expects.
 *
 * @param phase - The phase.
 * @returns What the bases answered.
 */
async function runPhase(phase: Phase): Promise<BaseAnswer> {
  return evalInObsidian({
    async callback({
      ALPHA_CONTENT: alphaContent,
      ALPHA_PATH: alphaPath,
      API_WAIT_IN_MS: apiWaitMs,
      app,
      BASE_CONTENT: baseContent,
      BASE_PATH: basePath,
      BASE_WAIT_IN_MS: baseWaitMs,
      BRAVO_PATH: bravoPath,
      FILTERED_BASE_CONTENT: filteredBaseContent,
      FILTERED_BASE_PATH: filteredBasePath,
      FOLDER_PATH: folderPath,
      lib: { waitUntil },
      obsidianModule: { ListValue, NullValue, ObjectValue },
      PHASE: currentPhase,
      POLL_IN_MS: pollMs
    }) {
      function describeValue(value: null | Value): unknown {
        if (value === null || value instanceof NullValue) {
          return null;
        }
        if (value instanceof ListValue) {
          return Array.from({ length: value.length() }, (_, index) => describeValue(value.get(index)));
        }
        return value.toString();
      }

      function describeMeta(value: null | Value): unknown {
        if (!(value instanceof ListValue)) {
          return describeValue(value);
        }
        return Array.from({ length: value.length() }, (_, index) => {
          const entry = value.get(index);
          if (!(entry instanceof ObjectValue)) {
            return 'not an object';
          }
          const properties = entry.get('properties');
          return {
            blockId: describeValue(entry.get('blockId')),
            heading: describeValue(entry.get('heading')),
            line: Number(describeValue(entry.get('line'))),
            status: describeValue(properties instanceof ObjectValue ? properties.get('status') : properties)
          };
        });
      }

      function findView(path: string): BasesView | null {
        for (const leaf of app.workspace.getLeavesOfType('bases')) {
          const view = leaf.view as BasesView;
          if (view.file?.path === path) {
            return view;
          }
        }
        return null;
      }

      function readRows(): Record<string, RowAnswer> {
        const rows: Record<string, RowAnswer> = {};
        const controller = findView(basePath)?.controller;
        for (const [file, entry] of controller?.results ?? []) {
          rows[file.path] = {
            hasStatus: readFormula(entry, 'hasStatus', describeValue),
            isOpen: readFormula(entry, 'isOpen', describeValue),
            meta: readFormula(entry, 'meta', describeMeta),
            statuses: readFormula(entry, 'statuses', describeValue)
          };
        }
        return rows;
      }

      function readFormula(entry: BasesEntry, name: string, describer: (value: null | Value) => unknown): unknown {
        try {
          return describer(entry.getValue(`formula.${name}`));
        } catch (error) {
          return `error: ${String(error)}`;
        }
      }

      function readFilteredPaths(): string[] {
        return [...(findView(filteredBasePath)?.controller.results.keys() ?? [])].map((file) => file.path).sort();
      }

      function isExpected(rows: Record<string, RowAnswer>): boolean {
        const alpha = rows[alphaPath];
        switch (currentPhase) {
          case 'edited': {
            return alpha?.isOpen === 'false';
          }
          case 'off': {
            return alpha?.hasStatus === null;
          }
          case 'on': {
            return alpha?.hasStatus === 'true';
          }
          case 'open': {
            return alpha?.isOpen === 'true' && rows[bravoPath] !== undefined && readFilteredPaths().length === 1;
          }
          default: {
            return false;
          }
        }
      }

      try {
        if (currentPhase === 'open') {
          const existingFolder = app.vault.getAbstractFileByPath(folderPath);
          if (existingFolder) {
            await app.fileManager.trashFile(existingFolder);
          }
          await app.vault.createFolder(folderPath);
          await app.vault.create(alphaPath, alphaContent);
          await app.vault.create(bravoPath, 'No fences here.\n');
          // Wait for the module to index the note, so the bases see its answer from their first scan.
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the note to be indexed',
            predicate: () => {
              const alphaFile = app.vault.getFileByPath(alphaPath);
              return !!alphaFile && (app.metadataCache.getFileCache(alphaFile)?.sections?.length ?? 0) > 0;
            },
            timeoutInMilliseconds: apiWaitMs
          });
          for (const [path, content] of [[basePath, baseContent], [filteredBasePath, filteredBaseContent]] as const) {
            const file = await app.vault.create(path, content);
            await app.workspace.getLeaf('tab').openFile(file);
          }
        }

        if (currentPhase !== 'open') {
          // Bases scans only while its view is shown, and the filtered base was opened last, in front of this one.
          const baseLeaf = findView(basePath)?.leaf;
          if (baseLeaf) {
            await app.workspace.revealLeaf(baseLeaf);
          }
        }

        if (currentPhase === 'edited') {
          const alphaFile = app.vault.getFileByPath(alphaPath);
          if (!alphaFile) {
            return { error: 'The note is missing', filteredPaths: [], rows: {} };
          }
          await app.vault.modify(alphaFile, alphaContent.replace('status: open', 'status: closed'));
        }

        try {
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: `the bases to answer the ${currentPhase} phase`,
            predicate: () => isExpected(readRows()),
            timeoutInMilliseconds: baseWaitMs
          });
        } catch (error) {
          return { error: `${String(error)} (rows ${JSON.stringify(readRows())}, filtered ${JSON.stringify(readFilteredPaths())})`, filteredPaths: [], rows: {} };
        }

        return { error: null, filteredPaths: readFilteredPaths(), rows: readRows() };
      } catch (error) {
        return { error: String(error), filteredPaths: [], rows: {} };
      }
    },
    input: {
      ALPHA_CONTENT,
      ALPHA_PATH,
      API_WAIT_IN_MS,
      BASE_CONTENT,
      BASE_PATH,
      BASE_WAIT_IN_MS,
      BRAVO_PATH,
      FILTERED_BASE_CONTENT,
      FILTERED_BASE_PATH,
      FOLDER_PATH,
      PHASE: phase,
      POLL_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}
