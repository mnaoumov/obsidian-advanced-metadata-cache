import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { forEachInTimeSlices } from '@mnaoumov/obsidian-lib/data-stores/time-slices';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import type { NoteHeadingTimes } from '../modules/headings/heading-times-index.ts';
import type { PartialIndexStorage } from './index-storage.ts';

import {
  ensureHeadingIds,
  isNoteHeadingTimes,
  mergeHeadingNotes,
  parsePersistedHeadingTimes
} from '../modules/headings/heading-times-index.ts';

/**

 * One writer's latest observation of one path, including its incarnation boundary.

 */
export interface HeadingObservation {
  readonly changedAt: number;
  readonly note: NoteHeadingTimes | null;
  readonly path: string;
  readonly resetAt: number;
}

interface ActiveHeadingObservation extends HeadingObservation {
  readonly note: NoteHeadingTimes;
}

interface SharedHeadingStorageConstructorParams {
  readonly device: string;
  readonly shared: SharedDataStore;
}

/**
 * What the previous read saw of one shared record: whose history it is, and its writer's `changedAt` and `resetAt`.
 */
interface TrackedRecord {
  readonly path: string;
  readonly stamp: string;
}

/**

 * Per-writer snapshots retain concurrent observations instead of overwriting another device's times.

 */
export class SharedHeadingStorage implements PartialIndexStorage {
  private checkpoint = new Map<string, string>();
  private readonly epochs = new Map<string, number>();
  /**
   * The keys of every tracked record of a path: a path is merged from all its writers' records, changed or not.
   */
  private readonly keysByPath = new Map<string, Set<string>>();
  /**
   * The shared store's revision at the previous read, or `null` before the first one.
   */
  private lastRevision: null | number = null;
  private readonly params: SharedHeadingStorageConstructorParams;
  private queue: Promise<void> = noopAsync();
  private readonly removedPaths = new Set<string>();
  private time = 0;
  /**
   * Every valid shared record the previous read saw, by key.
   */
  private readonly trackedRecords = new Map<string, TrackedRecord>();

  public constructor(params: SharedHeadingStorageConstructorParams) {
    this.params = params;
  }

  public forget(path: string): void {
    this.epochs.set(path, this.tick());
    this.removedPaths.add(path);
    this.checkpoint.delete(path);
  }

  public getWriterId(): Promise<string> {
    return Promise.resolve(this.params.device);
  }

  /**

   * Imports observations without replacing live records or resurrecting deleted incarnations.

   */
  public async importLegacy(json: string): Promise<void> {
    const persisted = parsePersistedHeadingTimes(json);
    if (!persisted) {
      throw new Error('Invalid legacy heading history');
    }
    await this.params.shared.setMany(
      Object.entries(persisted.notes).map(([path, note]) => [
        JSON.stringify([this.params.device, 'legacy', path]),
        { changedAt: 0, note: { ...note, headings: note.headings.map((heading) => ({ ...heading })) }, path, resetAt: 0 }
      ])
    );
  }

  public async read(): Promise<string> {
    return JSON.stringify({ notes: Object.fromEntries(await this.readNotes()), version: 1 });
  }

  /**
   * Reads only the paths whose observations changed since the previous read, so a periodic synchronize of a vault
   * with tens of thousands of tracked notes does not clone, merge and serialize every one of them again. While the
   * shared store's revision stands still it reads no record at all.
   *
   * @returns The changed notes and the paths no longer observed, or `null` when nothing changed.
   */
  public async readChanges(): Promise<null | string> {
    await this.synchronizeShared();
    const { shared } = this.params;
    if (shared.revision === this.lastRevision) {
      return null;
    }
    const changedPaths = new Set<string>();
    for (const [key, value] of this.readChangedEntries()) {
      this.trackChange(key, value, changedPaths);
    }
    this.lastRevision = shared.revision;
    if (changedPaths.size === 0) {
      return null;
    }
    const keys = [...changedPaths].flatMap((path) => [...(this.keysByPath.get(path) ?? [])]);
    // Only the keys of valid observations are tracked, and nothing awaits between tracking them and this read.
    const notes = mergeHeadingObservations(keys.map((key) => shared.get(key) as HeadingObservation));
    const removed = [...changedPaths].filter((path) => !Object.hasOwn(notes, path));
    for (const [path, note] of Object.entries(notes)) {
      this.checkpoint.set(path, JSON.stringify(note));
    }
    for (const path of removed) {
      this.checkpoint.delete(path);
    }
    return JSON.stringify({ notes, removed, version: 1 });
  }

