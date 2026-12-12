import type { App as AppOriginal } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingSnapshot } from './heading-snapshot.ts';
import type { HeadingTimesRecord } from './heading-times-index.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import { assignHeadingIds } from './heading-ids.ts';
import {
  advanceHeadingTimes,
  canSetCreatedTime,
  HeadingTimesIndex,
  mergeHeadingNotes,
  parsePersistedHeadingTimes,
  SEEN_RESOLUTION_IN_MILLISECONDS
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
      { created: null, heading: 'A', level: 1, line: 0, modified: null, seen: null }
    ]);
  });

  it('should carry the created time of an anchored section cut from one note and pasted into another', () => {
    index.trackEmpty('Source.md', 0);
    index.record({ mtime: 1, path: 'Source.md', snapshots: [snapshot('A')], time: 3 });
    const id = index.get('Source.md')?.headings[0]?.id ?? '';
    index.record({ mtime: 2, path: 'Source.md', snapshots: [], time: 4 });
    index.trackEmpty('Target.md', 0);
    index.record({ anchorIds: [id], mtime: 5, path: 'Target.md', snapshots: [snapshot('A')], time: 5 });

    expect(index.get('Target.md')?.headings[0]).toMatchObject({ created: 3, id, modified: 5 });
  });

  it('should forget the created time of the oldest heading that left a note once more than it keeps have left', () => {
    const snapshots = Array.from({ length: RETIRED_HEADING_COUNT }, (_value, line) => snapshot(`Heading ${String(line)}`, '', line));
    index.trackEmpty('Source.md', 0);
    index.record({ mtime: 1, path: 'Source.md', snapshots, time: 3 });
    const ids = index.get('Source.md')?.headings.map((heading) => heading.id) ?? [];
    index.delete('Source.md');
    index.trackEmpty('Target.md', 0);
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
    index.trackEmpty('Target.md', 0);
    index.record({ anchorIds: [id], mtime: 5, path: 'Target.md', snapshots: [snapshot('A')], time: 5 });

    expect(index.get('Target.md')?.headings[0]).toMatchObject({ created: 5, id });
  });

  it('should answer the times with each heading\'s id, and a null id for a note it does not track', () => {
    const tracked = app.vault.createSync__('Alpha.md', '# A\n');
    const untracked = app.vault.createSync__('Beta.md', '# B\n');
    index.record({ mtime: 1, path: 'Alpha.md', snapshots: [snapshot('A')], time: 1 });

    expect(index.getHeadingTimesWithIds(castTo<never>(tracked)).map((heading) => heading.id)).toEqual([index.get('Alpha.md')?.headings[0]?.id]);
    expect(index.getHeadingTimesWithIds(castTo<never>(untracked))).toEqual([
      { created: null, heading: 'B', id: null, level: 1, line: 0, modified: null, seen: null }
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
      { created: null, heading: 'A', level: 1, line: 0, modified: null, seen: null },
      { created: null, heading: 'B', level: 2, line: 1, modified: null, seen: null }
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

  it('should track a new note empty, dropping whatever the path held before', () => {
    index.trackEmpty('New.md', 1);
    index.record({ mtime: 1, path: 'Old.md', snapshots: [snapshot('A')], time: 1 });
    index.trackEmpty('Old.md', 2);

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
