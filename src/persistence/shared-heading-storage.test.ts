import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { HeadingObservation } from './shared-heading-storage.ts';

import {
  mergeHeadingObservations,
  SharedHeadingStorage
} from './shared-heading-storage.ts';

const HEADING = { bodyHash: 'body', created: 10, id: 'alpha-alpha', level: 1, line: 0, modified: 20, seen: null, subtreeHash: 'subtree', text: 'A' };
const NOTE = { headings: [HEADING], mtime: 1 };

/**
 * Follows the revision contract of `SharedDataStore`: every change moves it, and a rebuild forgets the changed keys.
 */
class FakeSharedStore {
  private readonly values: Map<string, unknown>;
  public readonly entries = vi.fn<SharedDataStore['entries']>(() => [...this.values]);
  public readonly entriesInTimeSlices = vi.fn<SharedDataStore['entriesInTimeSlices']>(() => Promise.resolve([...this.values]));
  public readonly get = vi.fn<SharedDataStore['get']>((key) => this.values.get(key));
  public readonly shared: SharedDataStore;
  private baseRevision = 0;
  private readonly changedRevisions = new Map<string, number>();
  private revision = 0;

  public constructor(values: readonly [string, unknown][]) {
    this.values = new Map(values);
    const getRevision = (): number => this.revision;
    this.shared = strictProxy<SharedDataStore>({
      changedKeys: (since) => since < this.baseRevision ? null : [...this.changedRevisions].filter(([, revision]) => revision > since).map(([key]) => key),
      entries: this.entries,
      entriesInTimeSlices: this.entriesInTimeSlices,
      get: this.get,
      get revision() {
        return getRevision();
      },
      synchronize: noopAsync
    });
  }

  public delete(key: string): void {
    this.values.delete(key);
    this.touch(key);
  }

  public rebuild(): void {
    this.revision++;
    this.baseRevision = this.revision;
    this.changedRevisions.clear();
  }

  public set(key: string, value: unknown): void {
    this.values.set(key, value);
    this.touch(key);
  }

  private touch(key: string): void {
    this.revision++;
    this.changedRevisions.set(key, this.revision);
  }
}

