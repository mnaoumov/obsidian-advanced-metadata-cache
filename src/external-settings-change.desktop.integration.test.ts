/**
 * @file
 *
 * A `data.json` changed outside Obsidian, the way Obsidian Sync or another sync tool brings the settings of another
 * device, takes effect without a reload of the plugin: a module switched on there starts here, and one switched off
 * there stops here.
 *
 * Desktop only, because the file is written by the test process itself. A write through Obsidian's own adapter would
 * not prove that a change made outside the app is noticed, and an Android device's files are out of this process's reach.
 */

import {
  readFile,
  writeFile
} from 'node:fs/promises';
import { join } from 'node:path';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginApiRegistryHolder } from '../scripts/helpers/plugin-api-registry.ts';

import { applyPluginSettings } from '../scripts/helpers/names-module.ts';

const PLUGIN_ID = 'advanced-metadata-cache';
const NOTE_PATH = 'external-settings-change.md';
const TAG = 'external-settings-change';
const ANSWER_TIMEOUT_IN_MILLISECONDS = 20_000;
const TEST_TIMEOUT_IN_MILLISECONDS = 120_000;

describe('data.json changed outside Obsidian', () => {
  afterAll(async () => {
    // The vault is shared with every other suite in this project, and the module is off by default.
    await applyPluginSettings({ isTagsModuleEnabled: false });
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should switch a module on and off without a reload', async () => {
    const switchOff = await applyPluginSettings({ isTagsModuleEnabled: false });
    expect(switchOff.error).toBeNull();
    await createNote();
    expect(await waitForTaggedPaths(null)).toBeNull();

    await writeSettingOutsideObsidian(true);
    expect(await waitForTaggedPaths([NOTE_PATH])).toEqual([NOTE_PATH]);

    await writeSettingOutsideObsidian(false);
    expect(await waitForTaggedPaths(null)).toBeNull();
  }, TEST_TIMEOUT_IN_MILLISECONDS);
});

async function createNote(): Promise<void> {
  await evalInObsidian({
    async callback({ app, NOTE_PATH: notePath, TAG: tag }) {
      await app.vault.create(notePath, `#${tag}\n`);
    },
    input: { NOTE_PATH, TAG },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Waits until the tag query answers as expected, and gives the last answer either way, so a failure shows what it was.
 *
 * @param expectedPaths - The expected answer, `null` for a module that is off.
 * @returns The last answer.
 */
async function waitForTaggedPaths(expectedPaths: null | string[]): Promise<null | string[]> {
  return evalInObsidian({
    async callback({ EXPECTED_PATHS: expected, lib: { waitUntil }, PLUGIN_ID: pluginId, TAG: tag, TIMEOUT: timeoutInMilliseconds }) {
      function getPaths(): null | string[] {
        const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
        const record = (records?.[pluginId] ?? []).find((candidate) => !candidate.isRevoked);
        if (!record) {
          throw new Error('The plugin publishes no API.');
        }
        return record.api.getPathsWithTag(tag);
      }

      try {
        await waitUntil({ predicate: () => JSON.stringify(getPaths()) === JSON.stringify(expected), timeoutInMilliseconds });
      } catch (error) {
        console.warn('The tag query never gave the expected answer.', error);
      }
      return getPaths();
    },
    input: { EXPECTED_PATHS: expectedPaths, PLUGIN_ID, TAG, TIMEOUT: ANSWER_TIMEOUT_IN_MILLISECONDS },
    vaultPath: getTemporaryVault().path
  });
}

async function writeSettingOutsideObsidian(isTagsModuleEnabled: boolean): Promise<void> {
  const dataPath = join(getTemporaryVault().path, '.obsidian', 'plugins', PLUGIN_ID, 'data.json');
  const data = JSON.parse(await readFile(dataPath, 'utf-8')) as object;
  await writeFile(dataPath, JSON.stringify({ ...data, isTagsModuleEnabled }, null, 2));
}
