import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { IndexStorage } from './index-storage.ts';
import type { PluginDataSync } from './plugin-data-sync.ts';

interface BlockingMeasurement {
  readonly durationInMilliseconds: number;
  readonly functionsInMilliseconds: readonly string[];
  readonly longestBlockInMilliseconds: number;
}

interface CpuProfile {
  readonly nodes: readonly CpuProfileNode[];
  readonly samples: readonly number[];
  readonly timeDeltas: readonly number[];
}

interface CpuProfileNode {
  readonly callFrame: ProfileCallFrame;
  readonly children?: readonly number[];
  readonly id: number;
}

interface ElectronDebugger {
  readonly attach: (protocolVersion: string) => void;
  readonly detach: () => void;
  readonly sendCommand: (method: string, params?: object) => Promise<unknown>;
}

interface HeadingIndex {
  readonly storage: MeasuredStorage;
}

interface HeadingsApi {
  readonly headingTimesIndex: HeadingIndex;
}

interface HeadingsPlugin {
  readonly pluginApi: HeadingsApi;
  readonly pluginDataSync: PluginDataSync;
}

interface MainProcessVm {
  readonly runInThisContext: (code: string) => unknown;
}

interface MeasuredStorage extends IndexStorage {
  readonly opened: null | OpenStores;
}

interface OpenStores {
  readonly shared: null | SharedDataStore;
}

interface ProfileCallFrame {
  readonly functionName: string;
}

interface Remote {
  readonly getCurrentWebContents: () => WebContents;
  readonly require: (moduleName: string) => unknown;
}

interface StopProfileResult {
  readonly profile: CpuProfile;
}

interface WebContents {
  readonly debugger: ElectronDebugger;
}

interface WindowElectron {
  readonly remote: Remote;
}

const NOTE_COUNT = 35_000;
/**
 * About 800 bytes a note, as a real vault of this size holds.
 */
const HEADINGS_PER_NOTE = 5;
const SAVE_COUNT = 5;
/**
 * A save of one changed note, and the synchronize after it, on a store of {@link NOTE_COUNT} notes: writing the whole
 * store at each save blocked for seconds.
 */
const MAX_SAVE_BLOCK_IN_MILLISECONDS = 200;
const TIMEOUT_IN_MILLISECONDS = 600_000;

describe('heading store blocking at large-vault scale', () => {
  it('should not block while saving one changed note', async () => {
    const result = await evalInObsidian({
      async callback({ app, HEADINGS_PER_NOTE: headingsPerNote, NOTE_COUNT: noteCount, SAVE_COUNT: saveCount }) {
        type StopProfile = (electronDebugger: ElectronDebugger) => Promise<string>;
        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as HeadingsPlugin | null;
        if (!plugin) {
          throw new Error('Plugin not loaded');
        }
        const storage = plugin.pluginApi.headingTimesIndex.storage;
        const electron: unknown = window.electron;
        const remote = (electron as WindowElectron).remote;
        const electronDebugger = remote.getCurrentWebContents().debugger;
        // Made in the main process, because `@electron/remote` turns every property read of an object result into a round trip.
        const stopProfile = (remote.require('node:vm') as MainProcessVm).runInThisContext(
          '(async (electronDebugger) => JSON.stringify(await electronDebugger.sendCommand(\'Profiler.stop\')))'
        ) as StopProfile;

        await plugin.pluginDataSync.setSyncEnabled(true);
        electronDebugger.attach('1.3');
        try {
          await electronDebugger.sendCommand('Profiler.enable');
          await storage.write(JSON.stringify({ notes: Object.fromEntries(Array.from({ length: noteCount }, (_, index) => [getPath(index), createNote(index, 1)])), version: 1 }));
          await storage.opened?.shared?.compact();
          await storage.close?.();

          const open = await measure(async () => {
            await storage.read();
          });
          await storage.readChanges?.();
          let mtime = 1;
          const save = await measure(async () => {
            for (let index = 0; index < saveCount; index++) {
              mtime++;
              await storage.writeChanges?.(JSON.stringify({ notes: { [getPath(0)]: createNote(0, mtime) }, version: 1 }));
              await storage.readChanges?.();
            }
          });
          return { open, save };
        } finally {
          electronDebugger.detach();
          await storage.close?.();
          await plugin.pluginDataSync.setSyncEnabled(false);
        }

        function getPath(index: number): string {
          // Every suite that fills the shared heading store uses these paths, so together they replace its records rather than outgrow a snapshot.
          return `Scale/${String(index)}.md`;
        }

        function createNote(index: number, mtime: number): object {
          return {
            headings: Array.from({ length: headingsPerNote }, (_, line) => ({ bodyHash: String(index), created: index, level: 1, line, modified: index, seen: null, subtreeHash: String(index), text: `Heading ${String(line)} of note ${String(index)}` })),
            mtime
          };
        }

        async function measure(callback: () => Promise<void>): Promise<BlockingMeasurement> {
          await electronDebugger.sendCommand('Profiler.start');
          let isDone = false;
          let longestBlockInMilliseconds = 0;
          const { port1, port2 } = new MessageChannel();
          const start = performance.now();
          let last = start;
          // A message task runs between any two tasks, so the longest gap between two of them is the longest block.
          port1.addEventListener('message', () => {
            const now = performance.now();
            longestBlockInMilliseconds = Math.max(longestBlockInMilliseconds, now - last);
            last = now;
            if (!isDone) {
              port2.postMessage(null);
            }
          });
          port1.start();
          port2.postMessage(null);
          await callback();
          const durationInMilliseconds = performance.now() - start;
          longestBlockInMilliseconds = Math.max(longestBlockInMilliseconds, performance.now() - last);
          isDone = true;

          const { profile } = JSON.parse(await stopProfile(electronDebugger)) as StopProfileResult;
          const nodesById = new Map(profile.nodes.map((node) => [node.id, node]));
          const parentIds = new Map(profile.nodes.flatMap((node) => (node.children ?? []).map((childId): [number, number] => [childId, node.id])));
          const times = new Map<string, number>();
          for (const [sampleIndex, sample] of profile.samples.entries()) {
            const names = new Set<string>();
            for (let id: number | undefined = sample; id !== undefined; id = parentIds.get(id)) {
              names.add(nodesById.get(id)?.callFrame.functionName ?? '');
            }
            for (const name of names) {
              times.set(name, (times.get(name) ?? 0) + (profile.timeDeltas[sampleIndex + 1] ?? 0) / 1000);
            }
          }
          return {
            durationInMilliseconds,
            functionsInMilliseconds: [...times].sort(([, left], [, right]) => right - left).slice(0, 25).map(([name, time]) => `${name || '(anonymous)'} ${time.toFixed(0)}`),
            longestBlockInMilliseconds
          };
        }
      },
      input: { HEADINGS_PER_NOTE, NOTE_COUNT, SAVE_COUNT },
      vaultPath: getTemporaryVault().path
    });
    console.warn(`Blocking of a heading store with ${String(NOTE_COUNT)} notes:`, JSON.stringify(result, null, 2));
    expect(result.save.longestBlockInMilliseconds).toBeLessThan(MAX_SAVE_BLOCK_IN_MILLISECONDS);
  }, TIMEOUT_IN_MILLISECONDS);
});
