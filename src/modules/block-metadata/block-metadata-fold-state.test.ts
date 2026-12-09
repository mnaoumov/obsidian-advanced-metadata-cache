import dedent from 'dedent';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { BlockMetadataFoldStateStorage } from './block-metadata-fold-state.ts';

import {
  BlockMetadataFoldState,
  getFenceOrdinal
} from './block-metadata-fold-state.ts';

class MemoryStorage implements BlockMetadataFoldStateStorage {
  public saveCount = 0;

  public constructor(public value: unknown = null) {}

  public load(): unknown {
    return this.value;
  }

  public save(value: Parameters<BlockMetadataFoldStateStorage['save']>[0]): void {
    this.saveCount++;
    this.value = value === null ? null : structuredClone(value);
  }
}

describe('BlockMetadataFoldState', () => {
  it('should report a fence folded until it is unfolded, and folded again after it is folded', () => {
    const foldState = new BlockMetadataFoldState(new MemoryStorage());
    expect(foldState.isOpen('a.md', 0)).toBe(false);

    foldState.setOpen('a.md', 0, true);
    expect(foldState.isOpen('a.md', 0)).toBe(true);
    expect(foldState.isOpen('a.md', 1)).toBe(false);
    expect(foldState.isOpen('b.md', 0)).toBe(false);

    foldState.setOpen('a.md', 0, false);
    expect(foldState.isOpen('a.md', 0)).toBe(false);
  });

  it('should keep the state in its storage, so a new instance (a restart) reads it back', () => {
    const storage = new MemoryStorage();
    const foldState = new BlockMetadataFoldState(storage);
    foldState.setOpen('a.md', 2, true);
    foldState.setOpen('a.md', 0, true);
    expect(storage.value).toEqual({ 'a.md': [0, 2] });

    const restarted = new BlockMetadataFoldState(storage);
    expect(restarted.isOpen('a.md', 0)).toBe(true);
    expect(restarted.isOpen('a.md', 2)).toBe(true);
    expect(restarted.isOpen('a.md', 1)).toBe(false);

    restarted.setOpen('a.md', 0, false);
    restarted.setOpen('a.md', 2, false);
    expect(storage.value).toBeNull();
  });

  it('should ignore a malformed stored value and malformed entries', () => {
    expect(new BlockMetadataFoldState(new MemoryStorage('text')).isOpen('a.md', 0)).toBe(false);
    expect(new BlockMetadataFoldState(new MemoryStorage([0])).isOpen('a.md', 0)).toBe(false);

    const foldState = new BlockMetadataFoldState(new MemoryStorage({ 'a.md': [0, -1, 1.5, 'x'], 'b.md': 3, 'c.md': [] }));
    expect(foldState.isOpen('a.md', 0)).toBe(true);
    expect(foldState.isOpen('a.md', -1)).toBe(false);
    expect(foldState.isOpen('b.md', 3)).toBe(false);
  });

  it('should save nothing when a toggle reports the state it already has', () => {
    const storage = new MemoryStorage();
    const foldState = new BlockMetadataFoldState(storage);
    foldState.setOpen('a.md', 0, false);
    foldState.setOpen('a.md', 0, true);
    foldState.setOpen('a.md', 0, true);
    expect(storage.saveCount).toBe(1);
  });

  it('should keep every unfolded fence of a note until the last one is folded', () => {
    const foldState = new BlockMetadataFoldState(new MemoryStorage());
    foldState.setOpen('a.md', 0, true);
    foldState.setOpen('a.md', 1, true);

    foldState.setOpen('a.md', 0, false);
    expect(foldState.isOpen('a.md', 0)).toBe(false);
    expect(foldState.isOpen('a.md', 1)).toBe(true);

    foldState.setOpen('a.md', 1, false);
    expect(foldState.isOpen('a.md', 1)).toBe(false);
  });

  it('should save nothing when a rename or a delete touches no note with an unfolded fence', () => {
    const storage = new MemoryStorage();
    const foldState = new BlockMetadataFoldState(storage);
    foldState.setOpen('b.md', 0, true);
    const saveCount = storage.saveCount;

    foldState.renamePath('a.md', 'renamed.md', false);
    foldState.deletePath('folder', true);

    expect(storage.saveCount).toBe(saveCount);
    expect(foldState.isOpen('renamed.md', 0)).toBe(false);
    expect(foldState.isOpen('b.md', 0)).toBe(true);
  });

  it('should carry the state of a renamed note, and of the notes under a renamed folder', () => {
    const storage = new MemoryStorage();
    const foldState = new BlockMetadataFoldState(storage);
    foldState.setOpen('a.md', 0, true);
    foldState.setOpen('folder/b.md', 1, true);
    foldState.setOpen('folder-other/c.md', 0, true);

    foldState.renamePath('a.md', 'renamed.md', false);
    foldState.renamePath('folder', 'moved', true);

    expect(foldState.isOpen('a.md', 0)).toBe(false);
    expect(foldState.isOpen('renamed.md', 0)).toBe(true);
    expect(foldState.isOpen('folder/b.md', 1)).toBe(false);
    expect(foldState.isOpen('moved/b.md', 1)).toBe(true);
    expect(foldState.isOpen('folder-other/c.md', 0)).toBe(true);
    expect(storage.value).toEqual({ 'folder-other/c.md': [0], 'moved/b.md': [1], 'renamed.md': [0] });
  });

  it('should forget a deleted note, the notes under a deleted folder, and notes that no longer exist', () => {
    const storage = new MemoryStorage();
    const foldState = new BlockMetadataFoldState(storage);
    foldState.setOpen('a.md', 0, true);
    foldState.setOpen('folder/b.md', 0, true);
    foldState.setOpen('c.md', 0, true);
    foldState.setOpen('d.md', 0, true);

    foldState.deletePath('a.md', false);
    foldState.deletePath('folder', true);
    expect(foldState.isOpen('a.md', 0)).toBe(false);
    expect(foldState.isOpen('folder/b.md', 0)).toBe(false);
    expect(foldState.isOpen('c.md', 0)).toBe(true);

    const saveCount = storage.saveCount;
    foldState.retainExistingPaths(() => true);
    expect(storage.saveCount).toBe(saveCount);

    foldState.retainExistingPaths((path) => path === 'c.md');
    expect(foldState.isOpen('d.md', 0)).toBe(false);
    expect(storage.value).toEqual({ 'c.md': [0] });
  });
});

