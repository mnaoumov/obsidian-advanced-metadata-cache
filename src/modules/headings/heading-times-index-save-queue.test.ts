import type { App as AppOriginal } from 'obsidian';
import type { Mock } from 'vitest';

import { noop } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { IndexStorage } from '../../persistence/index-storage.ts';
import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingSnapshot } from './heading-snapshot.ts';
import type { NoteHeadingTimes } from './heading-times-index.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import {
  HeadingTimesIndex,
  parseHeadingTimesChanges
} from './heading-times-index.ts';

const NOTE_COUNT = 40_000;

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

interface WrittenDocument {
  readonly notes: Record<string, NoteHeadingTimes>;
}

describe('HeadingTimesIndex save queue', () => {
  it('should keep one save waiting behind a slow commit and write the latest state with it', async () => {
    const commits: Deferred[] = [];
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>(() => {
      const commit = deferred();
      commits.push(commit);
      return commit.promise;
    });
    const index = createIndex({ read: () => Promise.resolve(null), write: vi.fn(), writeChanges });

    index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('1')], time: 1 });
    const saves = [index.save()];
    await vi.waitFor(() => {
      expect(writeChanges).toHaveBeenCalledTimes(1);
    });
    for (let time = 2; time <= 20; time++) {
      index.record({ mtime: time, path: 'A.md', snapshots: [snapshot(String(time))], time });
      saves.push(index.save());
    }

    expect(writeChanges).toHaveBeenCalledTimes(1);
    commits[0]?.resolve();
    await vi.waitFor(() => {
      expect(writeChanges).toHaveBeenCalledTimes(2);
    });
    commits[1]?.resolve();
    await Promise.all(saves);

    expect(writeChanges).toHaveBeenCalledTimes(2);
    expect(readWritten(writeChanges, 1).notes['A.md']?.headings[0]?.text).toBe('20');
    expect(index.isDirty).toBe(false);
  });

  it('should retry the changes of a failed save with the save waiting behind it', async () => {
    const commit = deferred();
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>()
      .mockImplementationOnce(async () => {
        await commit.promise;
        throw new Error('quota');
      })
      .mockResolvedValue(undefined);
    const index = createIndex({ read: () => Promise.resolve(null), write: vi.fn(), writeChanges });
    index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
    const failed = index.save();
    await vi.waitFor(() => {
      expect(writeChanges).toHaveBeenCalledTimes(1);
    });
    index.record({ mtime: 1, path: 'B.md', snapshots: [snapshot('B')], time: 1 });
    const retried = index.save();
    commit.resolve();

    await expect(failed).rejects.toThrow('quota');
    await retried;
    expect(Object.keys(readWritten(writeChanges, 1).notes).sort()).toEqual(['A.md', 'B.md']);
  });

  it('should save the state held at the call although the index is cleared straight after', async () => {
    const commit = deferred();
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>().mockReturnValueOnce(commit.promise).mockResolvedValue(undefined);
    const index = createIndex({ read: () => Promise.resolve(null), write: vi.fn(), writeChanges });
    index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
    const first = index.save();
    await vi.waitFor(() => {
      expect(writeChanges).toHaveBeenCalledTimes(1);
    });
    index.record({ mtime: 2, path: 'B.md', snapshots: [snapshot('B')], time: 2 });
    const second = index.save();
    index.clear();
    commit.resolve();
    await Promise.all([first, second]);

    expect(Object.keys(readWritten(writeChanges, 1).notes)).toContain('B.md');
  });

  it('should load only after a save still waiting, and not at all once cleared meanwhile', async () => {
    const commit = deferred();
    const read = vi.fn<IndexStorage['read']>().mockResolvedValue(null);
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>().mockReturnValueOnce(commit.promise);
    const index = createIndex({ read, write: vi.fn(), writeChanges });
    index.record({ mtime: 1, path: 'A.md', snapshots: [snapshot('A')], time: 1 });
    const save = index.save();
    await vi.waitFor(() => {
      expect(writeChanges).toHaveBeenCalledTimes(1);
    });
    const load = index.load();
    index.clear();
    commit.resolve();
    await Promise.all([save, load]);

    expect(read).not.toHaveBeenCalled();
  });

  it('should write only the changed note of a 40,000-note index', async () => {
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>().mockResolvedValue(undefined);
    const notes = Object.fromEntries(Array.from({ length: NOTE_COUNT }, (_, index_) => [`Note ${String(index_)}.md`, note(String(index_))]));
    const fullDocument = JSON.stringify({ notes, version: 1 });
    const index = createIndex({ read: () => Promise.resolve(fullDocument), write: vi.fn(), writeChanges });
    await index.load();
    expect(index.getPaths()).toHaveLength(NOTE_COUNT);

    index.record({ mtime: 2, path: 'Note 7.md', snapshots: [snapshot('changed')], time: 2 });
    index.delete('Note 8.md');
    await index.save();
    index.record({ mtime: 3, path: 'Note 9.md', snapshots: [snapshot('changed')], time: 3 });
    await index.save();

    const json = writeChanges.mock.calls[0]?.[0] ?? '';
    expect(Object.keys(readWritten(writeChanges, 0).notes)).toEqual(['Note 7.md']);
    expect(Object.keys(readWritten(writeChanges, 1).notes)).toEqual(['Note 9.md']);
    expect(json.length).toBeLessThan(fullDocument.length / 1000);
  });

  it('should write the whole index to a storage that cannot commit changes alone', async () => {
    const write = vi.fn<IndexStorage['write']>().mockResolvedValue(undefined);
    const index = createIndex({ read: () => Promise.resolve(JSON.stringify({ notes: { 'A.md': note('A') }, version: 1 })), write });
    await index.load();
    index.record({ mtime: 2, path: 'B.md', snapshots: [snapshot('B')], time: 2 });
    await index.save();

    expect(Object.keys(readWritten(write, 0).notes).sort()).toEqual(['A.md', 'B.md']);
  });
});

