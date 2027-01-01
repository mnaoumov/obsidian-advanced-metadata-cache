import type { CommandHandlerComponent } from '@mnaoumov/obsidian-lib/command-handlers/command-handler-component';
import type {
  App,
  CachedMetadata,
  Debouncer,
  TAbstractFile,
  TFile
} from 'obsidian';

import { forEachWindow } from '@mnaoumov/obsidian-lib/components/all-windows-event-component';
import { LayoutReadyComponent } from '@mnaoumov/obsidian-lib/components/layout-ready-component';
import {
  isFile,
  isFolder,
  isMarkdownFile
} from '@mnaoumov/obsidian-lib/file-system';
import { ensureMetadataCacheReady } from '@mnaoumov/obsidian-lib/metadata-cache';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import {
  debounce,
  MarkdownView
} from 'obsidian';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingTimesIndex } from './heading-times-index.ts';
import type { VisibleLineRange } from './visible-lines.ts';

import { NoteReaderComponent } from '../../note-reader-component.ts';
import { isPluginDataPath } from '../../persistence/storage-paths.ts';
import { SetHeadingCreatedTimeCommandHandler } from './command-handlers/set-heading-created-time-command-handler.ts';
import { HeadingAnchorsComponent } from './heading-anchors-component.ts';
import {
  getUsableAnchorIds,
  readAnchoredCreatedTimes,
  readHeadingAnchors
} from './heading-anchors.ts';
import { readHeadingSnapshots } from './heading-snapshot.ts';
import { getVisibleLineRange } from './visible-lines.ts';

interface HeadingTimesComponentConstructorParams {
  readonly app: App;
  readonly commandHandlerComponent: CommandHandlerComponent;
  readonly headingTimesIndex: HeadingTimesIndex;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface HeadingTimesComponentRecordNowParams {
  readonly cache: CachedMetadata | null;
  readonly content: string;
  readonly file: TFile;
  readonly time: number;
}

/**
 * How often the active editor is looked at for the `seen` time. A heading counts as seen once it has been
 * on screen at two polls in a row, so this is also the dwell: a section scrolled past faster than this is
 * not read, and is not stamped.
 */
export const SEEN_POLL_INTERVAL_IN_MILLISECONDS = 2000;

/**
 * How long after the user's last key press, pointer move, press or scroll in an Obsidian window a note on screen still
 * counts as being read for the time spent: a note left open while the user is away is not read.
 */
export const SPENT_IDLE_THRESHOLD_IN_MILLISECONDS = 180_000;

/**
 * The longest interval one poll adds to the time spent. A poll late by more, such as after the computer slept, adds
 * this much and no more.
 */
const SPENT_MAX_POLL_INTERVALS = 2;
const SPENT_MAX_POLL_INTERVAL_IN_MILLISECONDS = SPENT_MAX_POLL_INTERVALS * SEEN_POLL_INTERVAL_IN_MILLISECONDS;

const INPUT_EVENT_NAMES = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const;

const INPUT_LISTENER_OPTIONS: AddEventListenerOptions = { capture: true, passive: true };

/**
 * How long changes are gathered before the index is written to disk. Not reset by each change, so a note
 * edited without pause is still saved this often.
 */
export const SAVE_DEBOUNCE_IN_MILLISECONDS = 5000;

const SYNCHRONIZE_INTERVAL_IN_MILLISECONDS = 30_000;
const SYNCHRONIZE_DEBOUNCE_IN_MILLISECONDS = 1000;

/**
 * The `Headings` module: keeps the {@link HeadingTimesIndex} current for as long as it is on.
 *
 * On layout ready it loads the saved index, again at each synchronize until that succeeds, then catches up with what changed while nothing was watching —
 * a tracked note whose `mtime` moved is re-read and diffed, stamped with that `mtime`, the best time known
 * for a change nobody saw — and then follows the vault's own events. The index is written to disk on a
 * debounce and once more when the module is switched off, and is cleared from memory at both edges like the
 * title index, since nothing keeps it current while the module is off.
 */
export class HeadingTimesComponent extends LayoutReadyComponent {
  private readonly commandHandlerComponent: CommandHandlerComponent;
  private readonly headingAnchorsComponent: HeadingAnchorsComponent;
  private readonly headingTimesIndex: HeadingTimesIndex;
  private lastInputTime = 0;
  /**
   * Settles when the saved index is loaded, or failed to.
   */
  private loadSettledPromise: Promise<unknown> = noopAsync();
  private readonly noteReader: NoteReaderComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private previousPollTime = 0;
  private previousVisibleLineRange: null | VisibleLineRange = null;
  private readonly requestSave: Debouncer<[], void>;

