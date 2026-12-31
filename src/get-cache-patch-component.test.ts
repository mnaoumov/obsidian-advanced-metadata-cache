import type {
  CachedMetadata,
  MetadataCache
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { GetCachePatchComponent } from './get-cache-patch-component.ts';

const NOTE_CACHE: CachedMetadata = { sections: [] };
const ENTRY: CachedMetadata = { frontmatterLinks: [] };

describe('GetCachePatchComponent', () => {
  let component: GetCachePatchComponent;
  let coreAnswers: Map<string, CachedMetadata>;
  let entries: Map<string, CachedMetadata>;
  let metadataCache: MetadataCache;
  let originalGetCache: MetadataCache['getCache'];

  beforeEach(() => {
    coreAnswers = new Map([['note.md', NOTE_CACHE], ['supplied.canvas', {}]]);
    entries = new Map();
    originalGetCache = vi.fn((path: string) => coreAnswers.get(path) ?? null);
    metadataCache = castTo<MetadataCache>({ getCache: originalGetCache });
    component = new GetCachePatchComponent({ entries, metadataCache });
    component.load();
  });

  it('hands on the core answer for a path without an entry, whether or not others have one', () => {
    expect(metadataCache.getCache('note.md')).toBe(NOTE_CACHE);
    expect(metadataCache.getCache('supplied.canvas')).toBe(coreAnswers.get('supplied.canvas'));

    entries.set('supplied.canvas', ENTRY);
    expect(metadataCache.getCache('note.md')).toBe(NOTE_CACHE);
    expect(metadataCache.getCache('missing.md')).toBeNull();
  });

  it('supplies an entry where core answers an empty object or null', () => {
    entries.set('supplied.canvas', ENTRY);
    entries.set('unknown.canvas', ENTRY);

    expect(metadataCache.getCache('supplied.canvas')).toBe(ENTRY);
    expect(metadataCache.getCache('unknown.canvas')).toBe(ENTRY);
  });

  it('lets a non-empty answer from another owner win', () => {
    const otherOwnerEntry: CachedMetadata = { frontmatter: { status: 'draft' } };
    coreAnswers.set('supplied.canvas', otherOwnerEntry);
    entries.set('supplied.canvas', ENTRY);

    expect(metadataCache.getCache('supplied.canvas')).toBe(otherOwnerEntry);
  });

  it('calls the original on the metadata cache itself and puts it back on unload', () => {
    metadataCache.getCache('note.md');
    expect(vi.mocked(originalGetCache).mock.contexts).toEqual([metadataCache]);

    component.unload();
    expect(metadataCache.getCache).toBe(originalGetCache);
  });
});
