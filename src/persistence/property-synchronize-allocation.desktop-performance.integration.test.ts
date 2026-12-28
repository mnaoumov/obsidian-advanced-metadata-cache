import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../plugin-settings-component.ts';
import type { IndexStorage } from './index-storage.ts';
import type { PluginDataSync } from './plugin-data-sync.ts';

interface AllocationMeasurement {
  readonly bytes: number;
  readonly topFunctions: readonly string[];
}

interface ElectronDebugger {
  readonly attach: (protocolVersion: string) => void;
  readonly detach: () => void;
  readonly sendCommand: (method: string, params?: object) => Promise<unknown>;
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

interface ProfileNode {
  readonly callFrame: ProfileCallFrame;
  readonly children: readonly ProfileNode[];
  readonly selfSize: number;
}

interface PropertiesApi {
  readonly propertyValueIndex: PropertyIndex;
}

interface PropertiesPlugin {
  readonly pluginApi: PropertiesApi;
  readonly pluginDataSync: PluginDataSync;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface PropertyDocument {
  readonly properties: Readonly<Record<string, object>>;
}

interface PropertyIndex {
  readonly getPropertyNames: () => string[];
  readonly load: () => Promise<void>;
  readonly storage: MeasuredStorage;
  readonly synchronize: () => Promise<boolean>;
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
const PROPERTY_NAMES = ['alpha', 'bravo', 'charlie'];
const ROUND_COUNT = 5;
const BYTES_IN_MEGABYTE = 1_048_576;
/**
 * A round that reads the cached values allocates about 116 MB. One that reads only the registered names took 0.6 MB with
 * no new name and 1.3 MB with one.
 */
const MAX_ROUND_BYTES = 5 * BYTES_IN_MEGABYTE;
const TIMEOUT_IN_MILLISECONDS = 600_000;

describe('property synchronize allocations at large-vault scale', () => {
  it('should allocate in proportion to the registered names, not to the cached values', async () => {
    const result = await evalInObsidian({
      async callback({ app, BYTES_IN_MEGABYTE: megabyte, NOTE_COUNT: noteCount, PROPERTY_NAMES: propertyNames, ROUND_COUNT: roundCount }) {
        type StopSampling = (electronDebugger: ElectronDebugger) => Promise<string>;
        const plugin = app.plugins.getPlugin('advanced-metadata-cache') as null | PropertiesPlugin;
        if (!plugin) {
          throw new Error('Plugin not loaded');
        }
        const index = plugin.pluginApi.propertyValueIndex;
        const { storage } = index;
        const electron: unknown = window.electron;
        const remote = (electron as WindowElectron).remote;
        const electronDebugger = remote.getCurrentWebContents().debugger;
        // Made in the main process, because `@electron/remote` turns every property read of an object result into a round trip.
        const stopSampling = (remote.require('node:vm') as MainProcessVm).runInThisContext(
          '(async (electronDebugger) => JSON.stringify(await electronDebugger.sendCommand(\'HeapProfiler.stopSampling\')))'
        ) as StopSampling;

        // The live module drops the values of notes that are not in the vault and saves, which would empty the seeded cache
        // before it is measured.
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.isPropertiesModuleEnabled = false;
        });
        // The journals are read and written only on a device that syncs, which is the costlier case.
        await plugin.pluginDataSync.setSyncEnabled(true);
        electronDebugger.attach('1.3');
        try {
          await electronDebugger.sendCommand('HeapProfiler.enable');
          await storage.write(JSON.stringify({ properties: Object.fromEntries(propertyNames.map((name) => [name, createValues(name)])), version: 1 }));
          await index.load();
          await index.synchronize();

          const idle = await measure(async () => {
            if (await index.synchronize()) {
              throw new Error('A synchronize found a name nobody registered');
            }
          });
          let nameCount = 0;
          const changed = await measure(async () => {
            nameCount++;
            const name = `remote${String(nameCount)}`;
            // Written to the shared store alone, the way a name another device registered arrives.
            await storage.opened?.shared?.set(name, 1);
            if (!await index.synchronize() || !index.getPropertyNames().includes(name)) {
              throw new Error('A synchronize missed a newly registered name');
            }
          });
          const document = JSON.parse(await storage.read() ?? 'null') as null | PropertyDocument;
          const cachedCounts = propertyNames.map((name) => Object.keys(document?.properties[name] ?? {}).length);
          return { cachedCounts, changed, idle };
        } finally {
          electronDebugger.detach();
          await storage.close?.();
          await plugin.pluginDataSync.setSyncEnabled(false);
          await plugin.pluginSettingsComponent.editAndSave((settings) => {
            settings.isPropertiesModuleEnabled = true;
          });
        }

        function createValues(name: string): object {
          return Object.fromEntries(Array.from({ length: noteCount }, (_, noteIndex) => [`Allocation/${String(noteIndex)}.md`, [`${name} ${String(noteIndex)}`]]));
        }

        async function measure(round: () => Promise<void>): Promise<AllocationMeasurement> {
          // Without the collected objects the profile would show what survived, and churn is garbage by then.
          await electronDebugger.sendCommand('HeapProfiler.startSampling', {
            includeObjectsCollectedByMajorGC: true,
            includeObjectsCollectedByMinorGC: true,
            samplingInterval: 32_768
          });
          for (let roundIndex = 0; roundIndex < roundCount; roundIndex++) {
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
      input: { BYTES_IN_MEGABYTE, NOTE_COUNT, PROPERTY_NAMES, ROUND_COUNT },
      vaultPath: getTemporaryVault().path
    });
    console.warn(`Allocations of ${String(ROUND_COUNT)} synchronize rounds over ${String(NOTE_COUNT)} notes with ${String(PROPERTY_NAMES.length)} indexed properties:`, JSON.stringify(result, null, 2));
    // An emptied cache would make any synchronize look cheap.
    expect(result.cachedCounts).toEqual(PROPERTY_NAMES.map(() => NOTE_COUNT));
    expect(result.idle.bytes).toBeLessThan(MAX_ROUND_BYTES * ROUND_COUNT);
    expect(result.changed.bytes).toBeLessThan(MAX_ROUND_BYTES * ROUND_COUNT);
  }, TIMEOUT_IN_MILLISECONDS);
});
