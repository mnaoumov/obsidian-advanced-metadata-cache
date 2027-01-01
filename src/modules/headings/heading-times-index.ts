/**
 * @file
 *
 * The state behind the `Headings` module: for each tracked note, its headings as last parsed and when each
 * was created, last modified and last seen.
 *
 * Kept in shared observation journals with a local IndexedDB replica, never in the note. A note is tracked from the first
 * time it is opened, changed or created while the module is on, so a vault nobody is working in costs
 * nothing and there is no up-front walk of it. A heading that was already there when its note started
 * being tracked has `created` and `modified` of `null`: the plugin did not see it happen, and a guessed
 * time would be one a sort trusts.
 *
 * Owned by the plugin rather than by the module's component, like the title index, because the published
 * API reads it for the plugin's whole life; it gates itself on the module's toggle.
 */

import type {
  App,
  TFile
} from 'obsidian';

import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import type { IndexStorage } from '../../persistence/index-storage.ts';
import type { HeadingTimes } from '../../plugin-api.ts';
import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingSnapshot } from './heading-snapshot.ts';

import { FileIndexStorage } from '../../persistence/file-index-storage.ts';
import {
  assignHeadingIds,
  isHeadingId
} from './heading-ids.ts';
import { matchHeadings } from './heading-snapshot.ts';

/**
 * One tracked heading: its last parse, its three times and the time spent on it.
 */
export interface HeadingTimesRecord extends HeadingSnapshot {
  readonly created: null | number;

  /**
   * The heading's stable id, unique within its note and carried across edits like `created` (see `heading-ids.ts`).
   * A record saved before ids existed has none; {@link parsePersistedHeadingTimes} gives it one.
   */
  readonly id: string;
  readonly modified: null | number;
  readonly seen: null | number;

  /**
   * How long the heading's own section has been on screen, per device. Absent until it has been; a record saved before
   * it existed has none either.
   */
  readonly spent?: SpentByDevice;
}

/**
 * A heading's times with its stable id, or `null` when its note is not tracked yet.
 */
export interface HeadingTimesWithId extends HeadingTimes {
  readonly id: null | string;
}

/**
 * One tracked note.
 */
export interface NoteHeadingTimes {
  /**
   * The note's headings as last parsed, in document order.
   */
  readonly headings: readonly HeadingTimesRecord[];

  /**
   * The note's `mtime` when they were parsed: a note whose `mtime` has moved since was changed while
   * nothing was watching.
   */
  readonly mtime: number;
}

/**
 * What {@link HeadingTimesIndex.setCreated} did.
 */
export type SetCreatedResult = 'later' | 'set' | 'unchanged' | 'untracked';

/**
 * How long a heading's section has been on screen, in milliseconds, per device that saw it: a grow-only counter, so
 * merging two devices' observations keeps each device's own time once ({@link mergeHeadingNotes}).
 */
export type SpentByDevice = Readonly<Record<string, number>>;

interface AdvanceHeadingTimesParams {
  /**
   * The `created` times the note's properties give its anchored headings, keyed by heading id. They win over every
   * other source, so a time the user corrected in the note is the one answered.
   */
  readonly anchoredCreated?: ReadonlyMap<string, number> | undefined;

  /**
   * The usable in-note anchor id of each heading of the new parse (`^charlie-delta` on the line after it), or `null`,
   * in the same order as the snapshots: a heading carrying one is that heading, whatever its text did.
   */
  readonly anchorIds?: readonly (null | string)[] | undefined;

  /**
   * The `created` times of anchored headings that recently left another note, keyed by heading id, for a section
   * moved here with its anchor.
   */
  readonly carriedCreated?: ReadonlyMap<string, number> | undefined;

  /**
   * The note's records before this parse, or `null` when the note was not tracked yet.
   */
  readonly previous: null | readonly HeadingTimesRecord[];
  readonly snapshots: readonly HeadingSnapshot[];
  readonly time: number;
}

interface DeferredChange {
  /**
   * Applies the change, once the saved notes are read.
   */
  readonly apply: () => void;
  /**
   * The note the change is the creation of. Absent for any other change.
   */
  readonly createdPath?: string;
  /**
   * The note the change is a parse of. Absent for any other change.
   */
  readonly parsedPath?: string;
  /**
   * The note or folder the change deletes or moves away. Absent for any other change.
   */
  readonly vacatedPath?: string;
}

interface HeadingTimesChanges extends PersistedHeadingTimes {
  readonly removed: readonly string[];
}

interface HeadingTimesIndexAddSpentParams {
  /**
   * How long the range was on screen, in milliseconds.
   */
  readonly duration: number;
  readonly fromLine: number;
  readonly path: string;
  readonly toLine: number;
}

interface HeadingTimesIndexConstructorParams {
  readonly app: App;
  readonly getDataFilePath: () => string;
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly storage?: IndexStorage;
}

interface HeadingTimesIndexMarkSeenParams {
  readonly fromLine: number;
  readonly path: string;
  readonly time: number;
  readonly toLine: number;
}

interface HeadingTimesIndexRecordParams {
  readonly anchoredCreated?: ReadonlyMap<string, number> | undefined;
  readonly anchorIds?: readonly (null | string)[] | undefined;
  readonly mtime: number;
  readonly path: string;
  readonly snapshots: readonly HeadingSnapshot[];
  readonly time: number;
}

