/**
 * @file
 *
 * Integration suite for the `Block metadata` module, against a real Obsidian:
 *
 * - Obsidian's half of the contract: a fence right under a heading is a `code` section of its own, after the
 *   `heading` section, and a fence inside a list item is not a section at all, so it is not read.
 * - A fence describes the heading or block above it, two fences in a row share it, and a fence whose YAML fails is
 *   listed with the reason.
 * - A `[[link]]` written as a property value is a link Obsidian counts, through `Code block links`.
 * - A lookup by property and value follows an edit, a rename and a delete.
 * - Switching the module off answers `null`.
 *
 * Named `*.cross-platform.integration.test.ts` so the desktop AND android projects both collect it.
 */

import type { Pos } from 'obsidian';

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
 * The published API, as a consumer compiles against it, narrowed to what this suite calls.
 */
interface AdvancedMetadataCacheApi {
  readonly getBlockMetadata: (path: string) => BlockMetadata[] | null;
  readonly getBlockMetadataSafe: (path: string) => Promise<BlockMetadata[] | null>;
  readonly getBlockMetadataWithProperty: (propertyName: string, value?: string) => BlockMetadataMatch[] | null;
}

interface BlockMetadata {
  readonly error: null | string;
  readonly position: Pos;
  readonly properties: null | Record<string, unknown>;
  readonly target: BlockMetadataTarget | null;
}

interface BlockMetadataMatch {
  readonly blockMetadata: BlockMetadata;
  readonly path: string;
}

/**
 * What one run of the scenario answered.
 */
interface BlockMetadataResult {
  readonly afterEdits: string[];
  readonly beforeEdits: string[];
  readonly blocks: BlockMetadata[];
  readonly error: null | string;
  readonly linkingPaths: string[];
  readonly sectionTypes: string[];
}

