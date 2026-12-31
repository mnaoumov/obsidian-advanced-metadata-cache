import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';
import type { App } from 'obsidian';

import { LocalDataStore } from '@mnaoumov/obsidian-lib/data-stores/local-data-store';
import { retryOnFileSystemTimeout } from '@mnaoumov/obsidian-lib/file-system-timeout';
import { noopAsync } from '@mnaoumov/typescript-lib/function';

import type { NoteHeadingTimes } from '../modules/headings/heading-times-index.ts';
import type { PartialIndexStorage } from './index-storage.ts';
import type { PluginDataSync } from './plugin-data-sync.ts';

import { EXTERNAL_LINKS_VERSION } from '../modules/external-links/persisted-external-links.ts';
import { parsePersistedHeadingTimes } from '../modules/headings/heading-times-index.ts';
import { HTML_VERSION } from '../modules/html/persisted-html.ts';
import { parsePersistedUnlinkedMentions } from '../modules/unlinked-mentions/persisted-unlinked-mentions.ts';
import { LocalIndexStorage } from './local-index-storage.ts';
import { SharedHeadingStorage } from './shared-heading-storage.ts';
import { SharedPropertyStorage } from './shared-property-storage.ts';

interface OpenStorage {
  readonly connections: readonly LocalDataStore[];
  readonly shared: null | SharedDataStore;
  readonly storage: PartialIndexStorage;
}

interface PluginIndexStorageConstructorParams {
  readonly app: App;
  readonly getLegacyPath?: () => string;
  readonly kind: 'external-links' | 'headings' | 'html' | 'mentions' | 'properties';
  /**
   * Opens the shared stores, with this device's sync consent. Needed by the headings and properties kinds only.
   */
  readonly pluginDataSync?: PluginDataSync;
  readonly pluginId: string;
}

/**
 * How many writes a long-lived writer makes between compactions of its shared store.
 *
 * The journal grows one segment in place, so compaction is the only step that still creates and removes files in the
 * vault. At the 5 s save cadence this is one compaction per hour of continuous editing.
 */
export const COMPACT_AFTER_WRITES = 720;

/**
 * How often opening is tried while the vault is too busy, over about a minute in all. More than the usual retry, because
 * a module whose index does not open stays off until the plugin is loaded again.
 */
export const OPEN_MAX_ATTEMPTS = 8;

interface LegacyNotes {
  readonly notes: Readonly<Record<string, unknown>>;
}

interface MergeLegacyIndexParams {
  readonly existing: null | string;
  readonly json: string;
  readonly kind: PluginIndexStorageConstructorParams['kind'];
}

interface PendingLifecycle {
  readonly kind: 'forget' | 'reset';
  readonly path: string;
}

interface PropertyDocument {
  readonly properties: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
}

/**

 * Owns deferred connections, serializes migration and writes, and closes after the last queued operation.

 */
export class PluginIndexStorage implements PartialIndexStorage {
  private readonly lifecycle: PendingLifecycle[] = [];
  private opened: null | OpenStorage = null;
  private readonly params: PluginIndexStorageConstructorParams;
  private queue: Promise<void> = noopAsync();

  private writes = 0;

  public constructor(params: PluginIndexStorageConstructorParams) {
    this.params = params;
  }

  /**

   * Closes connections after every write already requested by the module.

   */
  public async close(): Promise<void> {
    await this.run(() => {
      for (const connection of this.opened?.connections ?? []) {
        connection.close();
      }
      if (this.opened?.shared) {
        this.params.pluginDataSync?.release(this.opened.shared);
      }
      this.opened = null;
      return noopAsync();
    });
  }

  public forget(path: string): void {
    this.lifecycle.push({ kind: 'forget', path });
  }

  public async getWriterId(): Promise<null | string> {
    return await this.run(async () => {
      const opened = await this.open();
      return await opened.storage.getWriterId?.() ?? null;
    });
  }

  public async read(): Promise<null | string> {
    return await this.run(async () => {
      const opened = await this.open();
      return await opened.storage.read();
    });
  }

  public async readChanges(): Promise<null | string> {
    return await this.run(async () => {
      const opened = await this.open();
      if (!opened.storage.readChanges) {
        throw new Error(`The ${this.params.kind} index storage cannot read its changes alone.`);
      }
      return await opened.storage.readChanges();
    });
  }

  public async readNotes(): Promise<null | ReadonlyMap<string, NoteHeadingTimes>> {
    return await this.run(async () => {
      const opened = await this.open();
      return await opened.storage.readNotes?.() ?? null;
    });
  }

  public reset(path: string): void {
    this.lifecycle.push({ kind: 'reset', path });
  }

  public async write(json: string): Promise<void> {
    await this.commit(json, false);
  }

  public async writeChanges(json: string): Promise<void> {
    await this.commit(json, true);
  }

  private async commit(json: string, isPartial: boolean): Promise<void> {
    const lifecycle = this.lifecycle.splice(0);
    await this.run(async () => {
      try {
        const opened = await this.open();
        for (const lifecycleEvent of lifecycle) {
          if (lifecycleEvent.kind === 'reset') {
            opened.storage.reset?.(lifecycleEvent.path);
          } else {
            opened.storage.forget?.(lifecycleEvent.path);
          }
        }
        await (isPartial ? opened.storage.writeChanges(json) : opened.storage.write(json));
        this.writes++;
        if (this.writes % COMPACT_AFTER_WRITES === 0) {
          await opened.shared?.compact();
        }
      } catch (error) {
        this.lifecycle.unshift(...lifecycle);
        throw error;
      }
    });
  }