interface HeadingTimesIndexSetCreatedParams {
  readonly headingIndex: number;
  readonly path: string;
  readonly time: number;
}

interface PersistedHeadingTimes {
  readonly notes: Record<string, NoteHeadingTimes>;
  readonly version: typeof PERSISTED_VERSION;
}

/**
 * A record as saved: one saved before ids existed has no id.
 */
interface SavedHeadingTimesRecord extends HeadingSnapshot {
  readonly created: null | number;
  readonly id?: string;
  readonly modified: null | number;
  readonly seen: null | number;
  readonly spent?: SpentByDevice;
}

/**
 * What one save writes, captured when it is requested. The notes are shared with the index rather than copied, since a
 * note is replaced and never changed in place, so a queued request costs a map of references, not a serialization.
 */
interface SaveRequest {
  readonly isPartial: boolean;
  readonly notes: ReadonlyMap<string, NoteHeadingTimes>;
  readonly revision: number;
}

const PERSISTED_VERSION = 1;

/**
 * How many headings that left their note are remembered for a section moved into another note with its anchor.
 */
const RETIRED_CREATED_LIMIT = 1000;

const EMPTY_TIMES: ReadonlyMap<string, number> = new Map();

/**
 * How far a heading's `seen` time must have fallen behind before a poll moves it again. The editor is
 * polled every 2 s, and every change of the index is a write of a shared journal into the vault, so a
 * `seen` moved at every poll wrote a journal file every few seconds for as long as a note stayed open,
 * and every write was a vault event that refreshed the backlink panels (issue #1). A first sighting is
 * always stamped at once.
 */
export const SEEN_RESOLUTION_IN_MILLISECONDS = 300_000;

/**
 * How much time spent on a note's headings is held in memory before it is written into their records. Like
 * {@link SEEN_RESOLUTION_IN_MILLISECONDS}, it keeps an open note from writing a journal at every poll; the time held is
 * answered all the same, and written when the screen moves to another note and before the module's last save.
 */
export const SPENT_RESOLUTION_IN_MILLISECONDS = 300_000;

/**
 * The device key of time spent recorded before the storage named this device: a storage with no writers of its own.
 */
export const LOCAL_DEVICE_ID = 'local';

/**
 * The `spent` property of a merged record: absent when neither observation has one.
 */
interface MergedSpent {
  readonly spent?: SpentByDevice;
}

/**
 * Answers when a note's headings were created, modified and seen.
 */
export class HeadingTimesIndex {
  /**
   * Whether the last {@link load} failed, so the saved notes are still unread and every change is still held back.
   *
   * @returns `true` until another {@link load} starts or the index is cleared.
   */
  public get hasLoadFailed(): boolean {
    return this.hasLoadFailedValue;
  }

  /**
   * Whether anything changed since the last save.
   */
  public get isDirty(): boolean {
    return this.isDirtyValue;
  }

  /**
   * Whether the saved notes are still to be read, so the index holds none yet.
   *
   * @returns `true` from the start of a {@link load} until one succeeds.
   */
  public get isLoading(): boolean {
    return this.deferredChanges !== null;
  }

  private activeSave: null | Promise<void> = null;
  private activeSynchronize: null | Promise<void> = null;
  private readonly app: App;
  /**
   * The changes held back until the saved notes are read, in the order they arrived, or `null` once they are. A failed
   * load leaves them here for the next one.
   */
  private deferredChanges: DeferredChange[] | null = null;
  /**
   * This device's key in each heading's {@link SpentByDevice}, named by the storage on load.
   */
  private deviceId = LOCAL_DEVICE_ID;
  private generation = 0;
  private readonly getDataFilePath: () => string;
  private hasLoadFailedValue = false;
  private isDirtyValue = false;
  private readonly notes = new Map<string, NoteHeadingTimes>();
  private readonly pathRevisions = new Map<string, number>();
  private pendingSave: null | Promise<void> = null;
  private pendingSaveRequest: null | SaveRequest = null;
  /**
   * Time spent not written into the records yet, by note path, then by heading id.
   */
  private readonly pendingSpent = new Map<string, Map<string, number>>();
  private pendingSynchronize: null | Promise<void> = null;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  /**
   * The `created` times of headings that recently left a note, keyed by heading id, oldest first. Memory only: a
   * section cut from one note and pasted into another is pasted within a session.
   */
  private readonly retiredCreated = new Map<string, number>();
  private revision = 0;
  /**
   * The revision the last completed save captured: every path changed at or before it is in the storage.
   */
  private savedRevision = 0;
  private readonly storage: IndexStorage;

