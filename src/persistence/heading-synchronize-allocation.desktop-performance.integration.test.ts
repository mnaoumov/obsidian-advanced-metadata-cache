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

interface AllocationMeasurement {
  readonly bytes: number;
  readonly topFunctions: readonly string[];
}

interface ChangedNotes {
  readonly notes: object;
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
  readonly storage: IndexStorage;
}

interface ProfileCallFrame {
  readonly functionName: string;
}

interface ProfileNode {
  readonly callFrame: ProfileCallFrame;
  readonly children: readonly ProfileNode[];
  readonly selfSize: number;
}

interface Remote {
  readonly getCurrentWebContents: () => WebContents;
  readonly require: (moduleName: string) => unknown;
}

interface SamplingProfile {
  readonly head: ProfileNode;
}

interface StopSamplingResult {
  readonly profile: SamplingProfile;
}

interface WebContents {
  readonly debugger: ElectronDebugger;
}

interface WindowElectron {
  readonly remote: Remote;
}

const NOTE_COUNT = 35_000;
const ROUND_COUNT = 5;
const BYTES_IN_MEGABYTE = 1_048_576;
/**
 * A round that reads every record allocates about 45 MB. One that reads only the changed ones took under 2 MB with no
 * change and about 9 MB with one, nearly all of it the library's walk over its key maps.
 */
const MAX_ROUND_BYTES = 20 * BYTES_IN_MEGABYTE;
/**
 * What a save with nothing to write allocates, which is what it captures when it is called: 3.6 MB while it copied the
 * map of every path's incarnation. That garbage fed the collections which then landed inside the copy.
 */
const MAX_SAVE_CAPTURE_BYTES = BYTES_IN_MEGABYTE / 4;
const TIMEOUT_IN_MILLISECONDS = 600_000;

describe('heading synchronize allocations at large-vault scale', () => {
  it('should allocate in proportion to what changed, not to the store', async () => {
    const result = await evalInObsidian({
      async callback({ app, BYTES_IN_MEGABYTE: megabyte, NOTE_COUNT: noteCount, ROUND_COUNT: roundCount }) {
        type StopSampling = (electronDebugger: ElectronDebugger) => Promise<string>;
        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as HeadingsPlugin | null;
        if (!plugin) {
          throw new Error('Plugin not loaded');
        }
        const storage = plugin.pluginApi.headingTimesIndex.storage;
        const electron: unknown = window.electron;
        const remote = (electron as WindowElectron).remote;
        const electronDebugger = remote.getCurrentWebContents().debugger;
        // Made in the main process, because `@electron/remote` turns every property read of an object result into a round trip.
        const stopSampling = (remote.require('node:vm') as MainProcessVm).runInThisContext(
          '(async (electronDebugger) => JSON.stringify(await electronDebugger.sendCommand(\'HeapProfiler.stopSampling\')))'
        ) as StopSampling;

        // The journals are read and written only on a device that syncs, which is the costlier case.
        await plugin.pluginDataSync.setSyncEnabled(true);
        electronDebugger.attach('1.3');
        try {
          await electronDebugger.sendCommand('HeapProfiler.enable');
          await storage.write(JSON.stringify({ notes: Object.fromEntries(Array.from({ length: noteCount }, (_, index) => [getPath(index), createNote(index, 1)])), version: 1 }));
          // A synchronize reads every journal segment again, whatever changed. Seeding leaves the whole store in the journal,
          // which a device in use compacts into a snapshot that is read once.
          await storage.opened?.shared?.compact();
          await storage.read();
          await storage.readChanges?.();

          const idle = await measure(async () => {
            const json = await storage.readChanges?.();
            if (json !== null) {
              throw new Error('A synchronize found a change nobody made');
            }
          });
          let mtime = 1;
          const changed = await measure(async () => {
            mtime++;
            await storage.writeChanges?.(JSON.stringify({ notes: { [getPath(0)]: createNote(0, mtime) }, version: 1 }));
            const changes = JSON.parse(await storage.readChanges?.() ?? 'null') as ChangedNotes | null;
            if (Object.keys(changes?.notes ?? {}).join('') !== getPath(0)) {
              throw new Error('A synchronize did not answer exactly the changed note');
            }
          });
          // Nothing differs from the last save, so what is left is what the save captures when it is called.
          const unchangedJson = JSON.stringify({ notes: { [getPath(1)]: createNote(1, 1) }, version: 1 });
          await storage.writeChanges?.(unchangedJson);
          const capture = await measure(async () => {
            await storage.opened?.storage.writeChanges?.(unchangedJson);
          });
          return { capture, changed, idle };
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
            headings: [{ bodyHash: String(index), created: index, level: 1, line: 0, modified: index, seen: null, subtreeHash: String(index), text: `Heading ${String(index)}` }],
            mtime
          };
        }

        async function measure(round: () => Promise<void>): Promise<AllocationMeasurement> {
          // Without the collected objects the profile would show what survived, and churn is garbage by then.
          await electronDebugger.sendCommand('HeapProfiler.startSampling', {
            includeObjectsCollectedByMajorGC: true,
            includeObjectsCollectedByMinorGC: true,
            samplingInterval: 32_768
          });
          for (let index = 0; index < roundCount; index++) {
            await round();
          }
          const { profile } = JSON.parse(await stopSampling(electronDebugger)) as StopSamplingResult;
          const sizes = new Map<string, number>();
          const nodes = [profile.head];
          let bytes = 0;
          while (nodes.length > 0) {
            const node = nodes.pop();
            if (!node) {
              continue;
            }
            bytes += node.selfSize;
            sizes.set(node.callFrame.functionName, (sizes.get(node.callFrame.functionName) ?? 0) + node.selfSize);
            nodes.push(...node.children);
          }
          const topFunctions = [...sizes].sort(([, left], [, right]) => right - left).slice(0, 8).map(([name, size]) => `${name || '(anonymous)'} ${(size / megabyte).toFixed(1)} MB`);
          return { bytes, topFunctions };
        }
      },
      input: { BYTES_IN_MEGABYTE, NOTE_COUNT, ROUND_COUNT },
      vaultPath: getTemporaryVault().path
    });
    console.warn(`Allocations of ${String(ROUND_COUNT)} synchronize rounds over ${String(NOTE_COUNT)} tracked notes:`, JSON.stringify(result, null, 2));
    expect(result.capture.bytes).toBeLessThan(MAX_SAVE_CAPTURE_BYTES * ROUND_COUNT);
    expect(result.idle.bytes).toBeLessThan(MAX_ROUND_BYTES * ROUND_COUNT);
    expect(result.changed.bytes).toBeLessThan(MAX_ROUND_BYTES * ROUND_COUNT);
  }, TIMEOUT_IN_MILLISECONDS);
});
