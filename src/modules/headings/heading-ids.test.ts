import {
  describe,
  expect,
  it
} from 'vitest';

import {
  assignHeadingIds,
  isHeadingId
} from './heading-ids.ts';

describe('assignHeadingIds', () => {
  it('should keep an id a heading already has, and give the rest readable handles', () => {
    const ids = assignHeadingIds([{ id: 'kept', text: 'A' }, { text: 'B' }]);

    expect(ids[0]).toBe('kept');
    expect(ids[1]).toMatch(/^[a-z]+-[a-z]+$/);
  });

  it('should derive the same ids from the same headings', () => {
    const headings = [{ text: 'A' }, { text: 'A' }, { text: 'B' }];

    expect(assignHeadingIds(headings)).toEqual(assignHeadingIds(headings));
  });

  it('should stay unique past every two-word handle, moving on to three words', () => {
    const headings = Array.from({ length: 700 }, () => ({ text: 'Same' }));
    const ids = assignHeadingIds(headings);

    expect(new Set(ids).size).toBe(700);
    expect(ids.some((id) => id.split('-').length === 3)).toBe(true);
    expect(ids.every((id) => isHeadingId(id))).toBe(true);
  });
});

describe('isHeadingId', () => {
  it('should accept lowercase words joined by dashes, as an Obsidian block id allows', () => {
    expect(isHeadingId('charlie-delta')).toBe(true);
    expect(isHeadingId('a1')).toBe(true);
  });

  it('should refuse anything else', () => {
    expect(isHeadingId('Charlie-delta')).toBe(false);
    expect(isHeadingId('charlie--delta')).toBe(false);
    expect(isHeadingId('-charlie')).toBe(false);
    expect(isHeadingId('')).toBe(false);
    expect(isHeadingId(1)).toBe(false);
  });
});