  public constructor(params: HeadingTimesIndexConstructorParams) {
    this.app = params.app;
    this.getDataFilePath = params.getDataFilePath;
    this.storage = params.storage ?? new FileIndexStorage({ adapter: this.app.vault.adapter, getPath: this.getDataFilePath });
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Ends a load in flight, or one that failed, before the saved notes are read, so that {@link save} can write what arrived during it.
   *
   * A parse is kept only for a note created meanwhile. Any other note may have saved records, which a parse recorded
   * without them would replace; its `mtime` tells the next load that it changed. A created note may have saved records
   * too, when sync delivered its history first. So unless its path was seen to be vacated, it starts no new incarnation,
   * which would retire the history every other device recorded. A storage that is written as a whole keeps nothing,
   * because the index does not hold the notes it has saved. Does nothing outside a load.
   */
  public abandonLoad(): void {
    const deferredChanges = this.deferredChanges;
    if (!deferredChanges) {
      return;
    }

    this.generation++;
    this.deferredChanges = null;
    this.hasLoadFailedValue = false;
    if (!this.storage.writeChanges) {
      return;
    }

    const vacatedPaths: string[] = [];
    for (const { apply, createdPath, parsedPath, vacatedPath } of deferredChanges) {
      if (vacatedPath !== undefined) {
        vacatedPaths.push(vacatedPath);
      }

      if (createdPath !== undefined && vacatedPaths.every((path) => !(createdPath === path || createdPath.startsWith(`${path}/`)))) {
        // With no parse after it, a merge puts any other device's record first, and the next catch-up reads the note.
        this.set(createdPath, { headings: [], mtime: 0 });
      } else if (parsedPath === undefined || this.notes.has(parsedPath)) {
        apply();
      }
    }
  }

  /**
   * Adds time spent to every heading whose own section overlaps a line range, split among them by how many of the
   * range's lines each holds, so the times of a note's headings add up to the time it was on screen. Lines before the
   * first heading belong to no heading. The time is held in memory and written into the records once the note holds
   * {@link SPENT_RESOLUTION_IN_MILLISECONDS} of it.
   *
   * @param params - The note, the range and how long it was on screen.
   * @returns Whether the records changed, so a save is due.
   */
  public addSpent(params: HeadingTimesIndexAddSpentParams): boolean {
    const { duration, fromLine, path, toLine } = params;
    const note = this.notes.get(path);

    if (!note || duration <= 0) {
      return false;
    }

    const shares = note.headings.map((heading, index) => {
      const sectionEndLine = (note.headings[index + 1]?.line ?? Infinity) - 1;
      return { id: heading.id, lineCount: Math.max(0, Math.min(toLine, sectionEndLine) - Math.max(fromLine, heading.line) + 1) };
    });
    const lineCount = shares.reduce((sum, share) => sum + share.lineCount, 0);

    if (lineCount === 0) {
      return false;
    }

    let pending = this.pendingSpent.get(path);
    if (!pending) {
      pending = new Map();
      this.pendingSpent.set(path, pending);
    }

    for (const share of shares) {
      if (share.lineCount > 0) {
        pending.set(share.id, (pending.get(share.id) ?? 0) + duration * share.lineCount / lineCount);
      }
    }

    let pendingTotal = 0;
    for (const value of pending.values()) {
      pendingTotal += value;
    }
    return pendingTotal >= SPENT_RESOLUTION_IN_MILLISECONDS && this.flushSpent(path);
  }

  /**
   * Forgets everything held in memory. The file on disk is left alone, so switching the module off and on
   * again loses no history.
   */
  public clear(): void {
    this.revision++;
    this.generation++;
    this.deferredChanges = null;
    this.hasLoadFailedValue = false;
    this.pathRevisions.clear();
    this.savedRevision = this.revision;
    this.notes.clear();
    this.pendingSpent.clear();
    this.isDirtyValue = false;
  }

  /**

   * Releases persistence after every save already requested by the component.

   */
  public async close(): Promise<void> {
    await this.whenSaved();
    await this.storage.close?.();
  }

  /**
   * Forgets one note.
   *
   * @param path - The note's vault-relative path.
   */
  public delete(path: string): void {
    if (
      this.defer({
        apply: () => {
          this.delete(path);
        },
        vacatedPath: path
      })
    ) {
      return;
    }

    this.revision++;
    this.pathRevisions.set(path, this.revision);
    const note = this.notes.get(path);
    if (note) {
      this.storage.forget?.(path);
      this.retire(note.headings);
    }
    this.isDirtyValue = this.notes.delete(path) || this.isDirtyValue;
    this.pendingSpent.delete(path);
  }

  /**
   * Forgets every note under a folder.
   *
   * @param folderPath - The folder's vault-relative path.
   */
  public deleteSubtree(folderPath: string): void {
    if (
      this.defer({
        apply: () => {
          this.deleteSubtree(folderPath);
        },
        vacatedPath: folderPath
      })
    ) {
      return;
    }

    for (const path of this.getPathsUnder(folderPath)) {
      this.delete(path);
    }
  }

  /**
   * Writes the time spent held in memory into the records, as this device's.
   *
   * @param path - The note whose time to write; omitted, every note's.
   * @returns Whether the records changed, so a save is due.
   */
  public flushSpent(path?: string): boolean {
    const paths = path === undefined ? [...this.pendingSpent.keys()] : [path];
    let hasChanged = false;

    for (const pendingPath of paths) {
      const pending = this.pendingSpent.get(pendingPath);
      this.pendingSpent.delete(pendingPath);
      const note = this.notes.get(pendingPath);

      if (!pending || !note) {
        continue;
      }

      const headings = note.headings.map((heading) => {
        const duration = Math.round(pending.get(heading.id) ?? 0);
        if (duration <= 0) {
          return heading;
        }
        const spent = heading.spent ?? {};
        return { ...heading, spent: { ...spent, [this.deviceId]: (spent[this.deviceId] ?? 0) + duration } };
      });

      if (headings.every((heading, index) => heading === note.headings[index])) {
        continue;
      }

      this.set(pendingPath, { headings, mtime: note.mtime });
      hasChanged = true;
    }

    return hasChanged;
  }

  /**
   * Reads one note's tracked state.
   *
   * @param path - The note's vault-relative path.
   * @returns Its state, or `null` when it is not tracked.
   */
  public get(path: string): NoteHeadingTimes | null {
    return this.notes.get(path) ?? null;
  }

  /**
   * Answers the published question: when were this note's headings created, modified and seen?
   *
   * @param file - The note.
   * @returns Its headings in document order. A note not tracked yet answers its current headings with
   *   every time `null`. Empty while the `Headings` module is off.
   */
  public getHeadingTimes(file: TFile): HeadingTimes[] {
    if (!this.pluginSettingsComponent.settings.isHeadingsModuleEnabled) {
      return [];
    }

    const note = this.notes.get(file.path);

    if (note) {
      const pending = this.pendingSpent.get(file.path);
      return note.headings.map((heading) => ({
        created: heading.created,
        heading: heading.text,
        level: heading.level,
        line: heading.line,
        modified: heading.modified,
        seen: heading.seen,
        spent: Math.round(getTotalSpent(heading.spent) + (pending?.get(heading.id) ?? 0))
      }));
    }

    return (this.app.metadataCache.getFileCache(file)?.headings ?? []).map((headingCache) => ({
      created: null,
      heading: headingCache.heading,
      level: headingCache.level,
      line: headingCache.position.start.line,
      modified: null,
      seen: null,
      spent: 0
    }));
  }

  /**
   * Answers {@link getHeadingTimes} together with each heading's stable id, for this plugin's own display.
   *
   * @param file - The note.
   * @returns Its headings in document order, each with its id, or a `null` id for a heading of a note not tracked
   *   yet. Empty while the `Headings` module is off.
   */
  public getHeadingTimesWithIds(file: TFile): HeadingTimesWithId[] {
    const headingTimes = this.getHeadingTimes(file);
    const note = this.notes.get(file.path);
    return headingTimes.map((times, index) => ({ ...times, id: note?.headings[index]?.id ?? null }));
  }

  /**
   * Lists every tracked note.
   *
   * @returns Their vault-relative paths.
   */
  public getPaths(): string[] {
    return [...this.notes.keys()];
  }

  /**
   * Reads persisted history, then applies to it, in order, every change that arrived while the load was in flight.
   *
   * Such a change cannot be recorded at once: without the note's saved records its headings would start over with no
   * times, and the next save would write that over the saved ones. So until the load ends the index holds nothing, and
   * {@link save} and {@link synchronize} do nothing.
   *
   * A failed load changes none of that, because the storage may well open for a later write. The changes stay held back,
   * and calling this again after the failure applies them to what it reads.
   */
  public async load(): Promise<void> {
    const deferredChanges = (this.hasLoadFailedValue ? this.deferredChanges : null) ?? [];
    this.clear();
    const generation = this.generation;
    this.deferredChanges = deferredChanges;
    try {
      await this.loadSavedNotes(generation);
    } catch (error) {
      if (generation === this.generation) {
        this.hasLoadFailedValue = true;
      }
      throw error;
    }
    // A clear or another load meanwhile has already dropped them.
    if (generation !== this.generation) {
      return;
    }
    this.deferredChanges = null;
    for (const { apply } of deferredChanges) {
      apply();
    }
  }

  /**
   * Stamps every heading whose own section overlaps a line range as seen, unless its `seen` time is
   * already within {@link SEEN_RESOLUTION_IN_MILLISECONDS} of `time`.
   *
   * @param params - The note, the range and the time.
   */
  public markSeen(params: HeadingTimesIndexMarkSeenParams): void {
    const { fromLine, path, time, toLine } = params;
    const note = this.notes.get(path);

    if (!note) {
      return;
    }

    const headings = note.headings.map((heading, index) => {
      const sectionEndLine = (note.headings[index + 1]?.line ?? Infinity) - 1;

      const isOnScreen = heading.line <= toLine && sectionEndLine >= fromLine;
      const isSeenStale = heading.seen === null || Math.abs(time - heading.seen) >= SEEN_RESOLUTION_IN_MILLISECONDS;
      return isOnScreen && isSeenStale ? { ...heading, seen: time } : heading;
    });

    if (headings.some((heading, index) => heading !== note.headings[index])) {
      this.set(path, { headings, mtime: note.mtime });
    }
  }

  /**
   * Records a new parse of a note, carrying each heading's times over from the heading it continues.
   *
   * @param params - The note, its new parse, its `mtime` and the time to stamp changes with.
   */
  public record(params: HeadingTimesIndexRecordParams): void {
    if (
      this.defer({
        apply: () => {
          this.record(params);
        },
        parsedPath: params.path
      })
    ) {
      return;
    }

    const { anchoredCreated, anchorIds, mtime, path, snapshots, time } = params;
    const previous = this.notes.get(path)?.headings ?? null;
    const headings = advanceHeadingTimes({ anchoredCreated, anchorIds, carriedCreated: this.retiredCreated, previous, snapshots, time });
    if (previous) {
      const ids = new Set(headings.map((heading) => heading.id));
      this.retire(previous.filter((heading) => !ids.has(heading.id)));
    }
    for (const [index, heading] of headings.entries()) {
      if ((anchorIds?.[index] ?? null) !== null && heading.created !== null) {
        this.retiredCreated.delete(heading.id);
      }
    }
    this.set(path, { headings, mtime });
  }

  /**
   * Moves one note's state to its new path.
   *
   * @param oldPath - The path it had.
   * @param newPath - The path it has.
   */
  public rename(oldPath: string, newPath: string): void {
    if (
      this.defer({
        apply: () => {
          this.rename(oldPath, newPath);
        },
        vacatedPath: oldPath
      })
    ) {
      return;
    }

    const note = this.notes.get(oldPath);

    if (!note) {
      return;
    }

    this.notes.delete(oldPath);
    const pending = this.pendingSpent.get(oldPath);
    this.pendingSpent.delete(oldPath);
    if (pending) {
      this.pendingSpent.set(newPath, pending);
    }
    this.pathRevisions.set(oldPath, this.revision + 1);
    this.storage.forget?.(oldPath);
    this.storage.reset?.(newPath);
    this.set(newPath, note);
  }

  /**
   * Moves the state of every note under a folder to the folder's new path.
   *
   * @param oldFolderPath - The path the folder had.
   * @param newFolderPath - The path it has.
   */
  public renameSubtree(oldFolderPath: string, newFolderPath: string): void {
    if (
      this.defer({
        apply: () => {
          this.renameSubtree(oldFolderPath, newFolderPath);
        },
        vacatedPath: oldFolderPath
      })
    ) {
      return;
    }

    for (const oldPath of this.getPathsUnder(oldFolderPath)) {
      this.rename(oldPath, `${newFolderPath}${oldPath.slice(oldFolderPath.length)}`);
    }
  }

  /**
   * Writes the state to disk.
   *
   * What is written is captured synchronously, before the first `await`, so a caller may clear the index straight
   * after calling this and still have the state it held saved. Saves are coalesced: at most one is in flight and one
   * waits behind it, and a newer request replaces the waiting one, so a commit slower than the save cadence never
   * queues a copy of the index per request. A storage that commits changes alone is handed only the notes changed
   * since the last completed save.
   *
   * Does nothing until a {@link load} in flight, or one that failed, has succeeded: the index holds no state yet, only
   * changes to apply to the saved one.
   *
   * @returns A promise that settles once a save holding this state has been committed.
   */
  public async save(): Promise<void> {
    if (this.deferredChanges) {
      return;
    }

    this.pendingSaveRequest = this.captureSaveRequest();
    this.pendingSave ??= this.runPendingSave();
    await this.pendingSave;
  }

  /**
   * Sets one heading's created time by hand.
   *
   * Only fills a `null` time or moves a time earlier: every synchronize keeps the minimum `created` across devices
   * ({@link mergeHeadingNotes}), so a later time would be undone by the next one. Nothing else of the heading changes,
   * and the note is not written to.
   *
   * @param params - The note, the heading's index in its tracked headings, and the time.
   * @returns What happened: `set`, `unchanged` for the time it already has, `later` for a time after the recorded one,
   *   `untracked` for a note or heading the index does not hold.
   */
  public setCreated(params: HeadingTimesIndexSetCreatedParams): SetCreatedResult {
    const { headingIndex, path, time } = params;
    const note = this.notes.get(path);
    const heading = note?.headings[headingIndex];

    if (!note || !heading) {
      return 'untracked';
    }

    if (heading.created === time) {
      return 'unchanged';
    }

    if (!canSetCreatedTime(heading.created, time)) {
      return 'later';
    }

    this.set(path, {
      headings: note.headings.map((record, index) => index === headingIndex ? { ...record, created: time } : record),
      mtime: note.mtime
    });
    return 'set';
  }

  /**
   * Merges arriving observations without replacing a parse recorded while synchronization awaited I/O.
   *
   * Coalesced like {@link save}: a request made while one runs waits for one more run, shared by every such request.
   */
  public async synchronize(): Promise<void> {
    this.pendingSynchronize ??= this.runPendingSynchronize();
    await this.pendingSynchronize;
  }

  /**
   * Starts tracking a note created while the module is on.
   *
   * It starts with no headings, so every heading it gains is stamped as created: unlike a note merely opened, there is
   * nothing it had before. But a path that still has a record was not seen to be deleted or moved away, since either
   * takes the record with it. Its history is dormant, because sync may deliver a journal before its note, and the note
   * resumes it.
   *
   * @param path - The new note's vault-relative path.
   * @param mtime - Its `mtime`.
   */
  public trackCreated(path: string, mtime: number): void {
    if (
      this.defer({
        apply: () => {
          this.trackCreated(path, mtime);
        },
        createdPath: path
      }) || this.notes.has(path)
    ) {
      return;
    }

    this.storage.reset?.(path);
    this.pendingSpent.delete(path);
    this.set(path, { headings: [], mtime });
  }

  private applyObserved(path: string, observed: NoteHeadingTimes): void {
    const current = this.notes.get(path);
    if (current) {
      this.notes.set(path, mergeHeadingNotes(current, observed));
    } else if (this.isSaved(path)) {
      this.notes.set(path, observed);
    }
  }

  private captureSaveRequest(): SaveRequest {
    const revision = this.revision;
    if (!this.storage.writeChanges) {
      return { isPartial: false, notes: new Map(this.notes), revision };
    }
    const notes = new Map<string, NoteHeadingTimes>();
    for (const [path, pathRevision] of this.pathRevisions) {
      const note = this.notes.get(path);
      if (note && pathRevision > this.savedRevision) {
        notes.set(path, note);
      }
    }
    return { isPartial: true, notes, revision };
  }

  private async commitSave(request: SaveRequest): Promise<void> {
    const json = JSON.stringify({ notes: Object.fromEntries(request.notes), version: PERSISTED_VERSION } satisfies PersistedHeadingTimes);
    if (request.isPartial) {
      await this.storage.writeChanges?.(json);
    } else {
      await this.storage.write(json);
    }
    this.savedRevision = Math.max(this.savedRevision, request.revision);
    if (request.revision === this.revision) {
      this.isDirtyValue = false;
    }
  }

  /**
   * Holds a change back until the saved notes are read.
   *
   * @param change - The change.
   * @returns Whether it was held back; otherwise the caller applies it now.
   */
  private defer(change: DeferredChange): boolean {
    this.deferredChanges?.push(change);
    return this.deferredChanges !== null;
  }

  private getPathsUnder(folderPath: string): string[] {
    const prefix = `${folderPath}/`;
    return this.getPaths().filter((path) => path.startsWith(prefix));
  }

  /**
   * Whether the storage already holds this device's latest word on a path.
   *
   * @param path - The note's vault-relative path.
   * @returns `false` when the path was recorded, renamed or deleted after the last completed save began.
   */
  private isSaved(path: string): boolean {
    return (this.pathRevisions.get(path) ?? 0) <= this.savedRevision;
  }

  /**
   * Reads the saved notes and this device's key into the index, unless it is cleared meanwhile.
   *
   * @param generation - The generation the load belongs to.
   */
  private async loadSavedNotes(generation: number): Promise<void> {
    // A save requested before a clear may still be queued behind the one in flight: read after it, not before.
    await this.whenSaved();
    if (generation !== this.generation) {
      return;
    }
    const notes = await this.readSavedNotes();
    if (generation !== this.generation) {
      return;
    }
    const deviceId = await this.storage.getWriterId?.();
    if (generation !== this.generation) {
      return;
    }
    this.deviceId = deviceId ?? LOCAL_DEVICE_ID;

    for (const [path, note] of notes) {
      this.notes.set(path, note);
    }
  }

  /**
   * Reads every saved note, without a trip through JSON where the storage can: serializing and parsing a large index
   * each hold the main thread for as long as the whole of it takes.
   *
   * @returns The notes by path.
   */
  private async readSavedNotes(): Promise<Iterable<readonly [string, NoteHeadingTimes]>> {
    if (this.storage.readNotes) {
      return await this.storage.readNotes() ?? [];
    }
    const json = await this.storage.read();
    return Object.entries(json === null ? {} : parsePersistedHeadingTimes(json)?.notes ?? {});
  }

  /**
   * Remembers the `created` times of headings that left their note, for a section moved into another note.
   *
   * @param headings - The headings that left.
   */
  private retire(headings: readonly HeadingTimesRecord[]): void {
    for (const heading of headings) {
      if (heading.created === null) {
        continue;
      }
      this.retiredCreated.delete(heading.id);
      this.retiredCreated.set(heading.id, heading.created);
    }
    for (const id of this.retiredCreated.keys()) {
      if (this.retiredCreated.size <= RETIRED_CREATED_LIMIT) {
        break;
      }
      this.retiredCreated.delete(id);
    }
  }

  /**
   * Waits for the save in flight, then commits the latest request made meanwhile. A failed save needs no retry of
   * its own: the saved revision did not move, so the latest request holds every change the failed one did.
   */
  private async runPendingSave(): Promise<void> {
    await settle(this.activeSave);
    const request = ensureNonNullable(this.pendingSaveRequest);
    this.pendingSave = null;
    this.pendingSaveRequest = null;
    this.activeSave = this.commitSave(request);
    await this.activeSave;
  }

  private async runPendingSynchronize(): Promise<void> {
    await settle(this.activeSynchronize);
    this.pendingSynchronize = null;
    this.activeSynchronize = this.synchronizeOnce();
    await this.activeSynchronize;
  }

  private set(path: string, note: NoteHeadingTimes): void {
    this.revision++;
    this.pathRevisions.set(path, this.revision);
    this.notes.set(path, note);
    this.isDirtyValue = true;
  }

  /**
   * Never saves first. This device's own journal write is a vault change that requests a synchronize, so a save here
   * wrote every edit about 1 s after the previous write instead of on the component's 5 s debounce. A path changed
   * since the last save is this device's unsaved word instead: the shared state cannot know it yet, so it is neither
   * adopted, resurrected nor retired from what was read.
   */
  private async synchronizeOnce(): Promise<void> {
    // The load reads the shared state itself, and would replace what was adopted here before it ended.
    if (this.deferredChanges) {
      return;
    }

    const generation = this.generation;
    if (this.storage.readChanges) {
      const json = await this.storage.readChanges();
      if (json === null || generation !== this.generation) {
        return;
      }
      const changes = parseHeadingTimesChanges(json);
      if (!changes) {
        return;
      }
      for (const [path, observed] of Object.entries(changes.notes)) {
        this.applyObserved(path, observed);
      }
      for (const path of changes.removed) {
        if (this.notes.has(path) && this.isSaved(path)) {
          this.notes.delete(path);
        }
      }
      return;
    }
    const revision = this.revision;
    const json = await this.storage.read();
    if (json === null || revision !== this.revision || generation !== this.generation) {
      return;
    }
    const persisted = parsePersistedHeadingTimes(json);
    if (!persisted) {
      return;
    }
    for (const [path, observed] of Object.entries(persisted.notes)) {
      this.applyObserved(path, observed);
    }
    for (const path of this.notes.keys()) {
      if (!Object.hasOwn(persisted.notes, path) && this.isSaved(path)) {
        this.notes.delete(path);
      }
    }
  }

  private async whenSaved(): Promise<void> {
    await settle(this.pendingSave ?? this.activeSave);
  }
}

/**
 * Builds a note's new records out of its previous ones and a new parse.
 *
 * A heading that continues an old one keeps its `created` and `seen`, and keeps its `modified` unless its
 * section's text changed. A heading that continues nothing was created now. A note not tracked before has
 * nothing to compare with, so every heading starts with no times at all.
 *
 * A heading carrying an in-note anchor (`heading-anchors.ts`) is paired with the record of that id before the text
 * matcher runs, and keeps the anchor as its id. Its `created` time written in the note's properties wins; one that
 * arrives with no record of its own here takes the time it had in the note it was moved from, when that is known.
 *
 * @param params - The previous records, the new parse and the time to stamp with.
 * @returns The new records, in document order.
 */
export function advanceHeadingTimes(params: AdvanceHeadingTimesParams): HeadingTimesRecord[] {
  const { anchoredCreated = EMPTY_TIMES, anchorIds = [], carriedCreated = EMPTY_TIMES, previous, snapshots, time } = params;
  const oldRecords = previous ? matchWithAnchors(previous, snapshots, anchorIds) : [];
  const anchoredIds = new Set(anchorIds.filter((id): id is string => id !== null));
  const ids = assignHeadingIds(snapshots.map((snapshot, index) => {
    const anchorId = anchorIds[index] ?? null;
    const oldId = oldRecords[index]?.id;
    return { id: anchorId ?? (oldId === undefined || anchoredIds.has(oldId) ? undefined : oldId), text: snapshot.text };
  }));

  return snapshots.map((snapshot, index) => {
    const id = ensureNonNullable(ids[index]);
    const writtenCreated = anchoredCreated.get(id) ?? null;
    const carried = (anchorIds[index] ?? null) === null ? null : carriedCreated.get(id) ?? null;

    if (!previous) {
      return { ...snapshot, created: writtenCreated ?? carried, id, modified: null, seen: null };
    }

    const oldRecord = oldRecords[index];

    if (!oldRecord) {
      return { ...snapshot, created: writtenCreated ?? carried ?? time, id, modified: time, seen: null };
    }

    return {
      ...snapshot,
      created: writtenCreated ?? oldRecord.created,
      id,
      modified: oldRecord.subtreeHash === snapshot.subtreeHash ? oldRecord.modified : time,
      seen: oldRecord.seen,
      ...(oldRecord.spent && { spent: oldRecord.spent })
    };
  });
}

/**
 * Whether a heading's created time may be set by hand to a time: only to fill a `null` time or to move it earlier.
 *
 * @param created - The time it has.
 * @param time - The time asked for.
 * @returns `true` when the time would survive the minimum the cross-device merge keeps.
 */
export function canSetCreatedTime(created: null | number, time: number): boolean {
  return created === null || time <= created;
}

/**
 * Gives every heading of a saved note that has no id one: a record saved before ids existed, by this device or another.
 * The ids are derived, so the same record gets the same ids on every read until a save writes them down.
 *
 * @param note - The note as read.
 * @returns The note, with an id on every heading.
 */
export function ensureHeadingIds(note: NoteHeadingTimes): NoteHeadingTimes {
  // The guard accepts a record without an id, which the type does not show.
  const headings: readonly SavedHeadingTimesRecord[] = note.headings;
  if (headings.every((heading) => heading.id !== undefined)) {
    return note;
  }
  const ids = assignHeadingIds(headings);
  return { ...note, headings: headings.map((heading, index) => ({ ...heading, id: ensureNonNullable(ids[index]) })) };
}

/**
 * Adds up the time every device spent on a heading.
 *
 * @param spent - The heading's time per device, if any.
 * @returns The total, in milliseconds.
 */
export function getTotalSpent(spent: SpentByDevice = {}): number {
  let total = 0;
  for (const duration of Object.values(spent)) {
    total += duration;
  }
  return total;
}

export function isNoteHeadingTimes(value: unknown): value is NoteHeadingTimes {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const note = value as Partial<Record<keyof NoteHeadingTimes, unknown>>;
  return typeof note.mtime === 'number' && Array.isArray(note.headings) && note.headings.every(isHeadingTimesRecord);
}

export function mergeHeadingNotes(current: NoteHeadingTimes, observed: NoteHeadingTimes): NoteHeadingTimes {
  const matches = matchHeadings(observed.headings, current.headings);
  return {
    ...current,
    headings: current.headings.map((heading, index) => {
      const otherIndex = matches.get(index);
      const other = otherIndex === undefined ? undefined : observed.headings[otherIndex];
      if (!other) {
        return heading;
      }
      return {
        ...heading,
        created: mergeTime(heading.created, other.created, Math.min),
        modified: mergeTime(heading.modified, other.modified, Math.max),
        seen: mergeTime(heading.seen, other.seen, Math.max),
        ...mergeSpent(heading.spent, other.spent)
      };
    })
  };
}

/**
 * Reads what {@link IndexStorage.readChanges} returned.
 *
 * @param json - Its text.
 * @returns The changed notes and the removed paths, or `null` when the text is not this format.
 */
export function parseHeadingTimesChanges(json: string): HeadingTimesChanges | null {
  const persisted = parsePersistedHeadingTimes(json);
  if (!persisted) {
    return null;
  }
  const value = JSON.parse(json) as Partial<Record<keyof HeadingTimesChanges, unknown>>;
  const removed = Array.isArray(value.removed) ? value.removed.filter((path: unknown): path is string => typeof path === 'string') : [];
  return { ...persisted, removed };
}

/**
 * Reads the saved file, keeping every note whose entry is well-formed and dropping the rest.
 *
 * @param json - The file's text.
 * @returns The saved state, or `null` when the file is not this format at all.
 */
export function parsePersistedHeadingTimes(json: string): null | PersistedHeadingTimes {
  let value: unknown;

  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }

