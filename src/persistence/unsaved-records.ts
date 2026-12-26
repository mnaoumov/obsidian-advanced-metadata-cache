import type { IndexedFileRecord } from '@mnaoumov/obsidian-lib/components/incremental-file-index-component';

/**
 * What a save has to write: the records that differ from the saved ones, and the paths that lost theirs.
 */
export interface RecordChanges<T> {
  readonly changedRecords: ReadonlyMap<string, IndexedFileRecord<T>>;
  readonly removedPaths: readonly string[];
}

interface SaveRecordChangesParams<T> {
  readonly records: ReadonlyMap<string, IndexedFileRecord<T>>;
  readonly unsavedRecords: UnsavedRecords<T>;
  readonly version: number;
  readonly writeChanges: (json: string) => Promise<void>;
}

/**
 * Remembers which per-note records of an index were touched since its last save, so a save looks at those alone.
 *
 * It holds the saved records themselves, which the index holds too as long as they are current: a note scanned again
 * with the same result is then not written again.
 */
export class UnsavedRecords<T> {
  private savedRecords = new Map<string, IndexedFileRecord<T>>();
  private readonly unsavedPaths = new Set<string>();

  /**
   * Marks a note whose record was set or removed.
   *
   * @param path - The note's path.
   */
  public mark(path: string): void {
    this.unsavedPaths.add(path);
  }

  /**
   * Starts from the records just read. Each is unsaved until the next save has seen that the index took it over, because
   * a note deleted while nothing watched is never reported. A note marked while they were read stays marked.
   *
   * @param savedRecords - The saved records by path.
   */
  public reset(savedRecords: ReadonlyMap<string, IndexedFileRecord<T>>): void {
    this.savedRecords = new Map(savedRecords);
    for (const path of savedRecords.keys()) {
      this.unsavedPaths.add(path);
    }
  }

  /**
   * Takes back changes whose write failed. What the storage holds for them is not known, so the next save writes them
   * whatever they are by then.
   *
   * @param changes - What {@link UnsavedRecords.takeChanges} returned.
   */
  public restoreChanges(changes: RecordChanges<T>): void {
    for (const path of [...changes.changedRecords.keys(), ...changes.removedPaths]) {
      this.savedRecords.delete(path);
      this.unsavedPaths.add(path);
    }
  }

  /**
   * Lists what changed since the last call, and counts it as saved.
   *
   * @param records - The index's current records.
   * @returns The changes.
   */
  public takeChanges(records: ReadonlyMap<string, IndexedFileRecord<T>>): RecordChanges<T> {
    const changedRecords = new Map<string, IndexedFileRecord<T>>();
    const removedPaths: string[] = [];
    for (const path of this.unsavedPaths) {
      const record = records.get(path);
      if (!record) {
        removedPaths.push(path);
        this.savedRecords.delete(path);
        continue;
      }
      const savedRecord = this.savedRecords.get(path);
      if (!savedRecord || !areSameRecords(savedRecord, record)) {
        changedRecords.set(path, record);
      }
      this.savedRecords.set(path, record);
    }
    this.unsavedPaths.clear();
    return { changedRecords, removedPaths };
  }
}

/**
 * Writes the changed records of an index, or nothing when none changed.
 *
 * The JSON is built synchronously, before the first `await`, so a caller may clear the index straight after.
 *
 * @param params - The records, what tracks them, and where they go.
 */
export async function saveRecordChanges<T>(params: SaveRecordChangesParams<T>): Promise<void> {
  const changes = params.unsavedRecords.takeChanges(params.records);
  if (changes.changedRecords.size === 0 && changes.removedPaths.length === 0) {
    return;
  }
  try {
    await params.writeChanges(JSON.stringify({ notes: Object.fromEntries(changes.changedRecords), removed: changes.removedPaths, version: params.version }));
  } catch (error) {
    params.unsavedRecords.restoreChanges(changes);
    throw error;
  }
}

function areSameRecords<T>(record1: IndexedFileRecord<T>, record2: IndexedFileRecord<T>): boolean {
  return record1 === record2
    || (record1.mtime === record2.mtime && record1.size === record2.size && JSON.stringify(record1.record) === JSON.stringify(record2.record));
}
