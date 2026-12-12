import {
  describe,
  expect,
  it
} from 'vitest';

import {
  convertLegacyHeadingAnchorFolder,
  escapePathSettingsEntry,
  isInHeadingAnchorPaths
} from './heading-anchor-paths.ts';

describe('isInHeadingAnchorPaths', () => {
  it('should match a folder and its subfolders, case-insensitively, and nothing for an empty list', () => {
    expect(isInHeadingAnchorPaths('Notes/a.md', ['Notes'])).toBe(true);
    expect(isInHeadingAnchorPaths('notes/Sub/a.md', ['Notes'])).toBe(true);
    expect(isInHeadingAnchorPaths('Notes2/a.md', ['Notes'])).toBe(false);
    expect(isInHeadingAnchorPaths('a.md', [])).toBe(false);
  });

  it('should match the whole vault for /, even beside other entries', () => {
    expect(isInHeadingAnchorPaths('a.md', ['/'])).toBe(true);
    expect(isInHeadingAnchorPaths('Deep/b.md', ['Other', '/'])).toBe(true);
  });

  it('should match nothing for blank entries', () => {
    expect(isInHeadingAnchorPaths('a.md', [' ', ''])).toBe(false);
  });

  it('should read globs, regular expressions and a single note', () => {
    expect(isInHeadingAnchorPaths('Journal/2026/a.md', ['Journal/*/a.md'])).toBe(true);
    expect(isInHeadingAnchorPaths('Journal/2026/b.md', ['Journal/*/a.md'])).toBe(false);
    expect(isInHeadingAnchorPaths('Topics/x.md', [String.raw`/^topics\//`])).toBe(true);
    expect(isInHeadingAnchorPaths('Topics/x.md', ['Topics/x.md'])).toBe(true);
  });

  it('should match nothing when an entry does not compile, rather than the whole vault', () => {
    expect(isInHeadingAnchorPaths('Notes/a.md', ['Notes', 'Bad['])).toBe(false);
  });

  it('should reuse the matcher for the same entries and survive many distinct lists', () => {
    for (let index = 0; index < 30; index++) {
      expect(isInHeadingAnchorPaths(`F${String(index)}/a.md`, [`F${String(index)}`])).toBe(true);
    }
    expect(isInHeadingAnchorPaths('F0/a.md', ['F0'])).toBe(true);
  });
});

describe('convertLegacyHeadingAnchorFolder', () => {
  it('should keep the old meaning of every saved entry', () => {
    expect(convertLegacyHeadingAnchorFolder(' / ')).toBe('/');
    expect(convertLegacyHeadingAnchorFolder('/Notes/')).toBe('Notes');
    expect(convertLegacyHeadingAnchorFolder('//')).toBeNull();
    expect(convertLegacyHeadingAnchorFolder(' ')).toBeNull();
    expect(convertLegacyHeadingAnchorFolder('A*B?[C]\\D')).toBe(String.raw`A\*B\?\[C]\\D`);
  });

  it('should keep a converted literal folder name matching only that folder', () => {
    const entry = convertLegacyHeadingAnchorFolder('Odd[1]*');
    expect(entry).not.toBeNull();
    expect(isInHeadingAnchorPaths('Odd[1]*/a.md', [entry ?? ''])).toBe(true);
    expect(isInHeadingAnchorPaths('Odd1x/a.md', [entry ?? ''])).toBe(false);
  });
});

describe('escapePathSettingsEntry', () => {
  it('should escape only the glob characters and the backslash', () => {
    expect(escapePathSettingsEntry('a/b.md')).toBe('a/b.md');
    expect(escapePathSettingsEntry('a*?[\\')).toBe(String.raw`a\*\?\[\\`);
  });
});