  const persisted = value as null | Partial<Record<keyof PersistedHeadingTimes, unknown>>;

  if (persisted?.version !== PERSISTED_VERSION || typeof persisted.notes !== 'object' || persisted.notes === null) {
    return null;
  }

  return {
    notes: Object.fromEntries(
      Object.entries(persisted.notes).flatMap(([path, note]): [string, NoteHeadingTimes][] => isNoteHeadingTimes(note) ? [[path, ensureHeadingIds(note)]] : [])
    ),
    version: PERSISTED_VERSION
  };
}

function isHeadingTimesRecord(value: unknown): value is HeadingTimesRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const record = value as Partial<Record<keyof HeadingTimesRecord, unknown>>;
  return typeof record.bodyHash === 'string'
    && typeof record.level === 'number'
    && typeof record.line === 'number'
    && typeof record.subtreeHash === 'string'
    && typeof record.text === 'string'
    // A record saved before ids existed has none.
    && (record.id === undefined || isHeadingId(record.id))
    && isTime(record.created)
    && isTime(record.modified)
    && isTime(record.seen)
    // A record saved before time spent existed has none.
    && (record.spent === undefined || isSpentByDevice(record.spent));
}

function isSpentByDevice(value: unknown): value is SpentByDevice {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value).every((duration) => typeof duration === 'number' && Number.isFinite(duration) && duration >= 0);
}

