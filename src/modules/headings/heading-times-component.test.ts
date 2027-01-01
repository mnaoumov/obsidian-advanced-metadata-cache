import type { CommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/command-handler';
import type { CommandHandlerComponent } from '@mnaoumov/obsidian-lib/command-handlers/command-handler-component';
import type { DisposableEx } from '@mnaoumov/typescript-lib/disposable';
import type {
  App as AppOriginal,
  TFile as TFileOriginal
} from 'obsidian';
import type { TFile } from 'obsidian-test-mocks/obsidian';

import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';
import {
  drainCollectedUnhandledAsyncErrors,
  registerAsyncErrorEventHandler
} from '@mnaoumov/typescript-lib/error';
import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { MarkdownView } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingSnapshot } from './heading-snapshot.ts';
import type { HeadingTimesRecord } from './heading-times-index.ts';
import type { VisibleLineRange } from './visible-lines.ts';

import { skipNextRead } from '../../../scripts/helpers/skipped-note.ts';
import { PluginSettings } from '../../plugin-settings.ts';
import { HeadingTimesIndex } from './heading-times-index.ts';

const hoisted = vi.hoisted(() => ({
  getVisibleLineRange: vi.fn<() => null | VisibleLineRange>(() => null)
}));

vi.mock('@mnaoumov/obsidian-lib/metadata-cache', () => ({
  ensureMetadataCacheReady: vi.fn().mockResolvedValue(undefined)
}));

// The editor geometry is read by its own function, tested on its own; here only what it answers matters.
vi.mock('./visible-lines.ts', () => ({
  getVisibleLineRange: hoisted.getVisibleLineRange
}));

/* eslint-disable import-x/first -- vi.mock must precede imports. */
import { ensureMetadataCacheReady } from '@mnaoumov/obsidian-lib/metadata-cache';

import {
  HeadingTimesComponent,
  SAVE_DEBOUNCE_IN_MILLISECONDS,
  SEEN_POLL_INTERVAL_IN_MILLISECONDS,
  SPENT_IDLE_THRESHOLD_IN_MILLISECONDS
} from './heading-times-component.ts';
/* eslint-enable import-x/first -- End of the mocked imports. */

const DATA_FILE_PATH = 'heading-times.json';
const NOW = 1_000_000;

interface CreatedTimeFormatReader {
  readonly getCreatedTimeFormat: () => string;
}