  public constructor(params: HeadingTimesComponentConstructorParams) {
    super(params.app);

    this.commandHandlerComponent = params.commandHandlerComponent;
    this.headingTimesIndex = params.headingTimesIndex;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.noteReader = new NoteReaderComponent({ app: params.app, handleSkippedNote: this.readFromDisk.bind(this) });
    this.headingAnchorsComponent = this.addChild(
      new HeadingAnchorsComponent({
        app: params.app,
        headingTimesIndex: params.headingTimesIndex,
        pluginSettingsComponent: params.pluginSettingsComponent
      })
    );
    this.requestSave = debounce(() => {
      invokeAsyncSafely(() => this.headingTimesIndex.save());
    }, SAVE_DEBOUNCE_IN_MILLISECONDS);
  }

  /**
   * Registers `Set created time of the heading at the cursor` with this component as its lifetime owner, so switching the
   * module off takes it out of the palette: it writes into an index nothing keeps current while the module is off.
   */
  public override async onloadAsync(): Promise<void> {
    await super.onloadAsync();
    await this.commandHandlerComponent.registerCommandHandlers(() => [
      new SetHeadingCreatedTimeCommandHandler({
        app: this.app,
        getCreatedTimeFormat: (): string => this.pluginSettingsComponent.settings.headingCreatedTimeFormat,
        headingTimesIndex: this.headingTimesIndex,
        requestSave: this.requestSave
      })
    ], { lifetimeOwner: this });
  }

  public override onunload(): void {
    this.requestSave.cancel();
    this.headingTimesIndex.abandonLoad();
    this.headingTimesIndex.flushSpent();

    if (this.headingTimesIndex.isDirty) {
      // `save` serializes before its first `await`, so clearing straight after it still saves this state.
      invokeAsyncSafely(() => this.headingTimesIndex.save());
    }
    invokeAsyncSafely(() => this.headingTimesIndex.close());

    this.headingTimesIndex.clear();
    super.onunload();
  }

  protected override async onLayoutReady(): Promise<void> {
    const startPromise = this.loadAndCatchUp();
    if (this.isUnloaded()) {
      await startPromise;
      return;
    }
    this.addChild(this.noteReader);
    const requestSynchronize = debounce(() => {
      invokeAsyncSafely(() => this.synchronize());
    }, SYNCHRONIZE_DEBOUNCE_IN_MILLISECONDS);
    this.register(() => requestSynchronize.cancel());

    /*
     * Registered BEFORE the catch-up, which awaits a read per note: a `changed` arriving during it is the
     * newer answer, and the catch-up checks the `mtime` again after its read so it never overwrites one.
     */
    this.registerEvent(this.app.metadataCache.on('changed', (file, content, cache) => {
      if (isPluginDataPath(file.path)) {
        if (!file.path.endsWith('/have.md')) {
          requestSynchronize();
        }
        return;
      }
      this.recordNow({ cache, content, file, time: Date.now() });
    }));

    this.registerEvent(this.app.vault.on('create', (abstractFile) => {
      if (!(isFile(abstractFile) && isMarkdownFile(abstractFile)) || isPluginDataPath(abstractFile.path)) {
        return;
      }
      // A journal can arrive before its note. Only an observed delete starts a new incarnation.
      if (this.headingTimesIndex.resumeMissing(abstractFile.path)) {
        return;
      }

      this.headingTimesIndex.trackEmpty(abstractFile.path, abstractFile.stat.mtime);
      this.requestSave();
    }));

    this.registerEvent(this.app.vault.on('delete', (abstractFile) => {
      this.handleDelete(abstractFile);
    }));

    this.registerEvent(this.app.vault.on('rename', (abstractFile, oldPath) => {
      this.handleRename(abstractFile, oldPath);
    }));

    this.registerEvent(this.app.workspace.on('file-open', (file) => {
      if (file) {
        invokeAsyncSafely(() => this.track(file));
      }
    }));

    this.registerInterval(window.setInterval(() => {
      invokeAsyncSafely(() => this.synchronize());
    }, SYNCHRONIZE_INTERVAL_IN_MILLISECONDS));
    this.registerDomEvent(window, 'focus', () => {
      invokeAsyncSafely(() => this.synchronize());
    });

    this.lastInputTime = Date.now();
    forEachWindow({ app: this.app, callback: (win) => this.watchInput(win), component: this });

    this.registerInterval(window.setInterval(() => {
      this.pollSeen();
    }, SEEN_POLL_INTERVAL_IN_MILLISECONDS));

    await startPromise;
  }