function isTime(value: unknown): value is null | number {
  return value === null || typeof value === 'number';
}

/**
 * Pairs a new parse with the previous records: a heading carrying an in-note anchor with the record of that id
 * first, then the rest by {@link matchHeadings}.
 *
 * @param previous - The previous records.
 * @param snapshots - The new parse.
 * @param anchorIds - The usable anchor id of each heading of the new parse, or `null`.
 * @returns The record each new heading continues, or `undefined`, in the new parse's order.
 */
function matchWithAnchors(
  previous: readonly HeadingTimesRecord[],
  snapshots: readonly HeadingSnapshot[],
  anchorIds: readonly (null | string)[]
): (HeadingTimesRecord | undefined)[] {
  const oldIndexById = new Map(previous.map((record, index) => [record.id, index]));
  const matches = new Map<number, number>();
  const matchedOldIndices = new Set<number>();

  for (const [newIndex, anchorId] of anchorIds.entries()) {
    const oldIndex = anchorId === null ? undefined : oldIndexById.get(anchorId);
    if (oldIndex === undefined || !(newIndex < snapshots.length)) {
      continue;
    }

    matches.set(newIndex, oldIndex);
    matchedOldIndices.add(oldIndex);
  }

  const restOldIndices = previous.map((_record, index) => index).filter((index) => !matchedOldIndices.has(index));
  const restNewIndices = snapshots.map((_snapshot, index) => index).filter((index) => !matches.has(index));
  const restMatches = matchHeadings(
    restOldIndices.map((index) => ensureNonNullable(previous[index])),
    restNewIndices.map((index) => ensureNonNullable(snapshots[index]))
  );
  for (const [restNewIndex, restOldIndex] of restMatches) {
    matches.set(ensureNonNullable(restNewIndices[restNewIndex]), ensureNonNullable(restOldIndices[restOldIndex]));
  }

  return snapshots.map((_snapshot, index) => {
    const oldIndex = matches.get(index);
    return oldIndex === undefined ? undefined : previous[oldIndex];
  });
}

/**
 * Merges two observations of a heading's time spent: each device's own counter only grows, so the larger of the two is
 * that device's latest word.
 *
 * @param left - One observation's time per device, if any.
 * @param right - The other's, if any.
 * @returns The `spent` property of the merged record, or nothing when neither has one.
 */
function mergeSpent(left: SpentByDevice | undefined, right: SpentByDevice | undefined): MergedSpent {
  if (!left || !right) {
    const spent = left ?? right;
    return spent ? { spent } : {};
  }
  const spent: Record<string, number> = { ...left };
  for (const [device, duration] of Object.entries(right)) {
    spent[device] = Math.max(spent[device] ?? 0, duration);
  }
  return { spent };
}

function mergeTime(left: null | number, right: null | number, merge: (...values: number[]) => number): null | number {
  return left === null ? right : (right === null ? left : merge(left, right));
}

/**
 * Waits for an operation whose failure its own caller reports.
 *
 * @param promise - The operation, if any.
 */
async function settle(promise: null | Promise<void>): Promise<void> {
  try {
    await promise;
  } catch {
    // Reported to the operation's own caller.
  }
}
