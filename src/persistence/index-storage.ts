import type { NoteHeadingTimes } from '../modules/headings/heading-times-index.ts';

/**
 * Persistence boundary for an index's versioned interchange format.
 */
export interface IndexStorage {
  /**
   * Releases connections after pending writes.
   */
  readonly close?: () => Promise<void>;
  /**
   * Explicitly deletes a tracked note; absence from a stale snapshot is never deletion.
   */
  readonly forget?: (path: string) => void;
  /**
   * Names this device among the writers of a shared store, or `null` when the storage has no writers of its own.
   */
  readonly getWriterId?: () => Promise<null | string>;
  /**
   * Reads a saved index, or `null` when none exists.
   */
  readonly read: () => Promise<null | string>;
  /**
   * Reads only what changed since the previous read: the shape {@link read} returns, holding just the changed notes,
   * plus a `removed` list of the paths no longer present. A property storage answers just the newly registered names,
   * with no values. `null` when nothing changed. A storage without it is read whole.
   */
  readonly readChanges?: () => Promise<null | string>;
  /**
   * Reads the saved heading times as {@link read} does, but as objects by note path and in time slices, so opening a
   * large index does not hold the main thread. `null` when the storage holds another index. A storage without it is read
   * through {@link read}.
   */
  readonly readNotes?: () => Promise<null | ReadonlyMap<string, NoteHeadingTimes>>;
  /**
   * Starts a new note incarnation at a reused path.
   */
  readonly reset?: (path: string) => void;
  /**
   * Commits an index before resolving.
   */
  readonly write: (json: string) => Promise<void>;
  /**
   * Commits only the notes the JSON holds and leaves every other saved note as it is. A storage without it is written
   * whole. A storage of local records takes a `removed` list too, of the notes (or property and note pairs) to drop.
   */
  readonly writeChanges?: (json: string) => Promise<void>;
}

/**
 * A storage whose saves can carry the changes alone.
 */
export interface PartialIndexStorage extends IndexStorage {
  readonly writeChanges: (json: string) => Promise<void>;
}