interface BlockMetadataTarget {
  readonly blockId: null | string;
  readonly heading: null | string;
  readonly level: null | number;
  readonly type: string;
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

const FOLDER_PATH = 'block-metadata';
const PLAN_PATH = `${FOLDER_PATH}/plan.md`;
const OTHER_PATH = `${FOLDER_PATH}/other.md`;
const RENAMED_PATH = `${FOLDER_PATH}/renamed.md`;
// A name no other suite uses: `canvas-cache` leaves a root `target.md` in the shared vault, and `[[target]]` in `other.md`
// could resolve to it while this note does not exist yet, so `other.md` would link there instead.
const TARGET_PATH = `${FOLDER_PATH}/block-metadata-target.md`;
const PLAN_CONTENT = dedent`
  ---
  kind: plan
  ---
  # Tasks

  \`\`\`advanced-metadata-cache
  status: open
  \`\`\`

  \`\`\`advanced-metadata-cache
  owner: me
  \`\`\`

  A paragraph. ^para

  \`\`\`advanced-metadata-cache
  status: [done, archived]
  \`\`\`

  - item

    \`\`\`advanced-metadata-cache
    status: open
    \`\`\`

  ## Broken

  \`\`\`advanced-metadata-cache
  status: [
  \`\`\`\n
`;
const OTHER_CONTENT = dedent`
  # Other

  \`\`\`advanced-metadata-cache
  status: open
  related: "[[block-metadata-target]]"
  \`\`\`\n
`;

const API_WAIT_IN_MS = 5000;
/*
 * Every wait is for work already in flight, so they are generous, not budgets. Each phase of the scenario is its own
 * closure, because everything one closure awaits shares the transport's 30 s per-eval cap: with the three index waits in
 * one closure they had to stay at 7 s each, which a release preflight running the Android leg on a loaded machine
 * outlasted. One phase now holds at most the API wait and one index wait.
 */
const INDEX_WAIT_IN_MS = 20_000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Block metadata module', () => {
  afterAll(async () => {
    // The vault is shared with every other suite in this project, and the module is off by default.
    await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('reads each fence with the section above it, and follows edits, renames and deletes', async () => {
    const switchOn = await applyPluginSettings({ isBlockMetadataModuleEnabled: true });
    expect(switchOn.error).toBeNull();

    const result = await runScenario();

    expect(result.error).toBeNull();
    // Obsidian's half: the heading and each top-level fence are sections of their own; the fence in the list item is not.
    expect(result.sectionTypes).toEqual(['yaml', 'heading', 'code', 'code', 'paragraph', 'code', 'list', 'heading', 'code']);
    expect(result.blocks.map((block) => block.properties)).toEqual([{ status: 'open' }, { owner: 'me' }, { status: ['done', 'archived'] }, null]);
    expect(result.blocks.map((block) => block.target)).toMatchObject([
      { heading: 'Tasks', level: 1, type: 'heading' },
      { heading: 'Tasks', level: 1, type: 'heading' },
      { blockId: 'para', heading: null, type: 'paragraph' },
      { heading: 'Broken', level: 2, type: 'heading' }
    ]);
    expect(result.blocks[3]?.error).toEqual(expect.any(String));
    expect(result.beforeEdits).toEqual([OTHER_PATH, PLAN_PATH]);
    expect(result.afterEdits).toEqual([RENAMED_PATH]);
    expect(result.linkingPaths).toEqual([OTHER_PATH]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('answers null while the module is off', async () => {
    const switchOff = await applyPluginSettings({ isBlockMetadataModuleEnabled: false });
    expect(switchOff.error).toBeNull();

    const result = await evalInObsidian({
      callback() {
        const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
        const record = (records?.['advanced-metadata-cache'] ?? []).find((candidate) => !candidate.isRevoked);
        return record ? record.api.getBlockMetadataWithProperty('status') : 'no record';
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result).toBeNull();
  }, SCENARIO_TIMEOUT_IN_MS);
});

/**
 * The change made after the first read: an edit plus a rename, or a delete.
 */
type ChangePhase = 'delete' | 'edit';

/**
 * What a change phase answered.
 */
interface ChangePhaseResult {
  readonly error: null | string;
  readonly openPaths: string[];
}

/**
 * What the first phase of the scenario answered.
 */
interface CreatePhaseResult {
  readonly beforeEdits: string[];
  readonly blocks: BlockMetadata[];
  readonly error: null | string;
  readonly linkingPaths: string[];
  readonly sectionTypes: string[];
}

/**
 * Edits the plan and renames the other note, or trashes the renamed note, then waits for the index and reads it.
 *
 * @param phase - Which change to make.
 * @returns The paths of the notes holding `status: open` afterwards, or the error.
 */
async function runChangePhase(phase: ChangePhase): Promise<ChangePhaseResult> {
  return evalInObsidian({
    async callback({
      app,
      FOLDER_PATH: folderPath,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      OTHER_PATH: otherPath,
      PHASE: currentPhase,
      PLAN_CONTENT: planContent,
      PLAN_PATH: planPath,
      POLL_IN_MS: pollMs,
      RENAMED_PATH: renamedPath
    }) {
      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const record = (records?.['advanced-metadata-cache'] ?? []).find((candidate) => !candidate.isRevoked);
      if (!record) {
        return { error: 'No live API record', openPaths: [] };
      }

      const api = record.api;
      function getOpenPaths(): string[] {
        return (api.getBlockMetadataWithProperty('status', 'open') ?? []).map((match) => match.path).filter((path) => path.startsWith(`${folderPath}/`));
      }

      try {
        if (currentPhase === 'edit') {
          const planFile = app.vault.getFileByPath(planPath);
          const otherFile = app.vault.getFileByPath(otherPath);
          if (!planFile || !otherFile) {
            return { error: 'The fixture notes are missing', openPaths: [] };
          }

          await app.vault.modify(planFile, planContent.replace('status: open', 'status: done'));
          await app.fileManager.renameFile(otherFile, renamedPath);
        } else {
          const renamedFile = app.vault.getFileByPath(renamedPath);
          if (!renamedFile) {
            return { error: 'The renamed note is missing', openPaths: [] };
          }

          await app.fileManager.trashFile(renamedFile);
        }

        const expectedOpenPaths = currentPhase === 'edit' ? [renamedPath] : [];
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: `the ${currentPhase} to reach the index`,
          predicate: () => JSON.stringify(getOpenPaths()) === JSON.stringify(expectedOpenPaths),
          timeoutInMilliseconds: indexWaitMs
        });

        return { error: null, openPaths: getOpenPaths() };
      } catch (error) {
        return { error: String(error), openPaths: [] };
      }
    },
    input: {
      FOLDER_PATH,
      INDEX_WAIT_IN_MS,
      OTHER_PATH,
      PHASE: phase,
      PLAN_CONTENT,
      PLAN_PATH,
      POLL_IN_MS,
      RENAMED_PATH
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Creates the fixture notes and reads them once indexed.
 *
 * @returns What Obsidian and the plugin answered.
 */
async function runCreatePhase(): Promise<CreatePhaseResult> {
  return evalInObsidian({
    async callback({
      API_WAIT_IN_MS: apiWaitMs,
      app,
      FOLDER_PATH: folderPath,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      OTHER_CONTENT: otherContent,
      OTHER_PATH: otherPath,
      PLAN_CONTENT: planContent,
      PLAN_PATH: planPath,
      POLL_IN_MS: pollMs,
      TARGET_PATH: targetPath
    }) {
      const empty: CreatePhaseResult = { beforeEdits: [], blocks: [], error: null, linkingPaths: [], sectionTypes: [] };

      const existingFolder = app.vault.getAbstractFileByPath(folderPath);
      if (existingFolder) {
        await app.fileManager.trashFile(existingFolder);
      }

      function readLiveRecord(): null | PluginApiRecord {
        const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
        return (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked) ?? null;
      }

      function getOpenPaths(api: AdvancedMetadataCacheApi): string[] {
        return (api.getBlockMetadataWithProperty('status', 'open') ?? []).map((match) => match.path).filter((path) => path.startsWith(`${folderPath}/`));
      }

      try {
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the plugin to publish its API to the registry',
          predicate: () => readLiveRecord() !== null,
          timeoutInMilliseconds: apiWaitMs
        });

        const record = readLiveRecord();
        if (!record) {
          return { ...empty, error: 'No live API record' };
        }

        const api = record.api;
        await api.getBlockMetadataSafe(planPath);

        await app.vault.createFolder(folderPath);
        const planFile = await app.vault.create(planPath, planContent);
        const targetFile = await app.vault.create(targetPath, 'Target');
        await app.vault.create(otherPath, otherContent);
        function getLinkingPaths(): string[] {
          // Only this suite's notes: the vault is shared, and `block-metadata-panel`'s note links `[[target]]` too.
          return app.metadataCache.getBacklinksForFile(targetFile).keys().filter((path) => path.startsWith(`${folderPath}/`));
        }

        try {
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the new notes to be indexed',
            predicate: () => getOpenPaths(api).length === 2 && (api.getBlockMetadata(planPath) ?? []).length === 4 && getLinkingPaths().length === 1,
            timeoutInMilliseconds: indexWaitMs
          });
        } catch (error) {
          // Say which of the three halves never arrived, so a failure is diagnosable from the report alone.
          const blockCount = String(api.getBlockMetadata(planPath)?.length ?? 'null');
          const state = `open paths ${JSON.stringify(getOpenPaths(api))}, plan blocks ${blockCount}, linking paths ${JSON.stringify(getLinkingPaths())}`;
          return { ...empty, error: `${String(error)} (${state})` };
        }

        const sectionTypes = (app.metadataCache.getFileCache(planFile)?.sections ?? []).map((section) => section.type);
        const blocks = api.getBlockMetadata(planPath) ?? [];
        return { beforeEdits: getOpenPaths(api), blocks, error: null, linkingPaths: getLinkingPaths(), sectionTypes };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      API_WAIT_IN_MS,
      FOLDER_PATH,
      INDEX_WAIT_IN_MS,
      OTHER_CONTENT,
      OTHER_PATH,
      PLAN_CONTENT,
      PLAN_PATH,
      POLL_IN_MS,
      TARGET_PATH
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Creates the fixture notes, reads them, edits, renames and deletes, and reads again, one closure per phase.
 *
 * @returns What Obsidian and the plugin answered.
 */
async function runScenario(): Promise<BlockMetadataResult> {
  const created = await runCreatePhase();
  if (created.error !== null) {
    return { ...created, afterEdits: [] };
  }

  const edited = await runChangePhase('edit');
  if (edited.error !== null) {
    return { ...created, afterEdits: [], error: edited.error };
  }

  const deleted = await runChangePhase('delete');
  return deleted.error === null ? { ...created, afterEdits: edited.openPaths } : { ...created, afterEdits: edited.openPaths, error: deleted.error };
}
