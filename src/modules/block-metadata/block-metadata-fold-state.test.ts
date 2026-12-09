import {
  describe,
  expect,
  it
} from 'vitest';

import { BlockMetadataFoldState } from './block-metadata-fold-state.ts';

describe('BlockMetadataFoldState', () => {
  it('should report a fence folded until it is unfolded, and folded again after it is folded', () => {
    const foldState = new BlockMetadataFoldState();
    expect(foldState.isOpen('a.md', 'status: open\n')).toBe(false);

    foldState.setOpen('a.md', 'status: open\n', true);
    expect(foldState.isOpen('a.md', 'status: open\n')).toBe(true);
    expect(foldState.isOpen('a.md', 'status: done\n')).toBe(false);
    expect(foldState.isOpen('b.md', 'status: open\n')).toBe(false);

    foldState.setOpen('a.md', 'status: open\n', false);
    expect(foldState.isOpen('a.md', 'status: open\n')).toBe(false);
  });

  it('should ignore folding a fence that was never unfolded', () => {
    const foldState = new BlockMetadataFoldState();
    foldState.setOpen('a.md', 'x: 1\n', false);
    expect(foldState.isOpen('a.md', 'x: 1\n')).toBe(false);
  });

  it('should carry the state of a renamed note, and of the notes under a renamed folder', () => {
    const foldState = new BlockMetadataFoldState();
    foldState.setOpen('a.md', 'x: 1\n', true);
    foldState.setOpen('folder/b.md', 'y: 2\n', true);
    foldState.setOpen('folder-other/c.md', 'z: 3\n', true);

    foldState.renamePath('a.md', 'renamed.md', false);
    foldState.renamePath('folder', 'moved', true);

    expect(foldState.isOpen('a.md', 'x: 1\n')).toBe(false);
    expect(foldState.isOpen('renamed.md', 'x: 1\n')).toBe(true);
    expect(foldState.isOpen('folder/b.md', 'y: 2\n')).toBe(false);
    expect(foldState.isOpen('moved/b.md', 'y: 2\n')).toBe(true);
    expect(foldState.isOpen('folder-other/c.md', 'z: 3\n')).toBe(true);
  });

  it('should keep every unfolded fence of a note until the last one is folded', () => {
    const foldState = new BlockMetadataFoldState();
    foldState.setOpen('a.md', 'x: 1\n', true);
    foldState.setOpen('a.md', 'y: 2\n', true);

    foldState.setOpen('a.md', 'x: 1\n', false);
    expect(foldState.isOpen('a.md', 'x: 1\n')).toBe(false);
    expect(foldState.isOpen('a.md', 'y: 2\n')).toBe(true);

    foldState.setOpen('a.md', 'y: 2\n', false);
    expect(foldState.isOpen('a.md', 'y: 2\n')).toBe(false);
  });

  it('should rename nothing for a note that has no unfolded fence', () => {
    const foldState = new BlockMetadataFoldState();
    foldState.setOpen('b.md', 'x: 1\n', true);

    foldState.renamePath('a.md', 'renamed.md', false);

    expect(foldState.isOpen('renamed.md', 'x: 1\n')).toBe(false);
    expect(foldState.isOpen('b.md', 'x: 1\n')).toBe(true);
  });

  it('should forget a deleted note, the notes under a deleted folder, and everything on clear', () => {
    const foldState = new BlockMetadataFoldState();
    foldState.setOpen('a.md', 'x: 1\n', true);
    foldState.setOpen('folder/b.md', 'y: 2\n', true);
    foldState.setOpen('c.md', 'z: 3\n', true);

    foldState.deletePath('a.md', false);
    foldState.deletePath('folder', true);
    expect(foldState.isOpen('a.md', 'x: 1\n')).toBe(false);
    expect(foldState.isOpen('folder/b.md', 'y: 2\n')).toBe(false);
    expect(foldState.isOpen('c.md', 'z: 3\n')).toBe(true);

    foldState.clear();
    expect(foldState.isOpen('c.md', 'z: 3\n')).toBe(false);
  });
});