describe('HeadingTimesIndex.load from a storage that reads notes', () => {
  it('should adopt the notes without asking for their JSON', async () => {
    const read = vi.fn<IndexStorage['read']>();
    const index = createIndex({ read, readNotes: () => Promise.resolve(new Map([['A.md', note('A')]])), write: vi.fn() });
    await index.load();

    expect(index.get('A.md')).toEqual(note('A'));
    expect(read).not.toHaveBeenCalled();
  });

  it('should hold nothing when the storage has no notes to answer', async () => {
    const index = createIndex({ read: vi.fn<IndexStorage['read']>(), readNotes: () => Promise.resolve(null), write: vi.fn() });
    await index.load();

    expect(index.getPaths()).toEqual([]);
  });
});

describe('HeadingTimesIndex.synchronize with changes alone', () => {
  it('should apply nothing when the storage reports no change', async () => {
    const readChanges = vi.fn<NonNullable<IndexStorage['readChanges']>>().mockResolvedValue(null);
    const index = createIndex({ read: () => Promise.resolve(null), readChanges, write: vi.fn() });
    index.trackCreated('A.md', 1);
    await index.synchronize();

    expect(readChanges).toHaveBeenCalledTimes(1);
    expect(index.getPaths()).toEqual(['A.md']);
  });

  it('should adopt changed saved notes, merge tracked ones and retire removed saved ones', async () => {
    const writeChanges = vi.fn<NonNullable<IndexStorage['writeChanges']>>().mockResolvedValue(undefined);
    const readChanges = vi.fn<NonNullable<IndexStorage['readChanges']>>().mockResolvedValue(JSON.stringify({
      notes: {
        'Arrived.md': note('Arrived'),
        'Tracked.md': { headings: [{ ...snapshot('Tracked'), created: 1, modified: 9, seen: 9 }], mtime: 1 }
      },
      removed: ['Gone.md', 'Unsaved.md', 'Never.md'],
      version: 1
    }));
    const index = createIndex({ read: () => Promise.resolve(null), readChanges, write: vi.fn(), writeChanges });
    index.record({ mtime: 1, path: 'Tracked.md', snapshots: [snapshot('Tracked')], time: 1 });
    index.record({ mtime: 1, path: 'Gone.md', snapshots: [snapshot('Gone')], time: 1 });
    await index.save();
    index.record({ mtime: 1, path: 'Unsaved.md', snapshots: [snapshot('Unsaved')], time: 1 });
    await index.synchronize();

    expect(index.getPaths().sort()).toEqual(['Arrived.md', 'Tracked.md', 'Unsaved.md']);
    expect(index.get('Tracked.md')?.headings[0]?.modified).toBe(9);
  });

  it('should run one more synchronize for every request made while one runs', async () => {
    const reads: Deferred[] = [];
    const readChanges = vi.fn<NonNullable<IndexStorage['readChanges']>>(async () => {
      const read = deferred();
      reads.push(read);
      await read.promise;
      return null;
    });
    const index = createIndex({ read: () => Promise.resolve(null), readChanges, write: vi.fn() });
    const first = index.synchronize();
    await vi.waitFor(() => {
      expect(readChanges).toHaveBeenCalledTimes(1);
    });
    const requests = [
      first,
      ...Array.from({ length: 10 }, async () => {
        await index.synchronize();
      })
    ];

    expect(readChanges).toHaveBeenCalledTimes(1);
    reads[0]?.resolve();
    await vi.waitFor(() => {
      expect(readChanges).toHaveBeenCalledTimes(2);
    });
    reads[1]?.resolve();
    await Promise.all(requests);
    expect(readChanges).toHaveBeenCalledTimes(2);
  });

  it('should drop changes read after the index was cleared', async () => {
    const index = createIndex({
      read: () => Promise.resolve(null),
      readChanges: () => {
        index.clear();
        return Promise.resolve(JSON.stringify({ notes: { 'A.md': note('A') }, removed: [], version: 1 }));
      },
      write: vi.fn()
    });
    await index.synchronize();

    expect(index.getPaths()).toEqual([]);
  });

  it('should ignore changes in a format it does not know', async () => {
    const index = createIndex({ read: () => Promise.resolve(null), readChanges: () => Promise.resolve('{'), write: vi.fn() });
    await index.synchronize();

    expect(index.getPaths()).toEqual([]);
  });
});

