import {
  describe,
  expect,
  it
} from 'vitest';

import { createInMemoryIndexStorage } from '../../scripts/helpers/in-memory-index-storage.ts';

const EMPTY_NOTE = { mtime: 1, record: [], size: 0 };

function parse(json: null | string): unknown {
  return JSON.parse(json ?? 'null');
}

describe('LocalIndexStorage', () => {
  it.each(['external-links', 'html'] as const)('should commit only the given changes of the %s records, reading none', async (kind) => {
    const { commit, records, storage } = createInMemoryIndexStorage(kind);
    expect(await storage.read()).toBeNull();
    await storage.write(JSON.stringify({ notes: { 'Alpha.md': EMPTY_NOTE, 'Bravo.md': EMPTY_NOTE, 'Charlie.md': EMPTY_NOTE }, version: 1 }));
    commit.mockClear();
    const changed = { ...EMPTY_NOTE, mtime: 2 };
    await storage.writeChanges(JSON.stringify({ notes: { 'Alpha.md': changed }, removed: ['Bravo.md'], version: 1 }));
    expect(commit.mock.calls).toEqual([[{ entries: [['version', 1], ['note:Alpha.md', changed]], removedKeys: ['note:Bravo.md'] }]]);
    expect(parse(await storage.read())).toEqual({ notes: { 'Alpha.md': changed, 'Charlie.md': EMPTY_NOTE }, version: 1 });
    records.set('version', 2);
    expect(parse(await storage.read())).toMatchObject({ version: 2 });
  });

  it('should drop every other record when the whole index is written', async () => {
    const { storage } = createInMemoryIndexStorage('html');
    await storage.write(JSON.stringify({ notes: { 'Alpha.md': EMPTY_NOTE }, version: 1 }));
    await storage.write(JSON.stringify({ notes: { 'Bravo.md': EMPTY_NOTE }, version: 1 }));
    expect(parse(await storage.read())).toEqual({ notes: { 'Bravo.md': EMPTY_NOTE }, version: 1 });
  });

  it('should tolerate an empty checkpoint with no clean-key list and unrelated undefined records', async () => {
    const { records, storage } = createInMemoryIndexStorage('mentions');
    records.set('version', 1);
    records.set('unrelated', undefined);
    expect(parse(await storage.read())).toEqual({ cleanKeys: [], keys: [], notes: {}, version: 1 });
  });

  it('should keep the saved clean keys unless the changes carry new ones', async () => {
    const { records, storage } = createInMemoryIndexStorage('mentions');
    await storage.write(JSON.stringify({ cleanKeys: [0], keys: ['alpha', 'bravo'], notes: { 'A.md': { keys: [1], mtime: 1, size: 2 } }, version: 1 }));
    const note = { mentionKeys: ['bravo'], mtime: 2, size: 2 };
    await storage.writeChanges(JSON.stringify({ notes: { 'B.md': note }, removed: ['A.md'], version: 1 }));
    expect([...records]).toEqual([['version', 1], ['cleanKeys', ['alpha']], ['note:B.md', note]]);
    await storage.writeChanges(JSON.stringify({ cleanKeys: ['bravo'], notes: {}, removed: [], version: 1 }));
    expect(parse(await storage.read())).toEqual({ cleanKeys: [0], keys: ['bravo'], notes: { 'B.md': { keys: [0], mtime: 2, size: 2 } }, version: 1 });
  });

  it('should commit only the given property values and remove the given pairs', async () => {
    const { commit, storage } = createInMemoryIndexStorage('properties');
    await storage.write(JSON.stringify({ properties: { due: { 'A.md': ['2026'], 'B.md': ['2027'], 'C.md': ['2030'] } }, version: 1 }));
    commit.mockClear();
    await storage.writeChanges(JSON.stringify({ properties: { due: { 'A.md': ['2028'] }, empty: {} }, removed: [['due', 'B.md']], version: 1 }));
    expect(commit.mock.calls[0]?.[0].entries).toHaveLength(4);
    expect(commit.mock.calls[0]?.[0].removedKeys).toHaveLength(1);
    expect(parse(await storage.read())).toEqual({ properties: { due: { 'A.md': ['2028'], 'C.md': ['2030'] }, empty: {} }, version: 1 });
  });

  it('should preserve special property names, and refuse a document that is not an index', async () => {
    const { storage } = createInMemoryIndexStorage('properties');
    const properties = Object.fromEntries([['__proto__', { 'A.md': ['value'] }], ['empty', {}]]);
    await storage.write(JSON.stringify({ properties, version: 1 }));
    expect(parse(await storage.read())).toEqual({ properties, version: 1 });
    await expect(storage.write(JSON.stringify({ properties: {}, version: 2 }))).rejects.toThrow('Invalid property values');
    await expect(createInMemoryIndexStorage('mentions').storage.write('{')).rejects.toThrow('Invalid unlinked mentions');
  });
});