  private getPluginDataSync(): PluginDataSync {
    const pluginDataSync = this.params.pluginDataSync;
    if (!pluginDataSync) {
      throw new Error(`The ${this.params.kind} index storage needs the plugin data sync to open its shared store.`);
    }
    return pluginDataSync;
  }

  private async open(): Promise<OpenStorage> {
    return this.opened ?? await retryOnFileSystemTimeout({
      maxAttempts: OPEN_MAX_ATTEMPTS,
      operationFunction: () => this.openOnce(),
      operationName: `Open the ${this.params.kind} index`
    });
  }

  private async openOnce(): Promise<OpenStorage> {
    const { app, kind, pluginId } = this.params;
    const connections: LocalDataStore[] = [];
    async function openLocal(storeId: string): Promise<LocalDataStore> {
      const local = await LocalDataStore.open({ pluginId, storeId, vaultId: app.appId });
      connections.push(local);
      return local;
    }
    let shared: null | SharedDataStore = null;
    try {
      let storage: PartialIndexStorage;
      if (kind === 'html') {
        storage = new LocalIndexStorage({ kind, local: await openLocal(`html-cache-v${String(HTML_VERSION)}`) });
        this.opened = { connections, shared, storage };
        return this.opened;
      }
      if (kind === 'external-links') {
        storage = new LocalIndexStorage({ kind, local: await openLocal(`external-links-cache-v${String(EXTERNAL_LINKS_VERSION)}`) });
        this.opened = { connections, shared, storage };
        return this.opened;
      }
      if (kind === 'headings') {
        const local = await openLocal('heading-observations-v1');
        shared = await this.getPluginDataSync().openShared({ kind: 'last-write-wins', local, storeId: 'heading-observations-v1' });
        const device = await local.getOrCreate('consumer-device', activeWindow.crypto.randomUUID());
        if (typeof device !== 'string') {
          throw new TypeError('Invalid heading writer identity');
        }
        storage = new SharedHeadingStorage({ device, shared });
      } else {
        storage = new LocalIndexStorage({ kind, local: await openLocal(`${kind}-cache-v1`) });
        if (kind === 'properties') {
          const local = await openLocal('property-names-v1');
          shared = await this.getPluginDataSync().openShared({ kind: 'minimum', local, storeId: 'property-names-v1' });
          storage = new SharedPropertyStorage({ local: storage, names: shared });
        }
      }
      // Its lifecycle events are checked against what was read; a local cache is read by its module alone.
      if (storage instanceof SharedHeadingStorage) {
        await storage.readNotes();
      }
      const path = this.params.getLegacyPath?.();
      if (path && await app.vault.adapter.exists(path)) {
        const json = await app.vault.adapter.read(path);
        if (!checkLegacyIndex(kind, json)) {
          throw new Error(`Cannot migrate invalid index: ${path}. The original file has been preserved.`);
        }
        const migration = await openLocal(`${kind}-migration-v1`);
        if (await migration.get('imported') !== true) {
          if (storage instanceof SharedHeadingStorage) {
            await storage.importLegacy(json);
          } else {
            await storage.write(mergeLegacyIndex({ existing: await storage.read(), json, kind }));
          }
          await migration.set('imported', true);
        }
        await app.vault.adapter.remove(path);
      }
      this.opened = { connections, shared, storage };
      return this.opened;
    } catch (error) {
      for (const connection of connections) {
        connection.close();
      }
      if (shared) {
        this.params.pluginDataSync?.release(shared);
      }
      throw error;
    }
  }

  private async run<T>(callback: () => Promise<T>): Promise<T> {
    const operation = this.queue.then(callback);
    this.queue = operation.then(() => undefined).catch(() => undefined);
    return await operation;
  }
}

function checkLegacyIndex(kind: PluginIndexStorageConstructorParams['kind'], json: string): boolean {
  try {
    if (kind === 'headings') {
      const parsed = parsePersistedHeadingTimes(json);
      const source = JSON.parse(json) as LegacyNotes;
      return parsed !== null && Object.keys(parsed.notes).length === Object.keys(source.notes).length;
    }
    if (kind === 'mentions') {
      const parsed = parsePersistedUnlinkedMentions(json);
      const source = JSON.parse(json) as LegacyNotes;
      return parsed?.notes.size === Object.keys(source.notes).length;
    }
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && 'version' in value && value.version === 1 && 'properties' in value
      && typeof value.properties === 'object' && value.properties !== null && Object.values(value.properties).every((paths: unknown) => typeof paths === 'object' && paths !== null && Object.values(paths).every((values: unknown) => Array.isArray(values) && values.every((member: unknown) => typeof member === 'string')));
  } catch {
    return false;
  }
}

function mergeLegacyIndex(params: MergeLegacyIndexParams): string {
  const { existing, json, kind } = params;
  if (existing === null) {
    return json;
  }
  if (kind === 'mentions') {
    return existing;
  }
  const current = JSON.parse(existing) as PropertyDocument;
  const imported = JSON.parse(json) as PropertyDocument;
  const properties = new Map(Object.entries(imported.properties));
  for (const [name, paths] of Object.entries(current.properties)) {
    properties.set(name, { ...properties.get(name), ...paths });
  }
  return JSON.stringify({ properties: Object.fromEntries(properties), version: 1 });
}
