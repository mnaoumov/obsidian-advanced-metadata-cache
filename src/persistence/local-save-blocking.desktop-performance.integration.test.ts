import type { IndexedFileRecord } from '@mnaoumov/obsidian-lib/components/incremental-file-index-component';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../plugin-settings-component.ts';
import type { IndexStorage } from './index-storage.ts';

interface BlockingMeasurement extends BlockingTimes {
  readonly savedRecordCount: number;
}

interface BlockingTimes {
  readonly durationInMilliseconds: number;
  /**
   * The longest block of each save.
   */
  readonly longestBlocksInMilliseconds: readonly number[];
}

interface FileIndex {
  readonly flush: () => Promise<void>;
  readonly setRecord: (path: string, entry: IndexedFileRecord<unknown>) => void;
}

interface IndexesApi {
  readonly getExternalLinkIndexComponent: () => IndexModule | null;
  readonly getHtmlIndexComponent: () => IndexModule | null;
  readonly getUnlinkedMentionsComponent: () => MentionsModule | null;
  readonly propertyValueIndex: PropertyIndex;
}

interface IndexesPlugin {
  readonly pluginApi: IndexesApi;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface IndexModule {
  readonly files: FileIndex;
  readonly isBuilt: boolean;
}

interface MentionNames {
  readonly setNames: (path: string, names: readonly string[]) => void;
}

interface MentionsModule extends IndexModule {
  readonly index: MentionNames;
}

interface PropertyDocument {
  readonly properties: Readonly<Record<string, object>>;
}

interface PropertyIndex {
  readonly refresh: (params: PropertyRefreshParams) => void;
  readonly register: (propertyName: string) => boolean;
  readonly save: () => Promise<void>;
  readonly storage: IndexStorage;
}

interface PropertyRefreshParams {
  readonly frontmatter: Readonly<Record<string, string>>;
  readonly path: string;
}

const NOTE_COUNT = 35_000;
const SAVE_COUNT = 5;
/**
 * A save that encoded every record to find the changed one blocked for 61 ms (properties) to 436 ms (HTML) at this
 * size, and one that takes the changed record alone for 5 ms at most. The bound is on the shortest of the saves,
 * because on a busy machine any of them can lose the processor for longer than that. There the shortest took at least
 * 40 ms before and 20 ms at most after.
 */
const MAX_SAVE_BLOCK_IN_MILLISECONDS = 30;
const TIMEOUT_IN_MILLISECONDS = 600_000;

describe('local index saves at large-vault scale', () => {
  it('should not block while saving one changed note', async () => {
    const result = await evalInObsidian({
      async callback({ app, NOTE_COUNT: noteCount, SAVE_COUNT: saveCount }) {
        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as IndexesPlugin | null;
        if (!plugin) {
          throw new Error('Plugin not loaded');
        }
        const { pluginApi, pluginSettingsComponent } = plugin;
        await pluginSettingsComponent.editAndSave((settings) => {
          Object.assign(settings, { isExternalLinksModuleEnabled: true, isHtmlModuleEnabled: true, isUnlinkedMentionsModuleEnabled: true });
          // The live module drops the values of notes that are not in the vault.
          settings.isPropertiesModuleEnabled = false;
        });
        try {
          const mentions = await getBuilt(() => pluginApi.getUnlinkedMentionsComponent());
          for (let index = 0; index < noteCount; index++) {
            mentions.index.setNames(getPath(index), [`Name${String(index)}`]);
          }
          const results: Record<string, BlockingMeasurement> = {
            externalLinks: await measureFiles(await getBuilt(() => pluginApi.getExternalLinkIndexComponent()), (index) =>
              Array.from({ length: 3 }, (_, line) => {
                const url = `https://site${String(index % 500)}.com/${String(index)}/${String(line)}`;
                return { host: `site${String(index % 500)}.com`, isInFrontmatter: false, normalizedUrl: url.slice('https://'.length), position: createPosition(line, url.length), url };
              })),
            html: await measureFiles(await getBuilt(() => pluginApi.getHtmlIndexComponent()), () => Array.from({ length: 5 }, (_, line) => ({ html: '<br>', isClosing: false, kind: 'tag', namespace: 'html', position: createPosition(line, '<br>'.length), tagName: 'br' }))),
            mentions: await measureFiles(mentions, (index) => Array.from({ length: 10 }, (_, offset) => `NAME${String((index + offset) % noteCount)}`)),
            properties: await measureProperties()
          };
          return results;
        } finally {
          await pluginApi.propertyValueIndex.storage.close?.();
          await pluginSettingsComponent.editAndSave((settings) => {
            Object.assign(settings, { isExternalLinksModuleEnabled: false, isHtmlModuleEnabled: false, isUnlinkedMentionsModuleEnabled: false });
            settings.isPropertiesModuleEnabled = true;
          });
        }

        function createPosition(line: number, length: number): object {
          const offset = line * 100;
          return { end: { col: length, line, offset: offset + length }, start: { col: 0, line, offset } };
        }

        async function getBuilt<T extends IndexModule>(getModule: () => null | T): Promise<T> {
          for (;;) {
            const $module = getModule();
            if ($module?.isBuilt) {
              return $module;
            }
            await sleep(100);
          }
        }

        function getPath(index: number): string {
          return `Blocking/${String(index)}.md`;
        }

        async function measure(save: (mtime: number) => Promise<void>): Promise<BlockingTimes> {
          let isDone = false;
          const longestBlocksInMilliseconds: number[] = [];
          let longestBlock = 0;
          const { port1, port2 } = new MessageChannel();
          const start = performance.now();
          let last = start;
          // A message task runs between any two tasks, so the longest gap between two of them is the longest block.
          port1.addEventListener('message', () => {
            const now = performance.now();
            longestBlock = Math.max(longestBlock, now - last);
            last = now;
            if (!isDone) {
              port2.postMessage(null);
            }
          });
          port1.start();
          port2.postMessage(null);
          for (let index = 0; index < saveCount; index++) {
            longestBlock = 0;
            last = performance.now();
            await save(index + 2);
            longestBlocksInMilliseconds.push(Math.max(longestBlock, performance.now() - last));
          }
          const durationInMilliseconds = performance.now() - start;
          isDone = true;
          return { durationInMilliseconds, longestBlocksInMilliseconds };
        }

        async function measureFiles($module: IndexModule, createRecord: (index: number) => unknown): Promise<BlockingMeasurement> {
          for (let index = 0; index < noteCount; index++) {
            $module.files.setRecord(getPath(index), { mtime: 1, record: createRecord(index), size: 1 });
          }
          await $module.files.flush();
          const measurement = await measure(async (mtime) => {
            $module.files.setRecord(getPath(0), { mtime, record: createRecord(0), size: 1 });
            await $module.files.flush();
          });
          return { ...measurement, savedRecordCount: await countSavedNotes($module) };
        }

        async function measureProperties(): Promise<BlockingMeasurement> {
          const index = pluginApi.propertyValueIndex;
          index.register('blocking');
          for (let noteIndex = 0; noteIndex < noteCount; noteIndex++) {
            index.refresh({ frontmatter: { blocking: `value ${String(noteIndex)}` }, path: getPath(noteIndex) });
          }
          await index.save();
          const measurement = await measure(async (mtime) => {
            index.refresh({ frontmatter: { blocking: `changed ${String(mtime)}` }, path: getPath(0) });
            await index.save();
          });
          const document = JSON.parse(await index.storage.read() ?? 'null') as null | PropertyDocument;
          return { ...measurement, savedRecordCount: Object.keys(document?.properties['blocking'] ?? {}).length };
        }

        async function countSavedNotes($module: IndexModule): Promise<number> {
          // Counted in the database, because reading the records through the module would load them all.
          const databases = await indexedDB.databases();
          const storeId = getStoreId($module);
          const name = databases.map((database) => database.name ?? '').find((candidate) => candidate.includes(app.appId) && candidate.includes(storeId));
          if (!name) {
            return 0;
          }
          return await new Promise<number>((resolve, reject) => {
            const request = indexedDB.open(name);
            request.addEventListener('error', () => {
              reject(new Error(`Could not open ${name}`));
            });
            request.addEventListener('success', () => {
              const database = request.result;
              const count = database.transaction('records').objectStore('records').count(IDBKeyRange.bound('note:Blocking/', 'note:Blocking0'));
              count.addEventListener('success', () => {
                database.close();
                resolve(count.result);
              });
            });
          });
        }

        function getStoreId($module: IndexModule): string {
          if ($module === pluginApi.getHtmlIndexComponent()) {
            return 'html-cache';
          }
          return $module === pluginApi.getExternalLinkIndexComponent() ? 'external-links-cache' : 'mentions-cache';
        }
      },
      input: { NOTE_COUNT, SAVE_COUNT },
      vaultPath: getTemporaryVault().path
    });
    console.warn(`Blocking of ${String(SAVE_COUNT)} saves of one changed note, with ${String(NOTE_COUNT)} notes indexed:`, JSON.stringify(result, null, 2));
    for (const [name, measurement] of Object.entries(result)) {
      // An emptied store would make any save look cheap.
      expect(measurement.savedRecordCount, name).toBe(NOTE_COUNT);
      expect(Math.min(...measurement.longestBlocksInMilliseconds), name).toBeLessThan(MAX_SAVE_BLOCK_IN_MILLISECONDS);
    }
  }, TIMEOUT_IN_MILLISECONDS);
});