  /**
   * Reads every record in time slices. The caller lets no other operation of this storage run meanwhile.
   *
   * @returns The merged notes by path, each heading with an id.
   */
  public async readNotes(): Promise<ReadonlyMap<string, NoteHeadingTimes>> {
    await this.synchronizeShared();
    const { shared } = this.params;
    // Taken before the records are: a change that lands while they are copied is then read as a change, not missed.
    const revision = shared.revision;
    const entries = await shared.entriesInTimeSlices();
    this.trackedRecords.clear();
    this.keysByPath.clear();
    const observationsByPath = new Map<string, HeadingObservation[]>();
    await forEachInTimeSlices(entries, ([key, value]) => {
      if (!isHeadingObservation(value)) {
        return;
      }

      this.track(key, value);
      addObservation(observationsByPath, value);
    });
    const checkpoint = new Map<string, string>();
    const notes = new Map<string, NoteHeadingTimes>();
    await forEachInTimeSlices(observationsByPath, ([path, observations]) => {
      const note = mergePathObservations(observations);
      if (!note) {
        return;
      }

      checkpoint.set(path, JSON.stringify(note));
      notes.set(path, ensureHeadingIds(note));
    });
    this.checkpoint = checkpoint;
    this.lastRevision = revision;
    return notes;
  }

  public reset(path: string): void {
    if (!this.checkpoint.has(path) && !this.epochs.has(path)) {
      return;
    }
    this.epochs.set(path, this.tick());
    this.checkpoint.delete(path);
    this.removedPaths.delete(path);
  }

  public async write(json: string): Promise<void> {
    await this.commit(json, false);
  }

  public async writeChanges(json: string): Promise<void> {
    await this.commit(json, true);
  }

  private async commit(json: string, isPartial: boolean): Promise<void> {
    const persisted = parsePersistedHeadingTimes(json);
    if (!persisted) {
      throw new Error('Invalid heading history checkpoint');
    }
    const next = new Map(Object.entries(persisted.notes).map(([path, note]) => [path, JSON.stringify(note)]));
    const removedPaths = [...this.removedPaths];
    // Taken now, because a later event may move them before the queue gets here. Of these paths alone: the map holds every path ever tracked, and copying it at each save cost megabytes of garbage.
    const epochs = new Map([...next.keys(), ...removedPaths].map((path) => [path, this.epochs.get(path) ?? 0]));
    const operation = this.queue.then(async () => {
      const writes = [...next].filter(([path, note]) => note !== this.checkpoint.get(path)).map(([path, note]): [string, HeadingObservation] => [
        JSON.stringify([this.params.device, path]),
        { changedAt: this.tick(), note: JSON.parse(note) as NoteHeadingTimes, path, resetAt: ensureNonNullable(epochs.get(path)) }
      ]);
      for (const path of removedPaths) {
        if (next.has(path)) {
          continue;
        }

        writes.push([JSON.stringify([this.params.device, path]), { changedAt: this.tick(), note: null, path, resetAt: ensureNonNullable(epochs.get(path)) }]);
      }
      if (writes.length > 0) {
        await this.params.shared.setMany(writes.map(([key, value]) => [key, { ...value, note: value.note === null ? null : { ...value.note, headings: value.note.headings.map((heading) => ({ ...heading })) } }]));
      }
      if (isPartial) {
        for (const [path, note] of next) {
          this.checkpoint.set(path, note);
        }
      } else {
        this.checkpoint = next;
      }
      for (const path of removedPaths) {
        this.removedPaths.delete(path);
        if (!next.has(path)) {
          this.checkpoint.delete(path);
        }
      }
    });
    this.queue = operation.catch(() => undefined);
    await operation;
  }

  /**
   * Reads the records whose keys changed since the previous read, or every record when the shared store cannot name
   * them, because it was rebuilt since or nothing was read yet.
   *
   * @returns The records by key, `undefined` for one that is gone.
   */
  private readChangedEntries(): [string, unknown][] {
    const { shared } = this.params;
    const changedKeys = this.lastRevision === null ? null : shared.changedKeys(this.lastRevision);
    if (changedKeys) {
      return changedKeys.map((key) => [key, shared.get(key)]);
    }
    const entries = shared.entries();
    const liveKeys = new Set(entries.map(([key]) => key));
    const goneKeys = [...this.trackedRecords.keys()].filter((key) => !liveKeys.has(key));
    return [...entries, ...goneKeys.map((key): [string, unknown] => [key, undefined])];
  }

