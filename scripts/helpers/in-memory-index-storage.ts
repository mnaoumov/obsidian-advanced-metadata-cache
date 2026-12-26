import type { LocalDataStore } from '@mnaoumov/obsidian-lib/data-stores/local-data-store';
import type { Mock } from 'vitest';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { vi } from 'vitest';

import { LocalIndexStorage } from '../../src/persistence/local-index-storage.ts';

/**
 * A local index storage whose records are held in memory.
 */
export interface InMemoryIndexStorage {
  /**
   * The store's only way to write, so its calls say what each save wrote.
   */
  readonly commit: Mock<LocalDataStore['commit']>;
  /**
   * The records written so far.
   */
  readonly records: Map<string, unknown>;
  readonly storage: LocalIndexStorage;
}

/**
 * Creates a local index storage over an in-memory store.
 *
 * @param kind - The index kind.
 * @returns The storage, its records and its commits.
 */
export function createInMemoryIndexStorage(kind: ConstructorParameters<typeof LocalIndexStorage>[0]['kind']): InMemoryIndexStorage {
  const records = new Map<string>();
  const commit = vi.fn<LocalDataStore['commit']>(({ entries, removedKeys = [], shouldClear }) => {
    if (shouldClear) {
      records.clear();
    }
    for (const key of removedKeys) {
      records.delete(key);
    }
    for (const [key, value] of entries) {
      records.set(key, value);
    }
    return noopAsync();
  });
  const local = strictProxy<LocalDataStore>({ commit, entries: () => Promise.resolve([...records]) });
  return { commit, records, storage: new LocalIndexStorage({ kind, local }) };
}
