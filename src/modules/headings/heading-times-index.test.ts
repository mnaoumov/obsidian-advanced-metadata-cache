import type { App as AppOriginal } from 'obsidian';

import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { IndexStorage } from '../../persistence/index-storage.ts';
import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingSnapshot } from './heading-snapshot.ts';
import type { HeadingTimesRecord } from './heading-times-index.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import { assignHeadingIds } from './heading-ids.ts';
import {
  advanceHeadingTimes,
  canSetCreatedTime,
  getTotalSpent,
  HeadingTimesIndex,
  LOCAL_DEVICE_ID,
  mergeHeadingNotes,
  parsePersistedHeadingTimes,
  SEEN_RESOLUTION_IN_MILLISECONDS,
  SPENT_RESOLUTION_IN_MILLISECONDS
} from './heading-times-index.ts';

interface StoredHeadingTimes {
  readonly notes: Record<string, unknown>;
}

const DATA_FILE_PATH = 'heading-times.json';
// One more than the index keeps the created times of.
const RETIRED_HEADING_COUNT = 1001;

describe('advanceHeadingTimes', () => {
  it('should start a note not tracked before with no times at all', () => {
    expect(advanceHeadingTimes({ previous: null, snapshots: [snapshot('A')], time: 5 })).toEqual([
      { ...snapshot('A'), created: null, id: firstId('A'), modified: null, seen: null }
    ]);
  });

  it('should stamp a heading that continues nothing as created and modified now', () => {
    expect(advanceHeadingTimes({ previous: [], snapshots: [snapshot('A')], time: 5 })).toEqual([
      { ...snapshot('A'), created: 5, id: firstId('A'), modified: 5, seen: null }
    ]);
  });

  it('should carry the times of a continued heading over, and stamp it modified only when its section changed', () => {
    const previous = [record('A', { created: 1, modified: 2, seen: 3 }), record('B', { created: 1, modified: 2, seen: 3 })];
    const snapshots = [snapshot('A'), snapshot('B', 'changed')];

    expect(advanceHeadingTimes({ previous, snapshots, time: 9 })).toEqual([
      { ...snapshot('A'), created: 1, id: 'id-a', modified: 2, seen: 3 },
      { ...snapshot('B', 'changed'), created: 1, id: 'id-b', modified: 9, seen: 3 }
    ]);
  });

  describe('in-note anchors', () => {
    it('should pair a heading with the record of its anchor before matching by text', () => {
      const previous = [{ ...record('A', { created: 1, modified: 1, seen: null }), id: 'first' }, { ...record('A', { created: 2, modified: 2, seen: null }), id: 'second', line: 2 }];
      const next = advanceHeadingTimes({ anchorIds: ['second', 'first'], previous, snapshots: [snapshot('A'), snapshot('A', '', 2)], time: 9 });

      expect(next.map((heading) => [heading.id, heading.created])).toEqual([['second', 2], ['first', 1]]);
    });

    it('should take the anchor as the id of a note seen for the first time, with its written created time', () => {
      const next = advanceHeadingTimes({ anchoredCreated: new Map([['charlie-delta', 7]]), anchorIds: ['charlie-delta'], previous: null, snapshots: [snapshot('A')], time: 9 });

      expect(next).toEqual([{ ...snapshot('A'), created: 7, id: 'charlie-delta', modified: null, seen: null }]);
    });

    it('should let a written created time win over the recorded one', () => {
      const previous = [record('A', { created: 1, modified: 1, seen: null })];
      const next = advanceHeadingTimes({ anchoredCreated: new Map([['id-a', 3]]), anchorIds: ['id-a'], previous, snapshots: [snapshot('A')], time: 9 });

      expect(next[0]?.created).toBe(3);
    });

    it('should carry the created time of a section moved in with its anchor', () => {
      const next = advanceHeadingTimes({ anchorIds: ['moved-in'], carriedCreated: new Map([['moved-in', 4]]), previous: [], snapshots: [snapshot('A')], time: 9 });

      expect(next[0]).toMatchObject({ created: 4, id: 'moved-in', modified: 9 });
    });

    it('should not hand an id taken by an anchor to another heading', () => {
      const previous = [record('A', { created: 1, modified: 1, seen: null })];
      const next = advanceHeadingTimes({ anchorIds: [null, 'id-a'], previous, snapshots: [snapshot('A'), snapshot('B', '', 2)], time: 9 });

      expect(next[1]?.id).toBe('id-a');
      expect(next[0]?.id).not.toBe('id-a');
    });
  });

  describe('heading ids', () => {
    it('should give the headings of a first parse distinct ids, also two of the same text', () => {
      const records = advanceHeadingTimes({ previous: null, snapshots: [snapshot('A'), snapshot('A', '', 2), snapshot('B', '', 4)], time: 5 });
      const ids = records.map((heading) => heading.id);

      expect(new Set(ids).size).toBe(3);
      for (const id of ids) {
        expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)+$/);
      }
    });

    it('should give the same note the same first ids on every device', () => {
      const snapshots = [snapshot('A'), snapshot('A', '', 2)];
      expect(advanceHeadingTimes({ previous: null, snapshots, time: 5 }).map((heading) => heading.id))
        .toEqual(advanceHeadingTimes({ previous: null, snapshots, time: 6 }).map((heading) => heading.id));
    });

    it('should keep the id of a renamed heading', () => {
      const previous = [{ ...snapshot('A'), bodyHash: 'body', created: 1, id: 'kept-id', modified: 1, seen: null }];
      const renamed = advanceHeadingTimes({ previous, snapshots: [{ ...snapshot('Renamed'), bodyHash: 'body' }], time: 9 });

      expect(renamed[0]?.id).toBe('kept-id');
    });

    it('should keep the ids of two same-text headings apart across a parse', () => {
      const previous = [record('A', { created: 1, modified: 1, seen: null }), { ...record('A', { created: 2, modified: 2, seen: null }), id: 'second', line: 2 }];
      const next = advanceHeadingTimes({ previous, snapshots: [snapshot('A'), snapshot('A', '', 2)], time: 9 });

      expect(next.map((heading) => heading.id)).toEqual(['id-a', 'second']);
    });

    it('should keep the id of a heading whose created time was set by hand', () => {
      const previous = [{ ...record('A', { created: 42, modified: 1, seen: null }), id: 'hand-set' }];
      const next = advanceHeadingTimes({ previous, snapshots: [snapshot('A')], time: 9 });

      expect(next[0]).toMatchObject({ created: 42, id: 'hand-set' });
    });

    it('should never give a new heading an id a continued heading holds', () => {
      const takenId = firstId('New');
      const previous = [{ ...record('Old', { created: 1, modified: 1, seen: null }), id: takenId }];
      const next = advanceHeadingTimes({ previous, snapshots: [snapshot('Old'), snapshot('New', '', 2)], time: 9 });

      expect(next[0]?.id).toBe(takenId);
      expect(next[1]?.id).not.toBe(takenId);
    });

    it('should give a record saved without an id the same derived id on every read', () => {
      const legacy = { ...snapshot('A'), created: 1, modified: 1, seen: null };
      const json = JSON.stringify({ notes: { 'A.md': { headings: [legacy, { ...legacy, line: 2 }], mtime: 1 } }, version: 1 });

      const first = parsePersistedHeadingTimes(json)?.notes['A.md']?.headings.map((heading) => heading.id);
      expect(first).toEqual(assignHeadingIds([{ text: 'A' }, { text: 'A' }]));
      expect(parsePersistedHeadingTimes(json)?.notes['A.md']?.headings.map((heading) => heading.id)).toEqual(first);
    });

    it('should drop a saved heading whose id is not a block id', () => {
      const json = JSON.stringify({ notes: { 'A.md': { headings: [{ ...record('A', { created: 1, modified: 1, seen: null }), id: 'Not An Id' }], mtime: 1 } }, version: 1 });

      expect(parsePersistedHeadingTimes(json)?.notes).toEqual({});
    });

    it('should keep this device\'s ids when merging another device\'s observation', () => {
      const current = { headings: [record('A', { created: 5, modified: 5, seen: null })], mtime: 1 };
      const observed = { headings: [{ ...record('A', { created: 1, modified: 9, seen: null }), id: 'other-device' }], mtime: 1 };

      expect(mergeHeadingNotes(current, observed).headings[0]).toMatchObject({ created: 1, id: 'id-a', modified: 9 });
    });

    it('should keep whichever device\'s time is known where the other has none', () => {
      const current = { headings: [record('A', { created: null, modified: 7, seen: null })], mtime: 1 };
      const observed = { headings: [record('A', { created: 3, modified: null, seen: 5 })], mtime: 1 };

      expect(mergeHeadingNotes(current, observed).headings[0]).toMatchObject({ created: 3, modified: 7, seen: 5 });
    });

    it('should keep each device\'s largest time spent, so no device\'s time is lost or counted twice', () => {
      const times = { created: 1, modified: 1, seen: null };
      const current = { headings: [{ ...record('A', times), spent: { one: 5, two: 9 } }, record('B', times), { ...record('C', times), spent: { one: 2 } }], mtime: 1 };
      const observed = { headings: [{ ...record('A', times), spent: { three: 4, two: 7 } }, { ...record('B', times), spent: { two: 3 } }, record('C', times)], mtime: 1 };

      const merged = mergeHeadingNotes(current, observed).headings;

      expect(merged.map((heading) => heading.spent)).toEqual([{ one: 5, three: 4, two: 9 }, { two: 3 }, { one: 2 }]);
      expect(mergeHeadingNotes(observed, current).headings.map((heading) => heading.spent)).toEqual(merged.map((heading) => heading.spent));
    });

    it('should keep no time spent where neither device has any', () => {
      const times = { created: 1, modified: 1, seen: null };

      expect(mergeHeadingNotes({ headings: [record('A', times)], mtime: 1 }, { headings: [record('A', times)], mtime: 1 }).headings[0]).not.toHaveProperty('spent');
    });
  });
});