  private async synchronizeShared(): Promise<void> {
    await this.queue;
    await this.params.shared.synchronize();
  }

  private tick(): number {
    this.time = Math.max(Date.now(), this.time + 1);
    return this.time;
  }

  private track(key: string, observation: HeadingObservation): void {
    const { changedAt, path, resetAt } = observation;
    this.time = Math.max(this.time, changedAt, resetAt);
    this.epochs.set(path, Math.max(this.epochs.get(path) ?? 0, resetAt));
    this.trackedRecords.set(key, { path, stamp: getObservationStamp(observation) });
    const keys = this.keysByPath.get(path) ?? new Set();
    keys.add(key);
    this.keysByPath.set(path, keys);
  }

  /**
   * Tracks a record as it now stands and names the paths it changes.
   *
   * @param key - The record's key.
   * @param value - Its value, or `undefined` when it is gone.
   * @param changedPaths - Gains the path the record belongs to, and the one it belonged to before.
   */
  private trackChange(key: string, value: unknown, changedPaths: Set<string>): void {
    const previous = this.trackedRecords.get(key);
    const observation = isHeadingObservation(value) ? value : null;
    if (observation && previous?.stamp === getObservationStamp(observation) && previous.path === observation.path) {
      return;
    }
    if (previous) {
      changedPaths.add(previous.path);
      this.untrack(key, previous.path);
    }
    if (!observation) {
      return;
    }
    changedPaths.add(observation.path);
    this.track(key, observation);
  }

  private untrack(key: string, path: string): void {
    this.trackedRecords.delete(key);
    const keys = ensureNonNullable(this.keysByPath.get(path));
    keys.delete(key);
    if (keys.size === 0) {
      this.keysByPath.delete(path);
    }
  }
}

/**
 * Resolves concurrent first observations and ignores snapshots from a deleted/recreated incarnation.
 */
export function mergeHeadingObservations(observations: readonly HeadingObservation[]): Record<string, NoteHeadingTimes> {
  const observationsByPath = new Map<string, HeadingObservation[]>();
  for (const observation of observations) {
    addObservation(observationsByPath, observation);
  }
  const notes: Record<string, NoteHeadingTimes> = {};
  for (const [path, pathObservations] of observationsByPath) {
    const note = mergePathObservations(pathObservations);
    if (note) {
      notes[path] = note;
    }
  }
  return notes;
}

function addObservation(observationsByPath: Map<string, HeadingObservation[]>, observation: HeadingObservation): void {
  const observations = observationsByPath.get(observation.path) ?? [];
  observations.push(observation);
  observationsByPath.set(observation.path, observations);
}

function compareObservation(left: HeadingObservation, right: HeadingObservation): number {
  const leftJson = JSON.stringify(left);
  const rightJson = JSON.stringify(right);
  return leftJson === rightJson ? 0 : (leftJson < rightJson ? -1 : 1);
}

/**
 * A record's writer stamps every value with a fresh `changedAt`, so the pair changes whenever the value does.
 *
 * @param observation - The record.
 * @returns Its stamp.
 */
function getObservationStamp(observation: HeadingObservation): string {
  return `${String(observation.changedAt)}:${String(observation.resetAt)}`;
}

function isHeadingObservation(value: unknown): value is HeadingObservation {
  return typeof value === 'object' && value !== null && ('path' in value) && typeof value.path === 'string' && ('changedAt' in value) && typeof value.changedAt === 'number' && Number.isFinite(value.changedAt) && ('resetAt' in value) && typeof value.resetAt === 'number' && Number.isFinite(value.resetAt) && ('note' in value) && (value.note === null || isNoteHeadingTimes(value.note));
}

/**
 * Merges every writer's observation of one path.
 *
 * @param observations - The path's observations.
 * @returns The merged note, or `null` when its latest incarnation is deleted.
 */
function mergePathObservations(observations: readonly HeadingObservation[]): NoteHeadingTimes | null {
  const epoch = Math.max(...observations.map((entry) => entry.resetAt));
  const active = observations.filter((entry): entry is ActiveHeadingObservation => entry.resetAt === epoch && entry.note !== null).sort((left, right) => right.note.mtime - left.note.mtime || right.changedAt - left.changedAt || compareObservation(left, right));
  let note = active[0]?.note;
  if (!note) {
    return null;
  }
  for (const observation of active.slice(1)) {
    note = mergeHeadingNotes(note, observation.note);
  }
  return note;
}
