/**
 * @file
 *
 * Notes opened, edited, deleted and created again while the saved heading times are still being read, in a real
 * Obsidian. On a store of 35,000 notes that read takes 1 to 2 s, and everything that happens in it is worth the same as
 * what happens later: a tracked note keeps its history, and a new note at an old path gets none. A note removed while the
 * module is off stands for one that sync has yet to deliver: its history is saved, and nobody saw it deleted.
 *
 * The read is held until the vault events have arrived, so the suite does not depend on how fast the machine is. An
 * opened note whose text did not change is never recorded, so the suite waits only for the notes that are.
 *
 * Then the same store fails to be read once, a note is edited and a save is asked for, which opens the store afresh.
 */
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsEditor } from '../../../scripts/helpers/names-module.ts';
import type { IndexStorage } from '../../persistence/index-storage.ts';
import type { NoteHeadingTimes } from './heading-times-index.ts';

import { applyPluginSettings } from '../../../scripts/helpers/names-module.ts';

interface HeadingApiPersistence {
  readonly headingTimesIndex: HeadingIndexState;
}

interface HeadingIndexState {
  readonly get: (path: string) => NoteHeadingTimes | null;
  readonly hasLoadFailed: boolean;
  readonly isDirty: boolean;
  readonly load: () => Promise<void>;
  readonly record: (params: RecordedParse) => void;
  readonly save: () => Promise<void>;
  readonly storage: IndexStorage;
}

interface HeadingsPlugin {
  readonly pluginApi: HeadingApiPersistence;
  readonly pluginSettingsComponent: PluginSettingsEditor;
}

/**
 * Each note's headings with their times, by the note's path.
 */
type NoteTimes = Record<string, null | readonly Times[]>;

interface NoteTimesResult {
  readonly error: null | string;
  readonly times: NoteTimes;
}

interface RecordedParse {
  readonly path: string;
}

interface Times {
  readonly created: null | number;
  readonly modified: null | number;
  readonly text: string;
}

const EDITED_PATH = 'heading-load-edited.md';
const LATE_PATH = 'heading-load-late.md';
const OPENED_PATH = 'heading-load-opened.md';
const RECREATED_PATH = 'heading-load-recreated.md';
const NOTE_PATHS = [EDITED_PATH, LATE_PATH, OPENED_PATH, RECREATED_PATH];
const WRITTEN_PATHS = [EDITED_PATH, LATE_PATH, RECREATED_PATH];
const NOTE_CONTENT = '# Alpha\nalpha body\n\n# Beta\nbeta body\n';
const POLL_IN_MS = 50;
// One save waits out the 5 s debounce; the rest is slack for a loaded machine.
const WAIT_IN_MS = 12_000;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Headings module while its saved times load', () => {
  let after: NoteTimes = {};
  let before: NoteTimes = {};
  let saved: NoteTimes = {};
  let savedAfterFailure: NoteTimes = {};

  beforeAll(async () => {
    await switchModule(true);
    await createNotes();
    before = await readTimesOnceSaved();
    await switchModule(false);
    await deleteNotes([LATE_PATH]);
    after = await changeNotesDuringLoad();
    saved = await readTimesOnceSaved();
    await switchModule(false);
    await editNoteAfterFailedLoad();
    savedAfterFailure = await readTimesOnceSaved();
  }, SCENARIO_TIMEOUT_IN_MS);

  afterAll(async () => {
    // The vault is shared with every other suite in this project, and the module is off by default.
    await switchModule(false);
    await deleteNotes(NOTE_PATHS);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('starts from notes whose headings all have times', () => {
    for (const path of NOTE_PATHS) {
      expect(before[path]).toEqual([
        { created: expect.any(Number) as number, modified: expect.any(Number) as number, text: 'Alpha' },
        { created: expect.any(Number) as number, modified: expect.any(Number) as number, text: 'Beta' }
      ]);
    }
  });

  it('keeps the times of a note opened meanwhile, in memory and in the storage', () => {
    expect(after[OPENED_PATH]).toEqual(before[OPENED_PATH]);
    expect(saved[OPENED_PATH]).toEqual(before[OPENED_PATH]);
  });

  it('keeps the created times of a note edited meanwhile, and stamps only the edited heading as modified', () => {
    const [alphaBefore, betaBefore] = before[EDITED_PATH] ?? [];
    const [alpha, beta] = after[EDITED_PATH] ?? [];

    expect(alpha?.created).toBe(alphaBefore?.created);
    expect(alpha?.modified).toBeGreaterThan(alphaBefore?.modified ?? Infinity);
    expect(beta).toEqual(betaBefore);
    expect(saved[EDITED_PATH]).toEqual(after[EDITED_PATH]);
  });

  it('resumes the times of a note delivered meanwhile, whose history was there before it', () => {
    expect(after[LATE_PATH]).toEqual(before[LATE_PATH]);
    expect(saved[LATE_PATH]).toEqual(before[LATE_PATH]);
  });

  it('gives a note created anew at the path of a deleted one none of the old times', () => {
    const [alphaBefore] = before[RECREATED_PATH] ?? [];
    const [alpha] = after[RECREATED_PATH] ?? [];

    expect(alpha?.created).toBeGreaterThan(alphaBefore?.created ?? Infinity);
    expect(saved[RECREATED_PATH]).toEqual(after[RECREATED_PATH]);
  });

  it('keeps the saved times of a note edited after the saved index could not be read', () => {
    const [alphaBefore, betaBefore] = saved[EDITED_PATH] ?? [];
    const [alpha, beta] = savedAfterFailure[EDITED_PATH] ?? [];

    expect(alpha).toEqual(alphaBefore);
    expect(beta?.created).toBe(betaBefore?.created);
    expect(beta?.modified).toBeGreaterThan(betaBefore?.modified ?? Infinity);
    expect(savedAfterFailure[OPENED_PATH]).toEqual(saved[OPENED_PATH]);
  });
});

