import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import type { NoteHeadingTimes } from '../modules/headings/heading-times-index.ts';
import type { IndexStorage } from './index-storage.ts';

import {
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

 * Per-writer snapshots retain concurrent observations instead of overwriting another device's times.

 */
export class SharedHeadingStorage implements IndexStorage {
  private checkpoint = new Map<string, string>();
  private readonly epochs = new Map<string, number>();
  private readonly params: SharedHeadingStorageConstructorParams;
  /**
   * The path of every shared record key read so far, so a record that disappears can name its path.
   */
  private readonly paths = new Map<string, string>();
  private queue: Promise<void> = noopAsync();
  private readonly removedPaths = new Set<string>();
  /**
   * What the previous read saw of each shared record, by key: its writer's `changedAt` and `resetAt`.
   */
  private stamps = new Map<string, string>();

  private time = 0;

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
    const records = await this.readObservations();
    const notes = mergeHeadingObservations(records.map(([, observation]) => observation));
    this.checkpoint = new Map(Object.entries(notes).map(([path, note]) => [path, JSON.stringify(note)]));
    this.stamps = new Map(records.map(([key, observation]) => [key, getObservationStamp(observation)]));
    return JSON.stringify({ notes, version: 1 });
  }

  /**
   * Reads only the paths whose observations changed since the previous read, so a periodic synchronize of a vault
   * with tens of thousands of tracked notes does not merge and serialize every one of them again.
   *
   * @returns The changed notes and the paths no longer observed, or `null` when nothing changed.
   */
  public async readChanges(): Promise<null | string> {
    const records = await this.readObservations();
    const stamps = new Map(records.map(([key, observation]) => [key, getObservationStamp(observation)]));
    const changedPaths = new Set<string>();
    for (const [key, observation] of records) {
      if (this.stamps.get(key) !== stamps.get(key)) {
        changedPaths.add(observation.path);
      }
    }
    for (const key of this.stamps.keys()) {
      if (stamps.has(key)) {
        continue;
      }

      changedPaths.add(ensureNonNullable(this.paths.get(key)));
    }
    this.stamps = stamps;
    if (changedPaths.size === 0) {
      return null;
    }
    const notes = mergeHeadingObservations(records.flatMap(([, observation]) => changedPaths.has(observation.path) ? [observation] : []));
    const removed = [...changedPaths].filter((path) => !Object.hasOwn(notes, path));
    for (const [path, note] of Object.entries(notes)) {
      this.checkpoint.set(path, JSON.stringify(note));
    }
    for (const path of removed) {
      this.checkpoint.delete(path);
    }
    return JSON.stringify({ notes, removed, version: 1 });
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
    const epochs = new Map(this.epochs);
    const removedPaths = [...this.removedPaths];
    const operation = this.queue.then(async () => {
      const writes = [...next].filter(([path, note]) => note !== this.checkpoint.get(path)).map(([path, note]): [string, HeadingObservation] => [
        JSON.stringify([this.params.device, path]),
        { changedAt: this.tick(), note: JSON.parse(note) as NoteHeadingTimes, path, resetAt: epochs.get(path) ?? 0 }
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

  private async readObservations(): Promise<[string, HeadingObservation][]> {
    await this.queue;
    await this.params.shared.synchronize();
    const records = this.params.shared.entries().flatMap(([key, value]): [string, HeadingObservation][] => isHeadingObservation(value) ? [[key, value]] : []);
    for (const [key, observation] of records) {
      this.time = Math.max(this.time, observation.changedAt, observation.resetAt);
      this.epochs.set(observation.path, Math.max(this.epochs.get(observation.path) ?? 0, observation.resetAt));
      this.paths.set(key, observation.path);
    }
    return records;
  }

  private tick(): number {
    this.time = Math.max(Date.now(), this.time + 1);
    return this.time;
  }
}

/**
 * Resolves concurrent first observations and ignores snapshots from a deleted/recreated incarnation.
 */
export function mergeHeadingObservations(observations: readonly HeadingObservation[]): Record<string, NoteHeadingTimes> {
  const groups = new Map<string, HeadingObservation[]>();
  for (const observation of observations) {
    const group = groups.get(observation.path) ?? [];
    group.push(observation);
    groups.set(observation.path, group);
  }
  const notes: Record<string, NoteHeadingTimes> = {};
  for (const [path, group] of groups) {
    const epoch = Math.max(...group.map((entry) => entry.resetAt));
    const active = group.filter((entry): entry is ActiveHeadingObservation => entry.resetAt === epoch && entry.note !== null).sort((left, right) => right.note.mtime - left.note.mtime || right.changedAt - left.changedAt || compareObservation(left, right));
    let note = active[0]?.note;
    if (!note) {
      continue;
    }
    for (const observation of active.slice(1)) {
      note = mergeHeadingNotes(note, observation.note);
    }
    notes[path] = note;
  }
  return notes;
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
