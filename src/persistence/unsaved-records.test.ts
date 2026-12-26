import type { IndexedFileRecord } from '@mnaoumov/obsidian-lib/components/incremental-file-index-component';

import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import {
  saveRecordChanges,
  UnsavedRecords
} from './unsaved-records.ts';

describe('UnsavedRecords', () => {
  type Records = Map<string, IndexedFileRecord<readonly string[]>>;
  let records: Records;
  let unsavedRecords: UnsavedRecords<readonly string[]>;
  const writeChanges = vi.fn<(json: string) => Promise<void>>();

  beforeEach(() => {
    writeChanges.mockReset().mockResolvedValue(undefined);
    records = new Map();
    unsavedRecords = new UnsavedRecords();
  });

  function set(path: string, mtime: number, record: readonly string[] = []): void {
    records.set(path, { mtime, record, size: 1 });
    unsavedRecords.mark(path);
  }

  function remove(path: string): void {
    records.delete(path);
    unsavedRecords.mark(path);
  }

  async function save(): Promise<unknown> {
    writeChanges.mockClear();
    await saveRecordChanges({ records, unsavedRecords, version: 1, writeChanges });
    return JSON.parse(writeChanges.mock.calls[0]?.[0] ?? 'null');
  }

  it('should write only the records touched since the last save, and nothing when none was', async () => {
    set('A.md', 1);
    set('B.md', 1);
    expect(await save()).toMatchObject({ notes: { 'A.md': { mtime: 1 }, 'B.md': { mtime: 1 } }, removed: [] });
    expect(await save()).toBeNull();
    set('A.md', 2);
    remove('B.md');
    expect(await save()).toEqual({ notes: { 'A.md': { mtime: 2, record: [], size: 1 } }, removed: ['B.md'], version: 1 });
  });

  it('should not write a note scanned again with the same result', async () => {
    set('A.md', 1, ['alpha']);
    await save();
    set('A.md', 1, ['alpha']);
    expect(await save()).toBeNull();
    set('A.md', 1, ['bravo']);
    expect(await save()).toMatchObject({ notes: { 'A.md': { record: ['bravo'] } } });
  });

  it('should write nothing for restored records, remove the ones the index did not take over, and keep a change made while they were read', async () => {
    const saved: Records = new Map([['A.md', { mtime: 1, record: [], size: 1 }], ['Gone.md', { mtime: 1, record: [], size: 1 }]]);
    set('New.md', 5);
    unsavedRecords.reset(saved);
    records.set('A.md', { mtime: 1, record: [], size: 1 });
    expect(await save()).toEqual({ notes: { 'New.md': { mtime: 5, record: [], size: 1 } }, removed: ['Gone.md'], version: 1 });
  });

  it('should write a failed change again, whatever it is by then', async () => {
    set('A.md', 1);
    set('B.md', 1);
    set('C.md', 1);
    await save();
    set('A.md', 2);
    set('B.md', 2);
    remove('C.md');
    writeChanges.mockRejectedValueOnce(new Error('quota'));
    await expect(saveRecordChanges({ records, unsavedRecords, version: 1, writeChanges })).rejects.toThrow('quota');
    // Back to what was saved before the failed write, which may still have reached the disk.
    set('A.md', 1);
    remove('B.md');
    expect(await save()).toEqual({ notes: { 'A.md': { mtime: 1, record: [], size: 1 } }, removed: ['B.md', 'C.md'], version: 1 });
  });
});