/**
 * Switches the module on with the read of its saved times held, opens, edits and re-creates the notes, and lets the read
 * end only once the parse of every note written has reached the index.
 *
 * @returns The times the index holds once it is loaded.
 */
async function changeNotesDuringLoad(): Promise<NoteTimes> {
  const result = await evalInObsidian({
    async callback({
      app,
      EDITED_PATH: editedPath,
      LATE_PATH: latePath,
      lib: { waitUntil },
      NOTE_CONTENT: noteContent,
      NOTE_PATHS: notePaths,
      OPENED_PATH: openedPath,
      POLL_IN_MS: pollMs,
      RECREATED_PATH: recreatedPath,
      WAIT_IN_MS: waitMs,
      WRITTEN_PATHS: writtenPaths
    }): Promise<NoteTimesResult> {
      const plugin = app.plugins.getPlugin('advanced-metadata-cache') as HeadingsPlugin | null;
      const openedFile = app.vault.getFileByPath(openedPath);
      const editedFile = app.vault.getFileByPath(editedPath);
      const recreatedFile = app.vault.getFileByPath(recreatedPath);

      if (!plugin || !openedFile || !editedFile || !recreatedFile) {
        return { error: 'The plugin or a note is missing', times: {} };
      }

      const index = plugin.pluginApi.headingTimesIndex;
      const { load, record, storage } = index;
      const { readNotes } = storage;
      const leaf = app.workspace.getLeaf(true);
      const recordedPaths = new Set<string>();
      let isReading = false;
      const loadPromises: Promise<void>[] = [];
      let releaseRead: (() => void) | null = null;
      const readGate = new Promise<void>((resolve) => {
        releaseRead = resolve;
      });

      // Own properties over the methods of the prototype, so deleting them restores the methods.
      Reflect.set(storage, 'readNotes', async () => {
        const notes = await readNotes?.call(storage);
        isReading = true;
        await readGate;
        return notes;
      });
      Reflect.set(index, 'load', async () => {
        const loadPromise = load.call(index);
        loadPromises.push(loadPromise);
        await loadPromise;
      });
      Reflect.set(index, 'record', (params: RecordedParse) => {
        recordedPaths.add(params.path);
        record.call(index, params);
      });

      try {
        const switchPromise = plugin.pluginSettingsComponent.editAndSave((settings) => {
          Object.assign(settings, { isHeadingsModuleEnabled: true });
        });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the saved heading times to be read',
          predicate: () => isReading,
          timeoutInMilliseconds: waitMs
        });
        await leaf.openFile(openedFile);
        await app.vault.modify(editedFile, '# Alpha\nalpha body, edited\n\n# Beta\nbeta body\n');
        await app.vault.delete(recreatedFile);
        await app.vault.create(recreatedPath, '# Alpha\nalpha body\n');
        await app.vault.create(latePath, noteContent);
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'every parse to reach the heading index',
          predicate: () => writtenPaths.every((path) => recordedPaths.has(path)),
          timeoutInMilliseconds: waitMs
        });
        (releaseRead as (() => void) | null)?.();
        await switchPromise;
        await Promise.all(loadPromises);
        return {
          error: null,
          times: Object.fromEntries(notePaths.map((path) => [
            path,
            index.get(path)?.headings.map((heading) => ({ created: heading.created, modified: heading.modified, text: heading.text })) ?? null
          ]))
        };
      } catch (error) {
        return { error: String(error), times: {} };
      } finally {
        (releaseRead as (() => void) | null)?.();
        Reflect.deleteProperty(storage, 'readNotes');
        Reflect.deleteProperty(index, 'load');
        Reflect.deleteProperty(index, 'record');
        leaf.detach();
      }
    },
    input: { EDITED_PATH, LATE_PATH, NOTE_CONTENT, NOTE_PATHS, OPENED_PATH, POLL_IN_MS, RECREATED_PATH, WAIT_IN_MS, WRITTEN_PATHS },
    vaultPath: getTemporaryVault().path
  });
  expect(result.error).toBeNull();
  return result.times;
}