describe('HeadingTimesIndex', () => {
  let app: App;
  let index: HeadingTimesIndex;
  let settings: PluginSettings;

  beforeEach(() => {
    app = App.createConfigured__();
    settings = new PluginSettings();
    settings.isHeadingsModuleEnabled = true;
    index = new HeadingTimesIndex({
      app: castTo<AppOriginal>(app),
      getDataFilePath: (): string => DATA_FILE_PATH,
      pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings })
    });
  });

  it('should answer a tracked note from its records', () => {
    const file = app.vault.createSync__('Alpha.md', '# A\n');
    index.record({ mtime: 1, path: 'Alpha.md', snapshots: [snapshot('A')], time: 1 });

    expect(index.getHeadingTimes(castTo<never>(file))).toEqual([
      { created: null, heading: 'A', level: 1, line: 0, modified: null, seen: null, spent: 0 }
    ]);
  });

  it('should carry the created time of an anchored section cut from one note and pasted into another', () => {
    index.trackCreated('Source.md', 0);
    index.record({ mtime: 1, path: 'Source.md', snapshots: [snapshot('A')], time: 3 });
    const id = index.get('Source.md')?.headings[0]?.id ?? '';
    index.record({ mtime: 2, path: 'Source.md', snapshots: [], time: 4 });
    index.trackCreated('Target.md', 0);
    index.record({ anchorIds: [id], mtime: 5, path: 'Target.md', snapshots: [snapshot('A')], time: 5 });

    expect(index.get('Target.md')?.headings[0]).toMatchObject({ created: 3, id, modified: 5 });
  });

  it('should forget the created time of the oldest heading that left a note once more than it keeps have left', () => {
    const snapshots = Array.from({ length: RETIRED_HEADING_COUNT }, (_value, line) => snapshot(`Heading ${String(line)}`, '', line));
    index.trackCreated('Source.md', 0);
    index.record({ mtime: 1, path: 'Source.md', snapshots, time: 3 });
    const ids = index.get('Source.md')?.headings.map((heading) => heading.id) ?? [];
    index.delete('Source.md');
    index.trackCreated('Target.md', 0);
    index.record({
      anchorIds: [ids[0] ?? null, ids.at(-1) ?? null],
      mtime: 5,
      path: 'Target.md',
      snapshots: [snapshot('Heading 0'), snapshot('Last', '', 1)],
      time: 5
    });

    expect(index.get('Target.md')?.headings.map((heading) => heading.created)).toEqual([5, 3]);
  });

  it('should keep no created time for a heading that left its note before one was known', () => {
    index.record({ mtime: 1, path: 'Source.md', snapshots: [snapshot('A')], time: 3 });
    const id = index.get('Source.md')?.headings[0]?.id ?? null;
    index.delete('Source.md');
    index.trackCreated('Target.md', 0);
    index.record({ anchorIds: [id], mtime: 5, path: 'Target.md', snapshots: [snapshot('A')], time: 5 });

    expect(index.get('Target.md')?.headings[0]).toMatchObject({ created: 5, id });
  });

  it('should answer the times with each heading\'s id, and a null id for a note it does not track', () => {
    const tracked = app.vault.createSync__('Alpha.md', '# A\n');
    const untracked = app.vault.createSync__('Beta.md', '# B\n');
    index.record({ mtime: 1, path: 'Alpha.md', snapshots: [snapshot('A')], time: 1 });

    expect(index.getHeadingTimesWithIds(castTo<never>(tracked)).map((heading) => heading.id)).toEqual([index.get('Alpha.md')?.headings[0]?.id]);
    expect(index.getHeadingTimesWithIds(castTo<never>(untracked))).toEqual([
      { created: null, heading: 'B', id: null, level: 1, line: 0, modified: null, seen: null, spent: 0 }
    ]);
  });

  describe('synchronize from a storage read whole', () => {
    it('should merge tracked notes, adopt saved ones, and drop saved notes the storage no longer holds', async () => {
      index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
      index.record({ mtime: 1, path: 'Gone.md', snapshots: [snapshot('Gone')], time: 1 });
      index.record({ mtime: 1, path: 'Deleted.md', snapshots: [snapshot('Deleted')], time: 1 });
      await index.save();
      const stored = JSON.parse(await app.vault.adapter.read(DATA_FILE_PATH)) as StoredHeadingTimes;
      index.delete('Deleted.md');
      index.record({ mtime: 1, path: 'Unsaved.md', snapshots: [snapshot('Unsaved')], time: 1 });
      const a = index.get('A.md');
      await app.vault.adapter.write(
        DATA_FILE_PATH,
        JSON.stringify({
          notes: {
            'A.md': { ...a, headings: a?.headings.map((heading) => ({ ...heading, created: 5, modified: 9 })) },
            'Arrived.md': { headings: [{ ...snapshot('Arrived'), created: 1, id: 'alpha-alpha', modified: 1, seen: 1 }], mtime: 1 },
            'Deleted.md': stored.notes['Deleted.md']
          },
          version: 1
        })
      );

      await index.synchronize();

      expect(index.getPaths().sort()).toEqual(['A.md', 'Arrived.md', 'Unsaved.md']);
      expect(index.get('A.md')?.headings[0]).toMatchObject({ created: 5, modified: 9 });
    });

    it('should change nothing when the storage holds a file it cannot read', async () => {
      index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
      await index.save();
      await app.vault.adapter.write(DATA_FILE_PATH, '{');

      await index.synchronize();

      expect(index.getPaths()).toEqual(['A.md']);
    });
  });

  it('should answer an untracked note with its current headings and no times', () => {
    const file = app.vault.createSync__('Alpha.md', '# A\n## B\n');

    expect(index.getHeadingTimes(castTo<never>(file))).toEqual([
      { created: null, heading: 'A', level: 1, line: 0, modified: null, seen: null, spent: 0 },
      { created: null, heading: 'B', level: 2, line: 1, modified: null, seen: null, spent: 0 }
    ]);
  });

  it('should answer nothing for an untracked note without a cache', () => {
    const file = app.vault.createSync__('Alpha.txt', 'text');

    expect(index.getHeadingTimes(castTo<never>(file))).toEqual([]);
  });

  it('should answer nothing while the module is off', () => {
    const file = app.vault.createSync__('Alpha.md', '# A\n');
    settings.isHeadingsModuleEnabled = false;

    expect(index.getHeadingTimes(castTo<never>(file))).toEqual([]);
  });

  it('should become dirty on a change and clean on a save, and save what it held', async () => {
    expect(index.isDirty).toBe(false);
    index.record({ mtime: 1, path: 'Alpha.md', snapshots: [snapshot('A')], time: 1 });
    expect(index.isDirty).toBe(true);

    const savePromise = index.save();
    index.clear();
    await savePromise;

    expect(index.isDirty).toBe(false);
    await index.load();
    expect(index.get('Alpha.md')?.headings.map((heading) => heading.text)).toEqual(['A']);
  });

  it('should load an empty index when there is no file', async () => {
    index.record({ mtime: 1, path: 'Alpha.md', snapshots: [], time: 1 });
    await index.load();

    expect(index.getPaths()).toEqual([]);
  });

  it.each([
    ['not JSON', '{'],
    ['another version', JSON.stringify({ notes: {}, version: 2 })],
    ['notes that are not an object', JSON.stringify({ notes: null, version: 1 })],
    ['a bare value', '5']
  ])('should load an empty index from a file holding %s', async (_name, json) => {
    await app.vault.adapter.write(DATA_FILE_PATH, json);
    await index.load();

    expect(index.getPaths()).toEqual([]);
  });

  it('should keep a note recorded while the load is in flight over the saved one', async () => {
    const saved = { headings: [record('Saved', { created: 1, modified: null, seen: null })], mtime: 1 };
    await app.vault.adapter.write(DATA_FILE_PATH, JSON.stringify({ notes: { 'Alpha.md': saved, 'Beta.md': saved }, version: 1 }));

    const loadPromise = index.load();
    index.record({ mtime: 2, path: 'Alpha.md', snapshots: [snapshot('Live')], time: 2 });
    await loadPromise;

    expect(index.get('Alpha.md')?.headings.map((heading) => heading.text)).toEqual(['Live']);
    expect(index.get('Beta.md')).toEqual(saved);
  });

  describe('changes made while the load is in flight', () => {
    const TIMES = { created: 5, modified: 6, seen: 7 };

    function createStoredIndex(storage: IndexStorage): HeadingTimesIndex {
      return new HeadingTimesIndex({
        app: castTo<AppOriginal>(app),
        getDataFilePath: (): string => DATA_FILE_PATH,
        pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings }),
        storage
      });
    }

    async function loadWith(change: () => void): Promise<void> {
      const saved = { headings: [record('A', TIMES), record('B', TIMES)], mtime: 1 };
      await app.vault.adapter.write(DATA_FILE_PATH, JSON.stringify({ notes: { 'Folder/Alpha.md': saved }, version: 1 }));
      const loadPromise = index.load();
      change();
      await loadPromise;
    }

    function timesOf(path: string): unknown {
      return index.get(path)?.headings.map(({ created, modified, seen, text }) => ({ created, modified, seen, text }));
    }

    it('should continue the saved record of a note parsed meanwhile, and write its times back', async () => {
      await loadWith(() => {
        index.record({ mtime: 1, path: 'Folder/Alpha.md', snapshots: [snapshot('A'), snapshot('B')], time: 9 });
      });

      expect(timesOf('Folder/Alpha.md')).toEqual([{ ...TIMES, text: 'A' }, { ...TIMES, text: 'B' }]);
      const expected = index.get('Folder/Alpha.md');
      await index.save();
      expect(parsePersistedHeadingTimes(await app.vault.adapter.read(DATA_FILE_PATH))?.notes['Folder/Alpha.md']).toEqual(expected);
    });

    it('should stamp an edit made meanwhile, with the time of the edit', async () => {
      await loadWith(() => {
        index.record({ mtime: 2, path: 'Folder/Alpha.md', snapshots: [snapshot('A', 'changed'), snapshot('B'), snapshot('C')], time: 9 });
      });

      expect(timesOf('Folder/Alpha.md')).toEqual([
        { ...TIMES, modified: 9, text: 'A' },
        { ...TIMES, text: 'B' },
        { created: 9, modified: 9, seen: null, text: 'C' }
      ]);
    });

    it('should resume the saved history of a note created meanwhile at a path nothing was seen to leave', async () => {
      await loadWith(() => {
        index.trackCreated('Folder/Alpha.md', 2);
        index.record({ mtime: 2, path: 'Folder/Alpha.md', snapshots: [snapshot('A'), snapshot('B', 'changed')], time: 9 });
      });

      expect(timesOf('Folder/Alpha.md')).toEqual([{ ...TIMES, text: 'A' }, { ...TIMES, modified: 9, text: 'B' }]);
    });

    it('should give a note deleted and created anew none of the saved history', async () => {
      await loadWith(() => {
        index.delete('Folder/Alpha.md');
        index.trackCreated('Folder/Alpha.md', 2);
        index.record({ mtime: 2, path: 'Folder/Alpha.md', snapshots: [snapshot('A')], time: 9 });
      });

      expect(timesOf('Folder/Alpha.md')).toEqual([{ created: 9, modified: 9, seen: null, text: 'A' }]);
    });

    it.each([
      ['a note', (): void => {
        index.delete('Folder/Alpha.md');
      }],
      ['a folder', (): void => {
        index.deleteSubtree('Folder');
      }]
    ])('should forget %s deleted meanwhile, in the storage too', async (_name, change) => {
      await loadWith(change);

      expect(index.getPaths()).toEqual([]);
      expect(index.isDirty).toBe(true);
      await index.save();
      await index.load();
      expect(index.getPaths()).toEqual([]);
    });

    it.each([
      ['a note', (): void => {
        index.rename('Folder/Alpha.md', 'Moved/Alpha.md');
      }],
      ['a folder', (): void => {
        index.renameSubtree('Folder', 'Moved');
      }]
    ])('should move the saved history of %s renamed meanwhile', async (_name, change) => {
      await loadWith(change);

      expect(index.getPaths()).toEqual(['Moved/Alpha.md']);
      expect(timesOf('Moved/Alpha.md')).toEqual([{ ...TIMES, text: 'A' }, { ...TIMES, text: 'B' }]);
    });

    it('should write nothing over the saved notes before they are read', async () => {
      const saves: Promise<void>[] = [];
      await loadWith(() => {
        index.record({ mtime: 2, path: 'New.md', snapshots: [snapshot('New')], time: 9 });
        saves.push(index.save());
      });
      await Promise.all(saves);

      expect(index.isDirty).toBe(true);
      expect(Object.keys(parsePersistedHeadingTimes(await app.vault.adapter.read(DATA_FILE_PATH))?.notes ?? {})).toEqual(['Folder/Alpha.md']);
    });

    it('should not adopt shared changes, which the load would then replace', async () => {
      const readChanges = vi.fn(() => Promise.resolve(null));
      const storedIndex = createStoredIndex({ read: () => Promise.resolve(null), readChanges, write: noopAsync });
      const loadPromise = storedIndex.load();
      const synchronizePromise = storedIndex.synchronize();
      await loadPromise;
      await synchronizePromise;
      const callCountDuringLoad = readChanges.mock.calls.length;
      await storedIndex.synchronize();

      expect(callCountDuringLoad).toBe(0);
      expect(readChanges).toHaveBeenCalledTimes(1);
    });

    it('should drop them when the index is cleared before the load ends', async () => {
      await loadWith(() => {
        index.record({ mtime: 2, path: 'New.md', snapshots: [snapshot('New')], time: 9 });
        index.clear();
      });

      expect(index.getPaths()).toEqual([]);
    });

    it('should write a note created meanwhile, and no parse of another note, when the load is abandoned', async () => {
      const writeChanges = vi.fn<(json: string) => Promise<void>>(noopAsync);
      const reset = vi.fn();
      const storedIndex = createStoredIndex({ read: () => Promise.resolve(null), reset, write: noopAsync, writeChanges });
      const loadPromise = storedIndex.load();
      storedIndex.record({ mtime: 2, path: 'Saved.md', snapshots: [snapshot('Saved')], time: 9 });
      storedIndex.trackCreated('New.md', 2);
      storedIndex.record({ mtime: 2, path: 'New.md', snapshots: [snapshot('New')], time: 9 });

      storedIndex.abandonLoad();
      expect(storedIndex.isLoading).toBe(false);
      await storedIndex.save();
      await loadPromise;

      // Sync may have delivered its history before it, and a new incarnation would retire that on every device.
      expect(reset).not.toHaveBeenCalled();
      const notes = parsePersistedHeadingTimes(writeChanges.mock.calls[0]?.[0] ?? '')?.notes ?? {};
      expect(Object.keys(notes)).toEqual(['New.md']);
      expect(notes['New.md']?.headings[0]).toMatchObject({ created: 9, modified: 9, text: 'New' });
    });

    it.each([
      ['a deleted note', (storedIndex: HeadingTimesIndex): void => {
        storedIndex.delete('Folder/Alpha.md');
      }],
      ['a note of a deleted folder', (storedIndex: HeadingTimesIndex): void => {
        storedIndex.deleteSubtree('Folder');
      }],
      ['a renamed note', (storedIndex: HeadingTimesIndex): void => {
        storedIndex.rename('Folder/Alpha.md', 'Folder/Beta.md');
      }],
      ['a note of a renamed folder', (storedIndex: HeadingTimesIndex): void => {
        storedIndex.renameSubtree('Folder', 'Moved');
      }]
    ])('should start a new incarnation at the path of %s when the load is abandoned', async (_name, vacate) => {
      const reset = vi.fn();
      const storedIndex = createStoredIndex({ read: () => Promise.resolve(null), reset, write: noopAsync, writeChanges: noopAsync });
      const loadPromise = storedIndex.load();
      vacate(storedIndex);
      storedIndex.trackCreated('Folder/Alpha.md', 2);

      storedIndex.abandonLoad();
      await loadPromise;

      expect(reset).toHaveBeenCalledExactlyOnceWith('Folder/Alpha.md');
      expect(storedIndex.get('Folder/Alpha.md')).toEqual({ headings: [], mtime: 2 });
    });

    it('should leave a note created meanwhile and not parsed yet to the next catch-up when the load is abandoned', async () => {
      const storedIndex = createStoredIndex({ read: () => Promise.resolve(null), write: noopAsync, writeChanges: noopAsync });
      const loadPromise = storedIndex.load();
      storedIndex.trackCreated('New.md', 2);

      storedIndex.abandonLoad();
      await loadPromise;

      // No note has this `mtime`, so the catch-up reads it, and a merge prefers the headings another device recorded.
      expect(storedIndex.get('New.md')).toEqual({ headings: [], mtime: 0 });
    });

    it('should keep nothing of an abandoned load in a storage written as a whole', async () => {
      await loadWith(() => {
        index.trackCreated('New.md', 2);
        index.abandonLoad();
      });

      expect(index.getPaths()).toEqual([]);
      expect(index.isDirty).toBe(false);
    });

    it('should do nothing when no load is there to abandon', () => {
      index.trackCreated('New.md', 2);
      index.abandonLoad();

      expect(index.getPaths()).toEqual(['New.md']);
    });

    describe('when the load fails', () => {
      const SAVED_JSON = JSON.stringify({ notes: { 'Alpha.md': { headings: [record('A', TIMES)], mtime: 1 } }, version: 1 });
      let read: ReturnType<typeof vi.fn<IndexStorage['read']>>;
      let storedIndex: HeadingTimesIndex;
      let writeChanges: ReturnType<typeof vi.fn<(json: string) => Promise<void>>>;

      beforeEach(async () => {
        read = vi.fn<IndexStorage['read']>().mockRejectedValueOnce(new Error('busy')).mockResolvedValue(SAVED_JSON);
        writeChanges = vi.fn<(json: string) => Promise<void>>().mockResolvedValue(undefined);
        storedIndex = createStoredIndex({ read, write: noopAsync, writeChanges });
        const loadPromise = storedIndex.load();
        storedIndex.record({ mtime: 2, path: 'Alpha.md', snapshots: [snapshot('A', 'changed')], time: 9 });
        await expect(loadPromise).rejects.toThrow('busy');
      });

      it('should write nothing over the saved notes it never read', async () => {
        storedIndex.record({ mtime: 3, path: 'Alpha.md', snapshots: [snapshot('A', 'changed again')], time: 10 });
        await storedIndex.save();

        expect(writeChanges).not.toHaveBeenCalled();
        expect(storedIndex.hasLoadFailed).toBe(true);
        expect(storedIndex.isLoading).toBe(true);
      });

      it('should continue the saved records with every change held back since, once a later load reads them', async () => {
        storedIndex.record({ mtime: 3, path: 'Alpha.md', snapshots: [snapshot('A', 'changed'), snapshot('B')], time: 10 });
        await storedIndex.load();
        await storedIndex.save();

        const notes = parsePersistedHeadingTimes(writeChanges.mock.calls[0]?.[0] ?? '')?.notes ?? {};
        expect(notes['Alpha.md']?.headings).toMatchObject([
          { created: 5, modified: 9, seen: 7, text: 'A' },
          { created: 10, modified: 10, seen: null, text: 'B' }
        ]);
        expect(storedIndex.hasLoadFailed).toBe(false);
        expect(storedIndex.isLoading).toBe(false);
      });

      it('should keep the changes held back when a later load fails too', async () => {
        read.mockRejectedValueOnce(new Error('still busy'));
        await expect(storedIndex.load()).rejects.toThrow('still busy');
        await storedIndex.load();

        expect(storedIndex.get('Alpha.md')?.headings[0]).toMatchObject({ created: 5, modified: 9, seen: 7 });
      });

      it('should drop the changes held back when the index is cleared', async () => {
        storedIndex.clear();
        expect(storedIndex.hasLoadFailed).toBe(false);
        expect(storedIndex.isLoading).toBe(false);
        await storedIndex.load();

        expect(storedIndex.get('Alpha.md')?.headings[0]).toMatchObject(TIMES);
      });
    });

    it('should not hold changes back for a load that failed after the index was cleared', async () => {
      const storedIndex = createStoredIndex({
        read: () => {
          storedIndex.clear();
          return Promise.reject(new Error('busy'));
        },
        write: noopAsync
      });

      await expect(storedIndex.load()).rejects.toThrow('busy');
      expect(storedIndex.hasLoadFailed).toBe(false);
      expect(storedIndex.isLoading).toBe(false);
    });
  });

  it('should keep the well-formed notes of a file and drop the rest', async () => {
    const good = { headings: [record('A', { created: 1, modified: null, seen: 2 })], mtime: 1 };
    await app.vault.adapter.write(
      DATA_FILE_PATH,
      JSON.stringify({
        notes: {
          'Bad heading.md': { headings: [{ ...good.headings[0], created: 'yesterday' }], mtime: 1 },
          'Bad headings.md': { headings: 'none', mtime: 1 },
          'Bad mtime.md': { headings: [], mtime: 'now' },
          'Good.md': good,
          'Null.md': null,
          'Null heading.md': { headings: [null], mtime: 1 }
        },
        version: 1
      })
    );

    await index.load();

    expect(index.getPaths()).toEqual(['Good.md']);
    expect(index.get('Good.md')).toEqual(good);
  });

  it('should forget a note, and a whole folder of them', () => {
    index.record({ mtime: 1, path: 'A.md', snapshots: [], time: 1 });
    index.record({ mtime: 1, path: 'Folder/B.md', snapshots: [], time: 1 });
    index.record({ mtime: 1, path: 'Folder/Sub/C.md', snapshots: [], time: 1 });
    index.record({ mtime: 1, path: 'Folder2/D.md', snapshots: [], time: 1 });

    index.delete('A.md');
    index.deleteSubtree('Folder');

    expect(index.getPaths()).toEqual(['Folder2/D.md']);
  });

  it('should stay clean when forgetting a note it never tracked', async () => {
    index.record({ mtime: 1, path: 'A.md', snapshots: [], time: 1 });
    await index.save();
    index.delete('Never.md');

    expect(index.isDirty).toBe(false);
  });

  it('should move a note, and a whole folder of them, to the new path', () => {
    index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
    index.record({ mtime: 1, path: 'Folder/B.md', snapshots: [], time: 1 });
    index.record({ mtime: 1, path: 'Folder/Sub/C.md', snapshots: [], time: 1 });

    index.rename('A.md', 'Renamed.md');
    index.rename('Never.md', 'Still never.md');
    index.renameSubtree('Folder', 'Moved');

    expect(index.getPaths().sort()).toEqual(['Moved/B.md', 'Moved/Sub/C.md', 'Renamed.md']);
    expect(index.get('Renamed.md')?.headings.map((heading) => heading.text)).toEqual(['A']);
  });

  it('should track a new note empty, dropping whatever a deleted note held at its path', () => {
    index.trackCreated('New.md', 1);
    index.record({ mtime: 1, path: 'Old.md', snapshots: [snapshot('A')], time: 1 });
    index.delete('Old.md');
    index.trackCreated('Old.md', 2);

    expect(index.get('New.md')).toEqual({ headings: [], mtime: 1 });
    expect(index.get('Old.md')).toEqual({ headings: [], mtime: 2 });
  });

  describe('markSeen', () => {
    beforeEach(() => {
      index.record({
        mtime: 1,
        path: 'A.md',
        snapshots: [snapshot('One', '', 0), snapshot('Two', '', 10), snapshot('Three', '', 20)],
        time: 1
      });
    });

    it('should stamp every heading whose own section overlaps the range, and only those', () => {
      index.markSeen({ fromLine: 9, path: 'A.md', time: 7, toLine: 12 });

      expect(index.get('A.md')?.headings.map((heading) => heading.seen)).toEqual([7, 7, null]);
    });

    it('should stamp the last heading through the end of the note', () => {
      index.markSeen({ fromLine: 500, path: 'A.md', time: 7, toLine: 600 });

      expect(index.get('A.md')?.headings.map((heading) => heading.seen)).toEqual([null, null, 7]);
    });

    it('should change nothing when nothing new was seen', async () => {
      index.markSeen({ fromLine: 0, path: 'A.md', time: 7, toLine: 0 });
      await index.save();
      const before = index.get('A.md');

      index.markSeen({ fromLine: 0, path: 'A.md', time: 7, toLine: 0 });

      expect(index.isDirty).toBe(false);
      expect(index.get('A.md')).toBe(before);
    });

    it('should not move a seen time again within the resolution, so a note left open is not saved at every poll (issue #1)', async () => {
      index.markSeen({ fromLine: 0, path: 'A.md', time: 7, toLine: 0 });
      await index.save();

      index.markSeen({ fromLine: 0, path: 'A.md', time: 7 + SEEN_RESOLUTION_IN_MILLISECONDS - 1, toLine: 0 });

      expect(index.isDirty).toBe(false);
      expect(index.get('A.md')?.headings[0]?.seen).toBe(7);
    });

    it('should move a seen time once the resolution has passed', () => {
      index.markSeen({ fromLine: 0, path: 'A.md', time: 7, toLine: 0 });
      index.markSeen({ fromLine: 0, path: 'A.md', time: 7 + SEEN_RESOLUTION_IN_MILLISECONDS, toLine: 0 });

      expect(index.get('A.md')?.headings[0]?.seen).toBe(7 + SEEN_RESOLUTION_IN_MILLISECONDS);
    });

    it('should ignore a note it does not track', () => {
      index.markSeen({ fromLine: 0, path: 'Never.md', time: 7, toLine: 0 });

      expect(index.get('Never.md')).toBeNull();
    });
  });

  describe('time spent', () => {
    beforeEach(() => {
      index.record({
        mtime: 1,
        path: 'A.md',
        snapshots: [snapshot('One', '', 0), snapshot('Two', '', 10), snapshot('Three', '', 20)],
        time: 1
      });
    });

    function getSpent(path = 'A.md'): number[] {
      const file = app.vault.getFileByPath(path) ?? app.vault.createSync__(path, '');
      return index.getHeadingTimes(castTo<never>(file)).map((headingTimes) => headingTimes.spent);
    }

    it('should split a range\'s time among the sections it shows by their visible lines, held in memory but answered', async () => {
      await index.save();

      expect(index.addSpent({ duration: 1000, fromLine: 5, path: 'A.md', toLine: 14 })).toBe(false);

      expect(getSpent()).toEqual([500, 500, 0]);
      expect(index.get('A.md')?.headings.map((heading) => heading.spent)).toEqual([undefined, undefined, undefined]);
      expect(index.isDirty).toBe(false);
    });

    it('should give the last heading the lines through the end of the note, and no heading the lines above the first', () => {
      index.record({ mtime: 1, path: 'B.md', snapshots: [snapshot('Late', '', 10)], time: 1 });

      expect(index.addSpent({ duration: 1000, fromLine: 0, path: 'B.md', toLine: 4 })).toBe(false);
      index.addSpent({ duration: 1000, fromLine: 5, path: 'B.md', toLine: 14 });

      expect(getSpent('B.md')).toEqual([1000]);
    });

    it('should add nothing for no time, or for a note it does not track', () => {
      expect(index.addSpent({ duration: 0, fromLine: 0, path: 'A.md', toLine: 30 })).toBe(false);
      expect(index.addSpent({ duration: 1000, fromLine: 0, path: 'Never.md', toLine: 30 })).toBe(false);

      expect(getSpent()).toEqual([0, 0, 0]);
    });

    it('should write the time into the records as this device\'s once a note holds the resolution of it (issue #1)', () => {
      index.addSpent({ duration: SPENT_RESOLUTION_IN_MILLISECONDS - 1000, fromLine: 0, path: 'A.md', toLine: 9 });

      expect(index.addSpent({ duration: 1000, fromLine: 0, path: 'A.md', toLine: 9 })).toBe(true);

      expect(index.get('A.md')?.headings[0]?.spent).toEqual({ [LOCAL_DEVICE_ID]: SPENT_RESOLUTION_IN_MILLISECONDS });
      expect(index.isDirty).toBe(true);
      expect(getSpent()).toEqual([SPENT_RESOLUTION_IN_MILLISECONDS, 0, 0]);
    });

    it('should add to this device\'s time and keep another device\'s on a later write', async () => {
      const times = { created: 1, modified: null, seen: null };
      const saved = {
        headings: [
          { ...record('One', times), spent: { [LOCAL_DEVICE_ID]: 1000, other: 4000 } },
          { ...record('Two', times), line: 10, spent: { other: 4000 } }
        ],
        mtime: 1
      };
      await app.vault.adapter.write(DATA_FILE_PATH, JSON.stringify({ notes: { 'A.md': saved }, version: 1 }));
      await index.load();

      index.addSpent({ duration: 2000, fromLine: 0, path: 'A.md', toLine: 9 });

      expect(index.flushSpent()).toBe(true);
      expect(index.get('A.md')?.headings.map((heading) => heading.spent)).toEqual([{ [LOCAL_DEVICE_ID]: 3000, other: 4000 }, { other: 4000 }]);
      expect(getSpent()).toEqual([7000, 4000]);
    });

    it('should write nothing when nothing is held or what is held rounds to no time', async () => {
      await index.save();
      expect(index.flushSpent('A.md')).toBe(false);

      index.addSpent({ duration: 0.4, fromLine: 0, path: 'A.md', toLine: 9 });

      expect(index.flushSpent('A.md')).toBe(false);
      expect(index.isDirty).toBe(false);
    });

    it('should carry the time held to a renamed note, and drop it with a deleted, re-created or cleared one', () => {
      index.addSpent({ duration: 1000, fromLine: 0, path: 'A.md', toLine: 9 });
      index.rename('A.md', 'Renamed.md');
      expect(getSpent('Renamed.md')).toEqual([1000, 0, 0]);

      index.delete('Renamed.md');
      index.trackCreated('Renamed.md', 2);
      index.record({ mtime: 3, path: 'Renamed.md', snapshots: [snapshot('One', '', 0)], time: 3 });
      expect(getSpent('Renamed.md')).toEqual([0]);

      index.addSpent({ duration: 1000, fromLine: 0, path: 'Renamed.md', toLine: 9 });
      index.delete('Renamed.md');
      index.record({ mtime: 4, path: 'Renamed.md', snapshots: [snapshot('One', '', 0)], time: 4 });
      expect(getSpent('Renamed.md')).toEqual([0]);

      index.addSpent({ duration: 1000, fromLine: 0, path: 'Renamed.md', toLine: 9 });
      index.clear();
      expect(index.flushSpent()).toBe(false);
    });

    it('should carry a heading\'s time across an edit of its section', () => {
      index.addSpent({ duration: 1000, fromLine: 0, path: 'A.md', toLine: 9 });
      index.flushSpent();

      index.record({ mtime: 2, path: 'A.md', snapshots: [snapshot('One', 'edited', 0), snapshot('Two', '', 10), snapshot('Three', '', 20)], time: 2 });

      expect(index.get('A.md')?.headings[0]?.spent).toEqual({ [LOCAL_DEVICE_ID]: 1000 });
    });

    it('should key this device\'s time by the writer the storage names on load', async () => {
      const storage = {
        getWriterId: (): Promise<string> => Promise.resolve('device-a'),
        read: (): Promise<null> => Promise.resolve(null),
        write: noopAsync
      };
      const storedIndex = new HeadingTimesIndex({
        app: castTo<AppOriginal>(app),
        getDataFilePath: (): string => DATA_FILE_PATH,
        pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings }),
        storage
      });
      await storedIndex.load();
      storedIndex.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('One', '', 0)], time: 1 });

      storedIndex.addSpent({ duration: 1000, fromLine: 0, path: 'A.md', toLine: 0 });
      storedIndex.flushSpent();

      expect(storedIndex.get('A.md')?.headings[0]?.spent).toEqual({ 'device-a': 1000 });
    });

    it('should drop the writer it read when the index was cleared meanwhile', async () => {
      let resolveWriterId: (writerId: string) => void = noop;
      const storage = {
        getWriterId: async (): Promise<string> =>
          await new Promise<string>((resolve) => {
            resolveWriterId = resolve;
          }),
        read: (): Promise<null> => Promise.resolve(null),
        write: noopAsync
      };
      const storedIndex = new HeadingTimesIndex({
        app: castTo<AppOriginal>(app),
        getDataFilePath: (): string => DATA_FILE_PATH,
        pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings }),
        storage
      });
      const loadPromise = storedIndex.load();
      await vi.waitFor(() => {
        expect(resolveWriterId).not.toBe(noop);
      });
      storedIndex.clear();
      resolveWriterId('device-a');
      await loadPromise;
      storedIndex.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('One', '', 0)], time: 1 });

      storedIndex.addSpent({ duration: 1000, fromLine: 0, path: 'A.md', toLine: 0 });
      storedIndex.flushSpent();

      expect(storedIndex.get('A.md')?.headings[0]?.spent).toEqual({ [LOCAL_DEVICE_ID]: 1000 });
    });

    it('should not ask for the writer when the index was cleared during the read', async () => {
      let resolveRead: (json: null) => void = noop;
      const getWriterId = vi.fn((): Promise<string> => Promise.resolve('device-a'));
      const storedIndex = new HeadingTimesIndex({
        app: castTo<AppOriginal>(app),
        getDataFilePath: (): string => DATA_FILE_PATH,
        pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings }),
        storage: {
          getWriterId,
          read: async (): Promise<null> =>
            await new Promise<null>((resolve) => {
              resolveRead = resolve;
            }),
          write: noopAsync
        }
      });
      const loadPromise = storedIndex.load();
      await vi.waitFor(() => {
        expect(resolveRead).not.toBe(noop);
      });
      storedIndex.clear();
      resolveRead(null);
      await loadPromise;

      expect(getWriterId).not.toHaveBeenCalled();
    });

    it('should keep a saved time per device, and drop a heading whose time is malformed', async () => {
      const good = { headings: [{ ...record('A', { created: 1, modified: null, seen: 2 }), spent: { one: 5 } }], mtime: 1 };
      await app.vault.adapter.write(
        DATA_FILE_PATH,
        JSON.stringify({
          notes: {
            'Array.md': { headings: [{ ...good.headings[0], spent: [5] }], mtime: 1 },
            'Good.md': good,
            'Negative.md': { headings: [{ ...good.headings[0], spent: { one: -1 } }], mtime: 1 },
            'Null.md': { headings: [{ ...good.headings[0], spent: null }], mtime: 1 },
            'Text.md': { headings: [{ ...good.headings[0], spent: { one: 'long' } }], mtime: 1 }
          },
          version: 1
        })
      );

      await index.load();

      expect(index.getPaths()).toEqual(['Good.md']);
      expect(index.get('Good.md')).toEqual(good);
    });
  });

  describe('setCreated', () => {
    beforeEach(() => {
      index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('One', '', 0), snapshot('Two', '', 10)], time: 1 });
      index.record({ mtime: 2, path: 'A.md', snapshots: [snapshot('One', '', 0), snapshot('Two', '', 10), snapshot('Three', '', 20)], time: 50 });
    });

    it('should fill a created time the plugin did not see, and change nothing else', () => {
      const before = index.get('A.md');

      expect(index.setCreated({ headingIndex: 0, path: 'A.md', time: 7 })).toBe('set');

      expect(index.get('A.md')?.headings[0]).toEqual({ ...before?.headings[0], created: 7 });
      expect(index.get('A.md')?.headings.slice(1)).toEqual(before?.headings.slice(1));
      expect(index.get('A.md')?.mtime).toBe(2);
    });

    it('should move a recorded created time earlier', () => {
      expect(index.setCreated({ headingIndex: 2, path: 'A.md', time: 40 })).toBe('set');

      expect(index.get('A.md')?.headings[2]?.created).toBe(40);
      expect(index.get('A.md')?.headings[2]?.modified).toBe(50);
    });

    it('should refuse to move a recorded created time later, because the cross-device merge keeps the minimum', () => {
      expect(index.setCreated({ headingIndex: 2, path: 'A.md', time: 60 })).toBe('later');

      expect(index.get('A.md')?.headings[2]?.created).toBe(50);
    });

    it('should leave the index clean for the time it already has', async () => {
      await index.save();

      expect(index.setCreated({ headingIndex: 2, path: 'A.md', time: 50 })).toBe('unchanged');

      expect(index.isDirty).toBe(false);
    });

    it('should answer untracked for a note or a heading it does not hold', () => {
      expect(index.setCreated({ headingIndex: 0, path: 'Never.md', time: 7 })).toBe('untracked');
      expect(index.setCreated({ headingIndex: 3, path: 'A.md', time: 7 })).toBe('untracked');
    });

    it('should mark the note changed, so the next save writes it', async () => {
      await index.save();

      index.setCreated({ headingIndex: 0, path: 'A.md', time: 7 });

      expect(index.isDirty).toBe(true);
      await index.save();
      expect(parsePersistedHeadingTimes(await app.vault.adapter.read(DATA_FILE_PATH))?.notes['A.md']?.headings[0]?.created).toBe(7);
    });

    it('should keep the time set by hand through a merge with an older observation of the heading', () => {
      index.setCreated({ headingIndex: 2, path: 'A.md', time: 40 });
      const current = index.get('A.md');
      const observed = { headings: current?.headings.map((heading) => ({ ...heading, created: heading.created === null ? null : 50 })) ?? [], mtime: 2 };

      expect(current && mergeHeadingNotes(current, observed).headings[2]?.created).toBe(40);
    });
  });
});

describe('canSetCreatedTime', () => {
  it('should allow filling an unknown time and moving a time earlier or keeping it', () => {
    expect(canSetCreatedTime(null, 9)).toBe(true);
    expect(canSetCreatedTime(9, 8)).toBe(true);
    expect(canSetCreatedTime(9, 9)).toBe(true);
  });

  it('should refuse moving a time later', () => {
    expect(canSetCreatedTime(9, 10)).toBe(false);
  });
});

function firstId(text: string): string {
  return assignHeadingIds([{ text }])[0] ?? '';
}

function record(text: string, times: Pick<HeadingTimesRecord, 'created' | 'modified' | 'seen'>): HeadingTimesRecord {
  return { ...snapshot(text), id: `id-${text.toLowerCase()}`, ...times };
}

function snapshot(text: string, body = '', line = 0): HeadingSnapshot {
  return { bodyHash: '', level: 1, line, subtreeHash: `${text}:${body}`, text };
}

describe('getTotalSpent', () => {
  it('should add up every device\'s time, and answer 0 for none', () => {
    expect(getTotalSpent({ one: 5, two: 7 })).toBe(12);
    expect(getTotalSpent(undefined)).toBe(0);
  });
});
