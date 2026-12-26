import type { LocalDataStore } from '@mnaoumov/obsidian-lib/data-stores/local-data-store';

import type { SavedNoteMentions } from '../modules/unlinked-mentions/persisted-unlinked-mentions.ts';
import type { PartialIndexStorage } from './index-storage.ts';

import {
  EXTERNAL_LINKS_VERSION,
  parsePersistedExternalLinks
} from '../modules/external-links/persisted-external-links.ts';
import {
  HTML_VERSION,
  parsePersistedHtmlRanges
} from '../modules/html/persisted-html.ts';
import {
  parsePersistedUnlinkedMentions,
  stringifyPersistedUnlinkedMentions
} from '../modules/unlinked-mentions/persisted-unlinked-mentions.ts';

interface LocalIndexStorageConstructorParams {
  readonly kind: 'external-links' | 'html' | 'mentions' | 'properties';
  readonly local: LocalDataStore;
}

interface NoteChanges {
  readonly cleanKeys?: readonly string[];
  readonly notes: Readonly<Record<string, unknown>>;
  readonly removed: readonly string[];
  readonly version: number;
}

interface PropertyChanges extends PropertyDocument {
  readonly removed: readonly PropertyNotePair[];
}

interface PropertyDocument {
  readonly properties: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  readonly version: number;
}

type PropertyNotePair = readonly [propertyName: string, path: string];

/**
 * Stores an index as individual records. A save commits the records it is given and reads or compares no other, so its
 * cost follows the change, not the vault.
 */
export class LocalIndexStorage implements PartialIndexStorage {
  private readonly params: LocalIndexStorageConstructorParams;

  public constructor(params: LocalIndexStorageConstructorParams) {
    this.params = params;
  }

  public async read(): Promise<null | string> {
    const entries = await this.params.local.entries();
    const records = new Map(entries);
    const version = records.get('version');
    if (version === undefined) {
      return null;
    }
    if (this.params.kind === 'external-links' || this.params.kind === 'html') {
      return JSON.stringify({ notes: Object.fromEntries(entries.filter(([key]) => key.startsWith('note:')).map(([key, value]) => [key.slice('note:'.length), value])), version });
    }
    if (this.params.kind === 'mentions') {
      const notes = entries.flatMap(([key, value]) => key.startsWith('note:') ? [[key.slice('note:'.length), value]] : []);
      return stringifyPersistedUnlinkedMentions({
        cleanKeys: (records.get('cleanKeys') ?? []) as string[],
        notes: new Map(notes as [string, SavedNoteMentions][])
      });
    }
    const properties = new Map<string, Map<string, unknown>>();
    for (const [key, value] of entries) {
      if (!key.startsWith('property:')) {
        continue;
      }
      const [name, path] = JSON.parse(key.slice('property:'.length)) as [string, null | string];
      const values = properties.get(name) ?? new Map<string>();
      properties.set(name, values);
      if (path !== null) {
        values.set(path, value);
      }
    }
    return JSON.stringify({ properties: Object.fromEntries([...properties].map(([name, paths]) => [name, Object.fromEntries(paths)])), version: 1 });
  }

  /**
   * Replaces the whole index, in one transaction.
   *
   * @param json - The index.
   */
  public async write(json: string): Promise<void> {
    await this.params.local.commit({ entries: this.encode(json), shouldClear: true });
  }

  public async writeChanges(json: string): Promise<void> {
    if (this.params.kind === 'properties') {
      const { properties, removed, version } = JSON.parse(json) as PropertyChanges;
      await this.params.local.commit({
        entries: [['version', version], ...encodeProperties(properties)],
        removedKeys: removed.map(([propertyName, path]) => getPropertyKey(propertyName, path))
      });
      return;
    }
    const { cleanKeys, notes, removed, version } = JSON.parse(json) as NoteChanges;
    await this.params.local.commit({
      entries: [['version', version], ...(cleanKeys ? [['cleanKeys', cleanKeys] as [string, unknown]] : []), ...encodeNotes(Object.entries(notes))],
      removedKeys: removed.map((path) => getNoteKey(path))
    });
  }

  private encode(json: string): [string, unknown][] {
    if (this.params.kind === 'html') {
      return [['version', HTML_VERSION], ...encodeNotes(parsePersistedHtmlRanges(json))];
    }
    if (this.params.kind === 'external-links') {
      return [['version', EXTERNAL_LINKS_VERSION], ...encodeNotes(parsePersistedExternalLinks(json))];
    }
    if (this.params.kind === 'mentions') {
      const saved = parsePersistedUnlinkedMentions(json);
      if (!saved) {
        throw new Error('Invalid unlinked mentions checkpoint');
      }
      return [['version', 1], ['cleanKeys', saved.cleanKeys], ...encodeNotes(saved.notes)];
    }
    const saved = JSON.parse(json) as PropertyDocument;
    if (saved.version !== 1) {
      throw new Error('Invalid property values checkpoint');
    }
    return [['version', 1], ...encodeProperties(saved.properties)];
  }
}

function encodeNotes(notes: Iterable<readonly [string, unknown]>): [string, unknown][] {
  return [...notes].map(([path, note]) => [getNoteKey(path), note]);
}

function encodeProperties(properties: PropertyDocument['properties']): [string, unknown][] {
  return Object.entries(properties).flatMap(([propertyName, valuesByPath]): [string, unknown][] => [
    // The name's own record keeps a property registered that no note carries.
    [getPropertyKey(propertyName, null), null],
    ...Object.entries(valuesByPath).map(([path, values]): [string, unknown] => [getPropertyKey(propertyName, path), values])
  ]);
}

function getNoteKey(path: string): string {
  return `note:${path}`;
}

function getPropertyKey(propertyName: string, path: null | string): string {
  return `property:${JSON.stringify([propertyName, path])}`;
}