  /**
   * Re-reads tracked notes changed while nothing watched. Missing notes retain dormant history because
   * sync may deliver a journal before its note; only an observed delete retires an incarnation.
   */
  private async catchUp(): Promise<void> {
    for (const path of this.headingTimesIndex.getPaths()) {
      const file = this.app.vault.getFileByPath(path);

      if (!file) {
        // Absence at startup is not an observed deletion: sync may deliver the note later.
        this.headingTimesIndex.markMissing(path);
        continue;
      }

      await this.catchUpNote(file);
    }
  }

  private async catchUpNote(file: TFile): Promise<void> {
    if (this.headingTimesIndex.get(file.path)?.mtime === file.stat.mtime) {
      return;
    }

    const content = await this.noteReader.read(file);

    if (content === null || this.isUnloaded() || this.headingTimesIndex.get(file.path)?.mtime === file.stat.mtime) {
      return;
    }

    this.recordNow({ cache: this.app.metadataCache.getFileCache(file), content, file, time: file.stat.mtime });
  }

  private handleDelete(abstractFile: TAbstractFile): void {
    if (isFolder(abstractFile)) {
      this.headingTimesIndex.deleteSubtree(abstractFile.path);
    } else {
      this.headingTimesIndex.delete(abstractFile.path);
    }

    this.requestSave();
  }

  /**
   * Moves a renamed note's history with it. A folder's descendants each fire a `rename` of their own too,
   * in an order that is not a contract; the subtree move here and the per-file moves are each a no-op for
   * a path already moved, so the same state is reached in either order.
   *
   * @param abstractFile - The file or folder, at its new path.
   * @param oldPath - The path it had.
   */
  private handleRename(abstractFile: TAbstractFile, oldPath: string): void {
    if (isFolder(abstractFile)) {
      this.headingTimesIndex.renameSubtree(oldPath, abstractFile.path);
    } else {
      this.headingTimesIndex.rename(oldPath, abstractFile.path);
    }

    this.requestSave();
  }

  /**
   * Loads the saved index, then catches up with what changed before it was loaded.
   */
  private async loadAndCatchUp(): Promise<void> {
    const loadPromise = this.headingTimesIndex.load();
    this.loadSettledPromise = Promise.allSettled([loadPromise]);
    await loadPromise;
    if (this.isUnloaded()) {
      return;
    }
    // The load applied the changes that arrived during it; a save requested by one of them may have come too early.
    if (this.headingTimesIndex.isDirty) {
      this.requestSave();
    }
    await ensureMetadataCacheReady(this.app);
    await this.catchUp();

    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      if (leaf.view instanceof MarkdownView && leaf.view.file) {
        await this.track(leaf.view.file);
      }
    }
  }