describe('shared heading observations', () => {
  it('should ignore invalid shared records and keep valid history', async () => {
    const invalid: unknown[] = [null, false, {}, { path: 1 }, { path: 'A.md' }, { changedAt: 'now', path: 'A.md' }, { changedAt: Infinity, path: 'A.md' }, { changedAt: 1, path: 'A.md' }, { changedAt: 1, path: 'A.md', resetAt: 'then' }, { changedAt: 1, path: 'A.md', resetAt: Infinity }, { changedAt: 1, path: 'A.md', resetAt: 0 }, { changedAt: 1, note: false, path: 'A.md', resetAt: 0 }];
    const values = [...invalid, { changedAt: 1, note: NOTE, path: 'A.md', resetAt: 0 }, { changedAt: 2, note: null, path: 'Gone.md', resetAt: 2 }];
    const shared = strictProxy<SharedDataStore>({ entriesInTimeSlices: () => Promise.resolve(values.map((value, index) => [String(index), value])), revision: 1, synchronize: noopAsync });
    const storage = new SharedHeadingStorage({ device: 'one', shared });
    expect(JSON.parse(await storage.read())).toEqual({ notes: { 'A.md': NOTE }, version: 1 });
  });

  it('should name its device as the writer', async () => {
    const storage = new SharedHeadingStorage({ device: 'one', shared: strictProxy<SharedDataStore>({}) });
    expect(await storage.getWriterId()).toBe('one');
  });

  it('should converge equal-time snapshots independently of iteration order and distinguish unmatched headings', () => {
    const first: HeadingObservation = { changedAt: 0, note: NOTE, path: 'A.md', resetAt: 0 };
    const second = { ...first, note: { ...NOTE, headings: [{ ...HEADING, bodyHash: 'other', created: 5, line: 0, text: 'Unrelated' }] } };
    const third = { ...first, note: { ...NOTE, mtime: 2 } };
    const observations = [first, first, second, third];
    expect(mergeHeadingObservations(observations)).toEqual(mergeHeadingObservations([...observations].reverse()));
    expect(mergeHeadingObservations(observations)['A.md']?.mtime).toBe(2);
  });

  it('should reject invalid writes and retain explicit resets across a failed publication', async () => {
    const setMany = vi.fn<SharedDataStore['setMany']>().mockResolvedValue(undefined);
    const storage = new SharedHeadingStorage({ device: 'one', shared: strictProxy<SharedDataStore>({ entries: () => [], setMany, synchronize: noopAsync }) });
    storage.reset('Unseen.md');
    await expect(storage.write('{')).rejects.toThrow('Invalid heading history');
    await expect(storage.importLegacy('{')).rejects.toThrow('Invalid legacy heading');
    await storage.write(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }));
    storage.reset('A.md');
    storage.forget('A.md');
    setMany.mockRejectedValueOnce(new Error('quota'));
    await expect(storage.write(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }))).rejects.toThrow('quota');
    await storage.write(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }));
    expect(setMany).toHaveBeenCalledTimes(3);
    expect(setMany.mock.calls[2]?.[0]).toHaveLength(1);
  });

  it('should write the incarnation a path had when the save was requested', async () => {
    // A clock that stands still numbers the events one by one: the first write is 1000, each later event one more.
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const setMany = vi.fn<SharedDataStore['setMany']>().mockResolvedValue(undefined);
    const storage = new SharedHeadingStorage({ device: 'one', shared: strictProxy<SharedDataStore>({ setMany }) });
    await storage.write(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }));
    storage.reset('A.md');
    storage.forget('B.md');
    const save = storage.writeChanges(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }));
    // These come after the save was requested, so its records still belong to the earlier incarnations.
    storage.reset('A.md');
    storage.forget('B.md');
    await save;
    await storage.writeChanges(JSON.stringify({ notes: { 'A.md': { ...NOTE, mtime: 2 } }, version: 1 }));

    now.mockRestore();

    expect(getObservations(1)).toMatchObject([{ note: NOTE, path: 'A.md', resetAt: 1001 }, { note: null, path: 'B.md', resetAt: 1002 }]);
    expect(getObservations(2)).toMatchObject([{ path: 'A.md', resetAt: 1003 }]);

    function getObservations(call: number): unknown[] {
      return [...(setMany.mock.calls[call]?.[0] ?? [])].map(([, value]) => value);
    }
  });

  it('should read no record while the revision stands still, and only the changed paths once it moves', async () => {
    const store = new FakeSharedStore([
      ['a', { changedAt: 1, note: NOTE, path: 'A.md', resetAt: 0 }],
      ['a-other-device', { changedAt: 1, note: { ...NOTE, headings: [{ ...HEADING, seen: 30 }] }, path: 'A.md', resetAt: 0 }],
      ['b', { changedAt: 1, note: NOTE, path: 'B.md', resetAt: 0 }],
      ['c', { changedAt: 1, note: NOTE, path: 'C.md', resetAt: 0 }],
      ['e', { changedAt: 1, note: NOTE, path: 'E.md', resetAt: 0 }]
    ]);
    const storage = new SharedHeadingStorage({ device: 'one', shared: store.shared });
    await storage.read();
    expect(await storage.readChanges()).toBeNull();
    expect(store.get).not.toHaveBeenCalled();
    store.set('a', { changedAt: 2, note: { ...NOTE, mtime: 2 }, path: 'A.md', resetAt: 0 });
    store.set('b', { changedAt: 3, note: null, path: 'B.md', resetAt: 3 });
    store.delete('c');
    store.set('d', { changedAt: 1, note: NOTE, path: 'D.md', resetAt: 0 });
    store.set('invalid', { path: 'Invalid.md' });
    // The other device's unchanged record still takes part in the merge of `A.md`.
    expect(parseChanges(await storage.readChanges())).toEqual({ notes: { 'A.md': { headings: [{ ...HEADING, seen: 30 }], mtime: 2 }, 'D.md': NOTE }, removed: ['B.md', 'C.md'], version: 1 });
    expect(await storage.readChanges()).toBeNull();
    store.set('invalid', { path: 'Still invalid.md' });
    expect(await storage.readChanges()).toBeNull();
    expect(store.get).not.toHaveBeenCalledWith('e');
    expect(store.entriesInTimeSlices).toHaveBeenCalledTimes(1);
    expect(store.entries).not.toHaveBeenCalled();
  });

  it('should compare every record once the shared store was rebuilt', async () => {
    const store = new FakeSharedStore([
      ['a', { changedAt: 1, note: NOTE, path: 'A.md', resetAt: 0 }],
      ['b', { changedAt: 1, note: NOTE, path: 'B.md', resetAt: 0 }],
      ['c', { changedAt: 1, note: NOTE, path: 'C.md', resetAt: 0 }]
    ]);
    const storage = new SharedHeadingStorage({ device: 'one', shared: store.shared });
    await storage.read();
    store.set('a', { changedAt: 2, note: { ...NOTE, mtime: 2 }, path: 'A.md', resetAt: 0 });
    store.delete('b');
    store.rebuild();
    expect(parseChanges(await storage.readChanges())).toEqual({ notes: { 'A.md': { ...NOTE, mtime: 2 } }, removed: ['B.md'], version: 1 });
    expect(store.entries).toHaveBeenCalledTimes(1);
    expect(store.get.mock.calls).toEqual([['a']]);
    expect(await storage.readChanges()).toBeNull();
    expect(store.entries).toHaveBeenCalledTimes(1);
  });

  it('should report a change that lands while the records are read in slices', async () => {
    const store = new FakeSharedStore([['a', { changedAt: 1, note: NOTE, path: 'A.md', resetAt: 0 }]]);
    const storage = new SharedHeadingStorage({ device: 'one', shared: store.shared });
    const entries = store.shared.entries();
    store.entriesInTimeSlices.mockImplementationOnce(() => {
      store.set('a', { changedAt: 2, note: { ...NOTE, mtime: 2 }, path: 'A.md', resetAt: 0 });
      return Promise.resolve(entries);
    });
    expect(await storage.readNotes()).toEqual(new Map([['A.md', NOTE]]));
    expect(parseChanges(await storage.readChanges())).toEqual({ notes: { 'A.md': { ...NOTE, mtime: 2 } }, removed: [], version: 1 });
  });

  it('should give a heading recorded before ids existed an id, and let the next save write it down', async () => {
    const { id: _id, ...headingWithoutId } = HEADING;
    const setMany = vi.fn<SharedDataStore['setMany']>().mockResolvedValue(undefined);
    const shared = strictProxy<SharedDataStore>({
      entriesInTimeSlices: () => Promise.resolve([['a', { changedAt: 1, note: { ...NOTE, headings: [headingWithoutId] }, path: 'A.md', resetAt: 0 }]]),
      revision: 1,
      setMany,
      synchronize: noopAsync
    });
    const storage = new SharedHeadingStorage({ device: 'one', shared });
    const notes = await storage.readNotes();
    expect(notes.get('A.md')?.headings[0]?.id).toMatch(/^[a-z]+-[a-z]+$/);
    await storage.writeChanges(JSON.stringify({ notes: Object.fromEntries(notes), version: 1 }));
    expect(setMany).toHaveBeenCalledTimes(1);
  });

  it('should answer every path when nothing was read before', async () => {
    const store = new FakeSharedStore([['a', { changedAt: 1, note: NOTE, path: 'A.md', resetAt: 0 }]]);
    const storage = new SharedHeadingStorage({ device: 'one', shared: store.shared });
    expect(parseChanges(await storage.readChanges())).toEqual({ notes: { 'A.md': NOTE }, removed: [], version: 1 });
  });

  it('should commit changes alone without retiring the notes it was not handed', async () => {
    const setMany = vi.fn<SharedDataStore['setMany']>().mockResolvedValue(undefined);
    const storage = new SharedHeadingStorage({ device: 'one', shared: strictProxy<SharedDataStore>({ entries: () => [], setMany, synchronize: noopAsync }) });
    await storage.write(JSON.stringify({ notes: { 'A.md': NOTE, 'B.md': NOTE }, version: 1 }));
    await storage.writeChanges(JSON.stringify({ notes: { 'A.md': NOTE }, version: 1 }));
    expect(setMany).toHaveBeenCalledTimes(1);
    storage.forget('B.md');
    await storage.writeChanges(JSON.stringify({ notes: { 'A.md': { ...NOTE, mtime: 2 } }, version: 1 }));
    expect(setMany.mock.calls[1]?.[0].map(([, value]) => castTo<HeadingObservation>(value).note?.mtime ?? null)).toEqual([2, null]);
    await storage.writeChanges(JSON.stringify({ notes: { 'B.md': NOTE }, version: 1 }));
    expect(setMany).toHaveBeenCalledTimes(3);
  });
});

function parseChanges(json: null | string): unknown {
  return JSON.parse(json ?? 'null');
}