describe('getFenceOrdinal', () => {
  const language = 'advanced-metadata-cache';

  it('should count the metadata fences opening above the line', () => {
    const text = dedent`
      # A
      \`\`\`advanced-metadata-cache
      x: 1
      \`\`\`

      \`\`\`js
      const x = 1;
      \`\`\`
      ~~~~advanced-metadata-cache
      y: 2
      ~~~~
      \`\`\`advanced-metadata-cache
      z: 3
      \`\`\`
    `;

    expect(getFenceOrdinal(text, 1, language)).toBe(0);
    expect(getFenceOrdinal(text, 8, language)).toBe(1);
    expect(getFenceOrdinal(text, 11, language)).toBe(2);
  });

  it('should not count a fence shown inside another code block, and should count one in a quote or a list item', () => {
    const text = dedent`
      \`\`\`\`md
      \`\`\`advanced-metadata-cache
      x: 1
      \`\`\`
      \`\`\`\`
      > \`\`\`advanced-metadata-cache
      > y: 2
      > \`\`\`
      - item
        \`\`\`advanced-metadata-cache
        z: 3
        \`\`\`
      \`\`\`advanced-metadata-cache
      w: 4
      \`\`\`
    `;

    expect(getFenceOrdinal(text, 5, language)).toBe(0);
    expect(getFenceOrdinal(text, 9, language)).toBe(1);
    expect(getFenceOrdinal(text, 12, language)).toBe(2);
  });

  it('should keep the ordinal when the YAML of a fence above changes', () => {
    const before = dedent`
      \`\`\`advanced-metadata-cache
      x: 1
      \`\`\`
      \`\`\`advanced-metadata-cache
      y: 2
      \`\`\`
    `;
    const after = dedent`
      \`\`\`advanced-metadata-cache
      x: 1
      extra: 2
      more: 3
      \`\`\`
      \`\`\`advanced-metadata-cache
      y: 2
      \`\`\`
    `;
    expect(getFenceOrdinal(before, 3, language)).toBe(1);
    expect(getFenceOrdinal(after, 5, language)).toBe(1);
  });
});