  /**
   * Stamps the headings on screen at this poll and the previous one, in the same note, as seen, and adds the interval
   * between the two polls to their time spent while the user is active. Time held for a note the screen has moved away
   * from is written into its records then.
   */
  private pollSeen(): void {
    const time = Date.now();
    const visibleLineRange = getVisibleLineRange(this.app);
    const previousVisibleLineRange = this.previousVisibleLineRange;
    const previousPollTime = this.previousPollTime;
    this.previousVisibleLineRange = visibleLineRange;
    this.previousPollTime = time;

    if (
      visibleLineRange && previousVisibleLineRange && previousVisibleLineRange.path !== visibleLineRange.path
      && this.headingTimesIndex.flushSpent(previousVisibleLineRange.path)
    ) {
      this.requestSave();
    }

    if (!visibleLineRange || previousVisibleLineRange?.path !== visibleLineRange.path) {
      return;
    }

    const fromLine = Math.max(visibleLineRange.fromLine, previousVisibleLineRange.fromLine);
    const toLine = Math.min(visibleLineRange.toLine, previousVisibleLineRange.toLine);

    if (fromLine > toLine || !this.headingTimesIndex.get(visibleLineRange.path)) {
      return;
    }

    this.headingTimesIndex.markSeen({ fromLine, path: visibleLineRange.path, time, toLine });
    if (time - this.lastInputTime <= SPENT_IDLE_THRESHOLD_IN_MILLISECONDS) {
      const duration = Math.min(Math.max(time - previousPollTime, 0), SPENT_MAX_POLL_INTERVAL_IN_MILLISECONDS);
      this.headingTimesIndex.addSpent({ duration, fromLine, path: visibleLineRange.path, toLine });
    }
    this.requestSave();
  }

  /**
   * Reads a note the busy vault did not let the module read: a tracked one is caught up, any other starts being tracked.
   *
   * @param file - The note.
   */
  private async readFromDisk(file: TFile): Promise<void> {
    if (this.headingTimesIndex.get(file.path)) {
      await this.catchUpNote(file);
    } else {
      await this.track(file);
    }
  }

  private recordNow(params: HeadingTimesComponentRecordNowParams): void {
    if (isPluginDataPath(params.file.path)) {
      return;
    }
    const { cache, content, file, time } = params;
    const headingLines = (cache?.headings ?? []).map((heading) => heading.position.start.line);
    this.headingTimesIndex.record({
      anchoredCreated: readAnchoredCreatedTimes(cache?.frontmatter),
      anchorIds: getUsableAnchorIds(readHeadingAnchors(content.split(/\r?\n/), headingLines)),
      mtime: file.stat.mtime,
      path: file.path,
      snapshots: readHeadingSnapshots(content, cache?.headings),
      time
    });
    this.headingAnchorsComponent.queue({ content, file, frontmatter: cache?.frontmatter, time });
    this.requestSave();
  }

  /**
   * Takes over what other devices observed, or loads the saved index first when that has failed so far: until it is read,
   * there is nothing to merge into and no change is saved.
   */
  private async synchronize(): Promise<void> {
    if (this.headingTimesIndex.hasLoadFailed) {
      await this.loadAndCatchUp();
      return;
    }

    await this.headingTimesIndex.synchronize();
  }

  /**
   * Starts tracking a note opened for the first time, with its current headings as the baseline.
   *
   * A note opened while the saved index loads can turn out to be tracked already, so this waits for the load to end. Such
   * a note is then left to the catch-up, which waits for a metadata cache that matches the note's text. After a failed
   * load nobody knows whether it is tracked, so it is left to the load that succeeds.
   *
   * @param file - The note.
   */
  private async track(file: TFile): Promise<void> {
    if (!isMarkdownFile(file)) {
      return;
    }

    await this.loadSettledPromise;

    if (this.isUnloaded() || this.headingTimesIndex.isLoading || this.headingTimesIndex.get(file.path)) {
      return;
    }

    const content = await this.noteReader.read(file);

    // A `changed` or a second open may have started tracking it during the read, with a newer answer.
    if (content === null || this.isUnloaded() || this.headingTimesIndex.get(file.path)) {
      return;
    }

    this.recordNow({ cache: this.app.metadataCache.getFileCache(file), content, file, time: Date.now() });
  }

  /**
   * Notes the user's input in a window, for the idle check of the time spent.
   *
   * @param win - The window, main or pop-out.
   * @returns The cleanup that stops listening.
   */
  private watchInput(win: Window): () => void {
    const handleInput = (): void => {
      this.lastInputTime = Date.now();
    };
    for (const eventName of INPUT_EVENT_NAMES) {
      win.addEventListener(eventName, handleInput, INPUT_LISTENER_OPTIONS);
    }
    return (): void => {
      for (const eventName of INPUT_EVENT_NAMES) {
        win.removeEventListener(eventName, handleInput, INPUT_LISTENER_OPTIONS);
      }
    };
  }
}