async function createNotes(): Promise<void> {
  await evalInObsidian({
    async callback({ app, NOTE_CONTENT: noteContent, NOTE_PATHS: notePaths }) {
      for (const path of notePaths) {
        await app.vault.create(path, noteContent);
      }
    },
    input: { NOTE_CONTENT, NOTE_PATHS },
    vaultPath: getTemporaryVault().path
  });
}

async function deleteNotes(paths: readonly string[]): Promise<void> {
  await evalInObsidian({
    async callback({ app, paths: notePaths }) {
      for (const path of notePaths) {
        const file = app.vault.getFileByPath(path);
        if (file) {
          await app.vault.delete(file);
        }
      }
    },
    input: { paths },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Switches the module on with the first read of its saved times failing, edits a note, asks for a save, and then gives the
 * window focus, which is one of the occasions the module reads them again at.
 */
async function editNoteAfterFailedLoad(): Promise<void> {
  const failure = await evalInObsidian({
    async callback({ app, EDITED_PATH: editedPath, lib: { waitUntil }, POLL_IN_MS: pollMs, WAIT_IN_MS: waitMs }): Promise<null | string> {
      const plugin = app.plugins.getPlugin('advanced-metadata-cache') as HeadingsPlugin | null;
      const editedFile = app.vault.getFileByPath(editedPath);

      if (!plugin || !editedFile) {
        return 'The plugin or the note is missing';
      }

      const index = plugin.pluginApi.headingTimesIndex;
      const { record, storage } = index;
      let isRecorded = false;
      // Own properties over the methods of the prototype, so deleting them restores the methods.
      Reflect.set(storage, 'readNotes', () => Promise.reject(new Error('The suite fails this read on purpose')));
      Reflect.set(index, 'record', (params: RecordedParse) => {
        isRecorded ||= params.path === editedPath;
        record.call(index, params);
      });

      try {
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          Object.assign(settings, { isHeadingsModuleEnabled: true });
        });
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the read of the saved heading times to fail',
          predicate: () => index.hasLoadFailed,
          timeoutInMilliseconds: waitMs
        });
        Reflect.deleteProperty(storage, 'readNotes');
        await app.vault.modify(editedFile, '# Alpha\nalpha body, edited\n\n# Beta\nbeta body, edited\n');
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the parse of the edited note to reach the heading index',
          predicate: () => isRecorded,
          timeoutInMilliseconds: waitMs
        });
        await index.save();
        window.dispatchEvent(new Event('focus'));
        return null;
      } catch (error) {
        return String(error);
      } finally {
        Reflect.deleteProperty(storage, 'readNotes');
        Reflect.deleteProperty(index, 'record');
      }
    },
    input: { EDITED_PATH, POLL_IN_MS, WAIT_IN_MS },
    vaultPath: getTemporaryVault().path
  });
  expect(failure).toBeNull();
}

/**
 * Waits until every note is tracked and saved, then reads their times out of the storage.
 *
 * @returns The times the storage holds.
 */
async function readTimesOnceSaved(): Promise<NoteTimes> {
  const result = await evalInObsidian({
    async callback({ app, lib: { waitUntil }, NOTE_PATHS: notePaths, POLL_IN_MS: pollMs, WAIT_IN_MS: waitMs }): Promise<NoteTimesResult> {
      const plugin = app.plugins.getPlugin('advanced-metadata-cache') as HeadingsPlugin | null;

      if (!plugin) {
        return { error: 'Plugin not loaded', times: {} };
      }

      const index = plugin.pluginApi.headingTimesIndex;

      try {
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the heading times of every note to be saved',
          predicate: () => !index.isDirty && notePaths.every((path) => (index.get(path)?.headings.length ?? 0) > 0),
          timeoutInMilliseconds: waitMs
        });
        const notes = await index.storage.readNotes?.();
        return {
          error: null,
          times: Object.fromEntries(notePaths.map((path) => [
            path,
            notes?.get(path)?.headings.map((heading) => ({ created: heading.created, modified: heading.modified, text: heading.text })) ?? null
          ]))
        };
      } catch (error) {
        return { error: String(error), times: {} };
      }
    },
    input: { NOTE_PATHS, POLL_IN_MS, WAIT_IN_MS },
    vaultPath: getTemporaryVault().path
  });
  expect(result.error).toBeNull();
  return result.times;
}

async function switchModule(isEnabled: boolean): Promise<void> {
  const result = await applyPluginSettings({ isHeadingsModuleEnabled: isEnabled });
  expect(result.error).toBeNull();
}
