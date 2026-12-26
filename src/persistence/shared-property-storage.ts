import type { SharedDataStore } from '@mnaoumov/obsidian-lib/data-stores/shared-data-store';

import type { PartialIndexStorage } from './index-storage.ts';

interface PropertyDocument {
  readonly properties: Record<string, unknown>;
  readonly version: number;
}

interface SharedPropertyStorageConstructorParams {
  readonly local: PartialIndexStorage;
  readonly names: SharedDataStore;
}

/**

 * Derived values stay local; the grow-only registration set is authoritative shared state.

 */
export class SharedPropertyStorage implements PartialIndexStorage {
  /**
   * The names store's revision at the previous read, or `null` before the first one.
   */
  private lastRevision: null | number = null;
  private readonly params: SharedPropertyStorageConstructorParams;

  public constructor(params: SharedPropertyStorageConstructorParams) {
    this.params = params;
  }

  public async read(): Promise<string> {
    const json = await this.params.local.read();
    const document = json === null ? { properties: {}, version: 1 } : JSON.parse(json) as PropertyDocument;
    await this.params.names.synchronize();
    for (const [name] of this.params.names.entries()) {
      if (!Object.hasOwn(document.properties, name)) {
        Object.defineProperty(document.properties, name, { enumerable: true, value: {} });
      }
    }
    this.lastRevision = this.params.names.revision;
    return JSON.stringify(document);
  }

  /**
   * Reads only the names registered since the previous read, each with no values, and never the local cache of values:
   * a value is derived on each device, so another device can bring nothing but a name.
   *
   * @returns The new names, or `null` when there is none.
   */
  public async readChanges(): Promise<null | string> {
    const { names } = this.params;
    await names.synchronize();
    if (names.revision === this.lastRevision) {
      return null;
    }
    const changedKeys = this.lastRevision === null ? null : names.changedKeys(this.lastRevision);
    const changedNames = changedKeys ?? names.entries().map(([name]) => name);
    this.lastRevision = names.revision;
    return JSON.stringify({ properties: Object.fromEntries(changedNames.map((name) => [name, {}])), version: 1 });
  }

  public async write(json: string): Promise<void> {
    await this.shareNames(json);
    await this.params.local.write(json);
  }

  public async writeChanges(json: string): Promise<void> {
    await this.shareNames(json);
    await this.params.local.writeChanges(json);
  }

  private async shareNames(json: string): Promise<void> {
    const document = JSON.parse(json) as PropertyDocument;
    const newNames = Object.keys(document.properties).filter((name) => this.params.names.get(name) === undefined);
    await this.params.names.setMany(newNames.map((name) => [name, 1]));
  }
}