describe('parseHeadingTimesChanges', () => {
  it('should keep only string removed paths and default to none', () => {
    expect(parseHeadingTimesChanges(JSON.stringify({ notes: {}, removed: ['A.md', 1], version: 1 }))?.removed).toEqual(['A.md']);
    expect(parseHeadingTimesChanges(JSON.stringify({ notes: {}, version: 1 }))?.removed).toEqual([]);
    expect(parseHeadingTimesChanges('{')).toBeNull();
  });
});

function createIndex(storage: IndexStorage): HeadingTimesIndex {
  const settings = new PluginSettings();
  settings.isHeadingsModuleEnabled = true;
  return new HeadingTimesIndex({
    app: castTo<AppOriginal>(App.createConfigured__()),
    getDataFilePath: (): string => 'heading-times.json',
    pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings }),
    storage
  });
}

function deferred(): Deferred {
  let resolve = noop;
  const promise = new Promise<void>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

function note(text: string): NoteHeadingTimes {
  return { headings: [{ ...snapshot(text), created: 1, id: 'alpha-alpha', modified: 1, seen: 1 }], mtime: 1 };
}

function readWritten(write: Mock<(json: string) => Promise<void>>, call: number): WrittenDocument {
  return JSON.parse(write.mock.calls[call]?.[0] ?? 'null') as WrittenDocument;
}

function snapshot(text: string): HeadingSnapshot {
  return { bodyHash: '', level: 1, line: 0, subtreeHash: text, text };
}
