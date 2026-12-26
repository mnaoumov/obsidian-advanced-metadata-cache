import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { IndexStorage } from './index-storage.ts';

import { SharedPropertyStorage } from './shared-property-storage.ts';

/**
 * The names store as this storage reads it.
 */
class FakeNamesStore {
  private readonly revisions = new Map<string, number>();
  public readonly entries = vi.fn((): [string, unknown][] => [...this.revisions.keys()].map((name) => [name, 1]));
  public readonly names: SharedDataStore;
  private baseRevision = 0;
  private revision = 0;

  public constructor(names: readonly string[]) {
    for (const name of names) {
      this.add(name);
    }
    const getRevision = (): number => this.revision;
    this.names = strictProxy<SharedDataStore>({
      changedKeys: (since) => since < this.baseRevision ? null : [...this.revisions].filter(([, revision]) => revision > since).map(([name]) => name),
      entries: this.entries,
      get revision() {
        return getRevision();
      },
      synchronize: noopAsync
    });
  }

  public add(name: string): void {
    this.revision++;
    this.revisions.set(name, this.revision);
  }

  public rebuild(): void {
    this.revision++;
    this.baseRevision = this.revision;
  }
}

function createStorage(store: FakeNamesStore, read: IndexStorage['read']): SharedPropertyStorage {
  return new SharedPropertyStorage({ local: { read, write: noopAsync, writeChanges: noopAsync }, names: store.names });
}

function parse(json: null | string): unknown {
  return JSON.parse(json ?? 'null');
}

describe('SharedPropertyStorage', () => {
  it('should answer only the names registered since the previous read, never reading the cached values', async () => {
    const store = new FakeNamesStore(['alpha', 'bravo']);
    const read = vi.fn<IndexStorage['read']>().mockResolvedValue(JSON.stringify({ properties: { alpha: { 'A.md': ['value'] } }, version: 1 }));
    const storage = createStorage(store, read);
    expect(parse(await storage.read())).toEqual({ properties: { alpha: { 'A.md': ['value'] }, bravo: {} }, version: 1 });
    expect(await storage.readChanges()).toBeNull();
    store.add('charlie');
    expect(parse(await storage.readChanges())).toEqual({ properties: { charlie: {} }, version: 1 });
    expect(await storage.readChanges()).toBeNull();
    expect(read).toHaveBeenCalledOnce();
    expect(store.entries).toHaveBeenCalledOnce();
  });

  it('should answer every name once the names store was rebuilt', async () => {
    const store = new FakeNamesStore(['alpha']);
    const storage = createStorage(store, () => Promise.resolve(null));
    await storage.read();
    store.add('bravo');
    store.rebuild();
    expect(parse(await storage.readChanges())).toEqual({ properties: { alpha: {}, bravo: {} }, version: 1 });
    expect(await storage.readChanges()).toBeNull();
  });

  it('should answer every name when nothing was read before', async () => {
    const read = vi.fn<IndexStorage['read']>();
    const storage = createStorage(new FakeNamesStore(['alpha']), read);
    expect(parse(await storage.readChanges())).toEqual({ properties: { alpha: {} }, version: 1 });
    expect(read).not.toHaveBeenCalled();
  });
});