describe('HeadingTimesComponent', () => {
  let app: App;
  let component: HeadingTimesComponent;
  let index: HeadingTimesIndex;
  let registerCommandHandlers: ReturnType<typeof vi.fn<CommandHandlerComponent['registerCommandHandlers']>>;
  let settings: PluginSettings;

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getVisibleLineRange.mockReturnValue(null);
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    app = App.createConfigured__();

    settings = new PluginSettings();
    settings.isHeadingsModuleEnabled = true;
    const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({ settings });
    index = new HeadingTimesIndex({
      app: castTo<AppOriginal>(app),
      getDataFilePath: (): string => DATA_FILE_PATH,
      pluginSettingsComponent
    });
    registerCommandHandlers = vi.fn<CommandHandlerComponent['registerCommandHandlers']>().mockResolvedValue(strictProxy<DisposableEx>({}));
    component = new HeadingTimesComponent({
      app: castTo<AppOriginal>(app),
      commandHandlerComponent: strictProxy<CommandHandlerComponent>({ registerCommandHandlers }),
      headingTimesIndex: index,
      pluginSettingsComponent
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('events', () => {
    beforeEach(async () => {
      await load();
    });

    it('should record a parse of a note, stamped now, against what it had', () => {
      const file = createNote('Alpha.md', '# One\n');
      index.trackCreated('Alpha.md', 0);

      triggerChanged(file, '# One\n');

      expect(timesOf('Alpha.md')).toEqual([{ created: NOW, modified: NOW, seen: null, text: 'One' }]);
    });

    it('should start tracking a note it had never seen at its first parse, with no times', () => {
      const file = createNote('Alpha.md', '# One\n');

      triggerChanged(file, '# One\n');

      expect(timesOf('Alpha.md')).toEqual([{ created: null, modified: null, seen: null, text: 'One' }]);
    });

    it('should record a parse with no cache as a note without headings', () => {
      const file = createNote('Alpha.md', '# One\n');
      index.trackCreated('Alpha.md', 0);

      app.metadataCache.trigger('changed', file, '# One\n', castTo<never>(null));

      expect(timesOf('Alpha.md')).toEqual([]);
    });

    it('should track a note created now as empty, so its headings are all created now', () => {
      const file = createNote('Alpha.md', '# One\n');

      beforeParse(() => {
        app.vault.trigger('create', file);
      });
      triggerChanged(file, '# One\n');

      expect(timesOf('Alpha.md')).toEqual([{ created: NOW, modified: NOW, seen: null, text: 'One' }]);
    });

    it('should not track a created file that is not a note, nor a created folder', () => {
      app.vault.trigger('create', createNote('Alpha.txt', 'text'));
      app.vault.trigger('create', app.vault.createFolderSync__('Folder'));

      expect(index.getPaths()).toEqual([]);
    });

    it('should forget a deleted note and a deleted folder', () => {
      const file = createNote('Alpha.md');
      const folder = app.vault.createFolderSync__('Folder');
      index.trackCreated('Alpha.md', 0);
      index.trackCreated('Folder/Beta.md', 0);
      index.trackCreated('Gamma.md', 0);

      app.vault.trigger('delete', file);
      app.vault.trigger('delete', folder);

      expect(index.getPaths()).toEqual(['Gamma.md']);
    });

    it('should move a renamed note and a renamed folder', () => {
      const file = createNote('Renamed.md');
      const folder = app.vault.createFolderSync__('Moved');
      index.trackCreated('Alpha.md', 0);
      index.trackCreated('Folder/Beta.md', 0);

      app.vault.trigger('rename', file, 'Alpha.md');
      app.vault.trigger('rename', folder, 'Folder');

      expect(index.getPaths().sort()).toEqual(['Moved/Beta.md', 'Renamed.md']);
    });

    it('should start tracking a note when it is opened, with its current headings as the baseline', async () => {
      createNote('Alpha.md', '# One\n');

      app.workspace.trigger('file-open', getFile('Alpha.md'));
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([{ created: null, modified: null, seen: null, text: 'One' }]);
    });

    it('should leave a tracked note alone when it is opened again', async () => {
      createNote('Alpha.md', '# One\n');
      index.trackCreated('Alpha.md', 0);

      app.workspace.trigger('file-open', getFile('Alpha.md'));
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([]);
    });

    it('should ignore an open of nothing, and of a file that is not a note', async () => {
      createNote('Alpha.txt', 'text');

      app.workspace.trigger('file-open', null);
      app.workspace.trigger('file-open', getFile('Alpha.txt'));
      await waitForAllAsyncOperations();

      expect(index.getPaths()).toEqual([]);
    });

    it('should keep the newer answer when a parse lands while an open is reading the note', async () => {
      const file = createNote('Alpha.md', '# One\n');
      vi.spyOn(app.vault, 'cachedRead').mockImplementation(() => {
        index.trackCreated('Alpha.md', 0);
        return Promise.resolve('# One\n');
      });

      app.workspace.trigger('file-open', castTo<TFileOriginal>(file));
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([]);
    });
  });

  describe('catching up on load', () => {
    it('should retain history for a not-yet-synced note, skip an unchanged one and re-read a changed one stamped with its mtime', async () => {
      const unchanged = createNote('Unchanged.md', '# Same\n');
      const changed = createNote('Changed.md', '# Old\nbody\n');
      index.record({ mtime: unchanged.stat.mtime, path: 'Unchanged.md', snapshots: [], time: 1 });
      index.trackCreated('Gone.md', 0);
      index.record({ mtime: changed.stat.mtime - 1, path: 'Changed.md', snapshots: [], time: 1 });
      await index.save();

      await load();

      expect(index.getPaths().sort()).toEqual(['Changed.md', 'Gone.md', 'Unchanged.md']);
      expect(timesOf('Unchanged.md')).toEqual([]);
      expect(timesOf('Changed.md')).toEqual([{ created: changed.stat.mtime, modified: changed.stat.mtime, seen: null, text: 'Old' }]);
    });

    it('should keep the newer answer when a parse lands while it is reading the note', async () => {
      const file = createNote('Alpha.md', '# One\n');
      index.trackCreated('Alpha.md', file.stat.mtime - 1);
      await index.save();
      vi.spyOn(app.vault, 'cachedRead').mockImplementation(() => {
        index.record({ mtime: file.stat.mtime, path: 'Alpha.md', snapshots: [], time: NOW });
        return Promise.resolve('# One\n');
      });

      await load();

      expect(timesOf('Alpha.md')).toEqual([]);
    });

    it('should start tracking every note already open', async () => {
      createNote('Alpha.md', '# One\n');
      const markdownView = Object.create(MarkdownView.prototype);
      Object.assign(markdownView, { containerEl: { win: window }, file: getFile('Alpha.md') });
      const fileLessView = Object.create(MarkdownView.prototype);
      Object.assign(fileLessView, { containerEl: { win: window }, file: null });
      vi.spyOn(app.workspace, 'getLeavesOfType').mockReturnValue([
        castTo<never>({ view: markdownView }),
        castTo<never>({ view: fileLessView }),
        castTo<never>({ view: {} })
      ]);

      await load();

      expect(timesOf('Alpha.md')).toEqual([{ created: null, modified: null, seen: null, text: 'One' }]);
    });

    it('should catch up a changed note later when the busy vault did not let it be read', async () => {
      const file = createNote('Alpha.md', '# One\n');
      index.record({ mtime: file.stat.mtime - 1, path: 'Alpha.md', snapshots: [], time: 1 });
      await index.save();
      const skippedNote = skipNextRead();

      await load();
      expect(timesOf('Alpha.md')).toEqual([]);

      await skippedNote.handBack();
      expect(timesOf('Alpha.md')).toEqual([{ created: file.stat.mtime, modified: file.stat.mtime, seen: null, text: 'One' }]);
    });

    it('should start tracking an opened note later when the busy vault did not let it be read', async () => {
      await load();
      createNote('Alpha.md', '# One\n');
      const skippedNote = skipNextRead();
      app.workspace.trigger('file-open', getFile('Alpha.md'));
      await waitForAllAsyncOperations();
      expect(index.get('Alpha.md')).toBeNull();

      await skippedNote.handBack();
      expect(timesOf('Alpha.md')).toEqual([{ created: null, modified: null, seen: null, text: 'One' }]);
    });

    it('should stop when unloaded while the index is loading', async () => {
      const on = vi.spyOn(app.metadataCache, 'on');
      vi.spyOn(index, 'load').mockImplementation(() => {
        component.unload();
        return noopAsync();
      });

      await load();

      expect(on).not.toHaveBeenCalled();
    });

    it('should stop catching up when unloaded during a read', async () => {
      const file = createNote('Alpha.md', '# One\n');
      index.trackCreated('Alpha.md', file.stat.mtime - 1);
      await index.save();
      const record = vi.spyOn(index, 'record');
      vi.spyOn(app.vault, 'cachedRead').mockImplementation(() => {
        component.unload();
        return Promise.resolve('# One\n');
      });

      await load();

      expect(record).not.toHaveBeenCalled();
    });

    it('should stop tracking an opened note when unloaded during its read', async () => {
      await load();
      createNote('Alpha.md', '# One\n');
      const record = vi.spyOn(index, 'record');
      vi.spyOn(app.vault, 'cachedRead').mockImplementation(() => {
        component.unload();
        return Promise.resolve('# One\n');
      });

      app.workspace.trigger('file-open', getFile('Alpha.md'));
      await waitForAllAsyncOperations();

      expect(record).not.toHaveBeenCalled();
    });
  });

  describe('events while the saved index loads', () => {
    it('should leave a tracked note opened meanwhile to the catch-up, which reads a metadata cache that matches its text', async () => {
      const file = createNote('Alpha.md', '# One\n\n# Two\n');
      index.trackCreated('Alpha.md', 0);
      index.record({ mtime: 0, path: 'Alpha.md', snapshots: [{ bodyHash: '', level: 1, line: 0, subtreeHash: 'changed since', text: 'One' }], time: 5 });
      await index.save();
      const releaseLoad = holdLoad();
      // Obsidian answers no cache for a note it is still parsing.
      const getFileCache = vi.spyOn(app.metadataCache, 'getFileCache').mockReturnValue(null);

      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await setTimeoutAsync(0);
      app.workspace.trigger('file-open', castTo<TFileOriginal>(file));
      await setTimeoutAsync(0);
      getFileCache.mockRestore();
      releaseLoad();
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([
        { created: 5, modified: file.stat.mtime, seen: null, text: 'One' },
        { created: file.stat.mtime, modified: file.stat.mtime, seen: null, text: 'Two' }
      ]);
    });

    it('should start tracking an untracked note opened meanwhile once the load ends', async () => {
      const file = createNote('Alpha.md', '# One\n');
      const releaseLoad = holdLoad();

      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await setTimeoutAsync(0);
      app.workspace.trigger('file-open', castTo<TFileOriginal>(file));
      releaseLoad();
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([{ created: null, modified: null, seen: null, text: 'One' }]);
    });

    it('should resume the saved history of a note that sync delivers meanwhile', async () => {
      await saveDormantNote();
      const releaseLoad = holdLoad();

      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await setTimeoutAsync(0);
      deliverNote();
      releaseLoad();
      await waitForAllAsyncOperations();

      expect(timesOf('Late.md')).toMatchObject([{ created: 5, text: 'One' }]);
    });

    it('should resume the saved history of a note that sync delivers after the load and before the catch-up', async () => {
      await saveDormantNote();
      vi.mocked(ensureMetadataCacheReady).mockImplementationOnce(() => {
        deliverNote();
        return noopAsync();
      });

      await load();

      expect(timesOf('Late.md')).toMatchObject([{ created: 5, text: 'One' }]);
    });

    it('should give a note deleted and created again meanwhile none of the saved history', async () => {
      const file = createNote('Late.md', '# One\n');
      await saveDormantNote();
      const releaseLoad = holdLoad();

      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await setTimeoutAsync(0);
      app.vault.trigger('delete', file);
      beforeParse(() => {
        app.vault.trigger('create', file);
      });
      triggerChanged(file, '# One\n');
      releaseLoad();
      await waitForAllAsyncOperations();

      expect(timesOf('Late.md')).toEqual([{ created: NOW, modified: NOW, seen: null, text: 'One' }]);
    });

    it('should abandon the load when unloaded before it ends', async () => {
      const abandonLoad = vi.spyOn(index, 'abandonLoad');
      const releaseLoad = holdLoad();

      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await setTimeoutAsync(0);
      component.unload();
      releaseLoad();
      await waitForAllAsyncOperations();

      expect(abandonLoad).toHaveBeenCalledTimes(1);
      expect(index.isLoading).toBe(false);
    });

    it.each([
      ['ask for a save once the load ends, because one asked for meanwhile may have come too early', true],
      ['not ask for a save when nothing arrived', false]
    ])('should %s', async (_name, hasChange) => {
      vi.spyOn(index, 'load').mockImplementation(() => {
        if (hasChange) {
          index.trackCreated('Alpha.md', 0);
        }
        return noopAsync();
      });
      const save = vi.spyOn(index, 'save');
      vi.useFakeTimers();
      await component.loadWithPromises();
      app.workspace.setLayoutReady__();
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_IN_MILLISECONDS + 1);
      vi.useRealTimers();
      await waitForAllAsyncOperations();

      expect(save).toHaveBeenCalledTimes(hasChange ? 1 : 0);
    });

    function deliverNote(): void {
      const file = beforeParse(() => app.vault.createSync__('Late.md', '# One\n'));
      triggerChanged(file, '# One\n');
    }

    async function saveDormantNote(): Promise<void> {
      index.record({ mtime: 1, path: 'Late.md', snapshots: [], time: 1 });
      index.record({ mtime: 1, path: 'Late.md', snapshots: [{ bodyHash: '', level: 1, line: 0, subtreeHash: '', text: 'One' }], time: 5 });
      await index.save();
    }

    /**
     * Holds the read of the saved index until the returned function is called.
     *
     * @returns Lets the read go on.
     */
    function holdLoad(): () => void {
      let releaseLoad = noop;
      const loadGate = new Promise<void>((resolve) => {
        releaseLoad = resolve;
      });
      const readSaved = app.vault.adapter.read.bind(app.vault.adapter);
      vi.spyOn(app.vault.adapter, 'read').mockImplementation(async (path) => {
        if (path === DATA_FILE_PATH) {
          await loadGate;
        }
        return await readSaved(path);
      });
      return () => {
        releaseLoad();
      };
    }
  });

  describe('seen', () => {
    let poll: () => void;

    beforeEach(async () => {
      const setInterval = vi.spyOn(window, 'setInterval');
      await load();
      const [callback, delay] = setInterval.mock.calls.at(-1) ?? [];
      expect(delay).toBe(SEEN_POLL_INTERVAL_IN_MILLISECONDS);
      poll = castTo<() => void>(callback);
      index.record({ mtime: 0, path: 'Alpha.md', snapshots: snapshotsAt([0, 10, 20]), time: 1 });
    });

    it('should stamp the headings on screen at two polls in a row, where the two overlap', () => {
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Alpha.md', toLine: 12 });
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 5, path: 'Alpha.md', toLine: 25 });

      poll();
      expect(seenOf()).toEqual([null, null, null]);
      poll();

      expect(seenOf()).toEqual([NOW, NOW, null]);
    });

    it('should stamp nothing when the two polls were in different notes', () => {
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Beta.md', toLine: 30 });
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Alpha.md', toLine: 30 });

      poll();
      poll();

      expect(seenOf()).toEqual([null, null, null]);
    });

    it('should stamp nothing when nothing was on screen at one of the polls', () => {
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Alpha.md', toLine: 30 });
      hoisted.getVisibleLineRange.mockReturnValueOnce(null);
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Alpha.md', toLine: 30 });

      poll();
      poll();
      poll();

      expect(seenOf()).toEqual([null, null, null]);
    });

    it('should stamp nothing when the two ranges do not overlap', () => {
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path: 'Alpha.md', toLine: 5 });
      hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 20, path: 'Alpha.md', toLine: 25 });

      poll();
      poll();

      expect(seenOf()).toEqual([null, null, null]);
    });

    it('should stamp nothing in a note it does not track', () => {
      const markSeen = vi.spyOn(index, 'markSeen');
      hoisted.getVisibleLineRange.mockReturnValue({ fromLine: 0, path: 'Beta.md', toLine: 5 });

      poll();
      poll();

      expect(markSeen).not.toHaveBeenCalled();
    });

    describe('time spent', () => {
      function pollAt(time: number, toLine = 9, path = 'Alpha.md'): void {
        vi.spyOn(Date, 'now').mockReturnValue(time);
        hoisted.getVisibleLineRange.mockReturnValueOnce({ fromLine: 0, path, toLine });
        poll();
      }

      it('should add the interval between two polls in the same note to the sections on screen at both', () => {
        pollAt(NOW, 19);
        expect(spentOf()).toEqual([0, 0, 0]);

        pollAt(NOW + SEEN_POLL_INTERVAL_IN_MILLISECONDS, 19);

        expect(spentOf()).toEqual([SEEN_POLL_INTERVAL_IN_MILLISECONDS / 2, SEEN_POLL_INTERVAL_IN_MILLISECONDS / 2, 0]);
      });

      it('should add no more than two poll intervals for a late poll, such as after the computer slept', () => {
        pollAt(NOW);
        pollAt(NOW + 60_000);

        expect(spentOf()).toEqual([2 * SEEN_POLL_INTERVAL_IN_MILLISECONDS, 0, 0]);
      });

      it('should add nothing once the user gave no input for the idle threshold, and resume on input', () => {
        pollAt(NOW + SPENT_IDLE_THRESHOLD_IN_MILLISECONDS);
        pollAt(NOW + SPENT_IDLE_THRESHOLD_IN_MILLISECONDS + 1000);

        expect(spentOf()).toEqual([0, 0, 0]);
        expect(seenOf()).toEqual([NOW + SPENT_IDLE_THRESHOLD_IN_MILLISECONDS + 1000, null, null]);

        window.dispatchEvent(new WheelEvent('wheel'));
        pollAt(NOW + SPENT_IDLE_THRESHOLD_IN_MILLISECONDS + 2000);

        expect(spentOf()).toEqual([1000, 0, 0]);
      });

      it('should write a note\'s time into its records when the screen moves to another note', () => {
        index.record({ mtime: 0, path: 'Beta.md', snapshots: snapshotsAt([0]), time: 1 });
        pollAt(NOW);
        pollAt(NOW + 1000);
        expect(index.get('Alpha.md')?.headings[0]?.spent).toBeUndefined();

        pollAt(NOW + 2000, 9, 'Beta.md');

        expect(index.get('Alpha.md')?.headings[0]?.spent).toEqual({ local: 1000 });
      });

      it('should save the time held when switched off', async () => {
        pollAt(NOW);
        pollAt(NOW + 1000);

        component.unload();
        await waitForAllAsyncOperations();

        expect(await app.vault.adapter.read(DATA_FILE_PATH)).toContain('"spent":{"local":1000}');
      });
    });
  });

  describe('commands', () => {
    it('should register the set created time command with the module as its lifetime owner', async () => {
      await load();

      expect(registerCommandHandlers).toHaveBeenCalledOnce();
      const commandHandlerFactory = registerCommandHandlers.mock.calls[0]?.[0] ?? ((): CommandHandler[] => []);
      expect(commandHandlerFactory().map((handler) => handler.buildCommand().id)).toEqual(['set-heading-created-time']);
      expect(registerCommandHandlers.mock.calls[0]?.[1]).toEqual({ lifetimeOwner: component });
    });

    it('should hand the command the created time format from the settings as they stand when it runs', async () => {
      await load();

      const commandHandlerFactory = registerCommandHandlers.mock.calls[0]?.[0] ?? ((): CommandHandler[] => []);
      const [handler] = commandHandlerFactory();
      settings.headingCreatedTimeFormat = 'YYYY-MM-DD HH.mm.ss';

      expect(castTo<CreatedTimeFormatReader>(handler).getCreatedTimeFormat()).toBe('YYYY-MM-DD HH.mm.ss');
    });
  });

  describe('saving', () => {
    it('should save once the debounce has passed, and not before', async () => {
      await load();
      vi.useFakeTimers();
      const save = vi.spyOn(index, 'save');

      index.trackCreated('Alpha.md', 0);
      triggerChanged(createNote('Alpha.md', '# One\n'), '# One\n');
      vi.advanceTimersByTime(SAVE_DEBOUNCE_IN_MILLISECONDS - 1);
      expect(save).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      vi.useRealTimers();
      await waitForAllAsyncOperations();

      expect(save).toHaveBeenCalledOnce();
      expect(await app.vault.adapter.read(DATA_FILE_PATH)).toContain('Alpha.md');
    });

    it('should save what is unsaved when switched off, and clear the memory', async () => {
      await load();
      index.trackCreated('Alpha.md', 0);

      component.unload();
      await waitForAllAsyncOperations();

      expect(index.getPaths()).toEqual([]);
      expect(await app.vault.adapter.read(DATA_FILE_PATH)).toContain('Alpha.md');
    });

    it('should not save when switched off with nothing unsaved', async () => {
      await load();
      const save = vi.spyOn(index, 'save');

      component.unload();
      await waitForAllAsyncOperations();

      expect(save).not.toHaveBeenCalled();
    });
  });

  /**
   * Creates a note in the mocked vault and forgets whatever its creation made the component record, so a
   * test starts from a note this module has never seen and decides itself which events it gets to see.
   *
   * @param path - The note's path.
   * @param content - Its content.
   * @returns The note.
   */
  it('should synchronize transport changes, polling and focus while ignoring acknowledgements and its own notes', async () => {
    const intervals = vi.spyOn(window, 'setInterval');
    const synchronize = vi.spyOn(index, 'synchronize').mockResolvedValue(undefined);
    await load();
    vi.useFakeTimers();
    const journal = app.vault.createSync__('Plugin data/advanced-metadata-cache/history/journal.md', '# Internal');
    const acknowledgement = app.vault.createSync__('Plugin data/advanced-metadata-cache/history/have.md', 'ack');

    triggerChanged(journal, '# Internal');
    triggerChanged(acknowledgement, 'ack');
    app.workspace.trigger('file-open', castTo<TFileOriginal>(journal));
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    await waitForAllAsyncOperations();
    expect(synchronize).toHaveBeenCalledOnce();
    expect(index.get(journal.path)).toBeNull();
    const callback = intervals.mock.calls.find(([, delay]) => delay === 30_000)?.[0];
    castTo<() => void>(callback)();
    window.dispatchEvent(new Event('focus'));
    await waitForAllAsyncOperations();
    expect(synchronize).toHaveBeenCalledTimes(3);
    component.unload();
  });

  describe('when the saved index cannot be read', () => {
    let file: TFile;

    beforeEach(async () => {
      file = createNote('Alpha.md', '# One\n\n# Two\n');
      index.trackCreated('Alpha.md', 0);
      index.record({ mtime: 0, path: 'Alpha.md', snapshots: [{ bodyHash: '', level: 1, line: 0, subtreeHash: 'changed since', text: 'One' }], time: 5 });
      await index.save();
      const readSaved = app.vault.adapter.read.bind(app.vault.adapter);
      let hasFailed = false;
      vi.spyOn(app.vault.adapter, 'read').mockImplementation(async (path) => {
        if (path === DATA_FILE_PATH && !hasFailed) {
          hasFailed = true;
          throw new Error('busy');
        }
        return await readSaved(path);
      });
      const errors: unknown[] = [];
      const handler = registerAsyncErrorEventHandler((asyncError) => {
        errors.push(asyncError);
      });
      await load();
      handler.dispose();
      drainCollectedUnhandledAsyncErrors();
      expect(errors).toHaveLength(1);
    });

    it('should read it again at the next synchronize, then catch up with the notes changed since', async () => {
      expect(timesOf('Alpha.md')).toEqual([]);

      window.dispatchEvent(new Event('focus'));
      await waitForAllAsyncOperations();

      expect(timesOf('Alpha.md')).toEqual([
        { created: 5, modified: file.stat.mtime, seen: null, text: 'One' },
        { created: file.stat.mtime, modified: file.stat.mtime, seen: null, text: 'Two' }
      ]);
      component.unload();
    });

    it('should not record a note opened meanwhile, whose saved times are not known yet', async () => {
      const record = vi.spyOn(index, 'record');
      app.workspace.trigger('file-open', castTo<TFileOriginal>(file));
      await waitForAllAsyncOperations();

      expect(record).not.toHaveBeenCalled();
      component.unload();
    });
  });

  it('should resume dormant history when its note arrives after its journal', async () => {
    index.trackCreated('Late.md', 1);
    index.record({ mtime: 1, path: 'Late.md', snapshots: [{ bodyHash: '', level: 1, line: 0, subtreeHash: '', text: 'A' }], time: 1 });
    await index.save();
    await load();
    app.vault.createSync__('Late.md', '# A');
    expect(index.get('Late.md')?.headings[0]?.created).toBe(1);
    component.unload();
  });

  it('should stop after an asynchronous unload during persistence loading', async () => {
    vi.spyOn(index, 'load').mockImplementation(async () => {
      await setTimeoutAsync(0);
      component.unload();
    });
    await load();
    expect(index.getPaths()).toEqual([]);
  });

  it('should ignore a note moved into its transport folder while its text was being read', async () => {
    await load();
    const file = createNote('Moved.md', '# A');
    vi.spyOn(app.vault, 'cachedRead').mockImplementation(() => {
      file.path = 'Plugin data/advanced-metadata-cache/history/moved.md';
      return Promise.resolve('# A');
    });
    app.workspace.trigger('file-open', castTo<TFileOriginal>(file));
    await waitForAllAsyncOperations();
    expect(index.get(file.path)).toBeNull();
    component.unload();
  });

  /**
   * Keeps the mocks from parsing a note inside its `create`, before the component hears of it. Obsidian parses it later.
   *
   * @param create - Creates the note.
   * @returns What `create` returns.
   */
  function beforeParse<T>(create: () => T): T {
    const trigger = vi.spyOn(app.metadataCache, 'trigger').mockImplementation(noop);
    const result = create();
    trigger.mockRestore();
    return result;
  }

  function createNote(path: string, content = ''): TFile {
    const file = app.vault.createSync__(path, content);
    index.delete(path);
    return file;
  }

  function getFile(path: string): TFileOriginal {
    return castTo<TFileOriginal>(app.vault.getFileByPath(path));
  }

  async function load(): Promise<void> {
    await component.loadWithPromises();
    app.workspace.setLayoutReady__();
    await setTimeoutAsync(0);
    await waitForAllAsyncOperations();
  }

  function seenOf(): (null | number)[] {
    return index.get('Alpha.md')?.headings.map((heading) => heading.seen) ?? [];
  }

  function spentOf(): number[] {
    return index.getHeadingTimes(castTo<TFileOriginal>({ path: 'Alpha.md' })).map((headingTimes) => headingTimes.spent);
  }

  function snapshotsAt(lines: readonly number[]): HeadingSnapshot[] {
    return lines.map((line) => ({ bodyHash: '', level: 1, line, subtreeHash: String(line), text: String(line) }));
  }

  type RecordedTimes = Pick<HeadingTimesRecord, 'created' | 'modified' | 'seen' | 'text'>;

  function timesOf(path: string): RecordedTimes[] {
    return index.get(path)?.headings.map(({ created, modified, seen, text }) => ({ created, modified, seen, text })) ?? [];
  }

  function triggerChanged(file: TFile, content: string): void {
    app.metadataCache.trigger('changed', file, content, app.metadataCache.getFileCache(file));
  }
});
