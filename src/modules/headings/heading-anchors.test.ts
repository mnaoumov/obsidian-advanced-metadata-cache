import {
  describe,
  expect,
  it
} from 'vitest';

import {
  formatAnchorTime,
  getAnchoredHeadings,
  getUsableAnchorIds,
  parseAnchorTime,
  planHeadingAnchorWrite,
  readAnchoredCreatedTimes,
  readHeadingAnchors
} from './heading-anchors.ts';

describe('formatAnchorTime and parseAnchorTime', () => {
  it('should write a local date and time with seconds and read it back', () => {
    const time = new Date(2026, 11, 8, 12, 34, 56).getTime();

    expect(formatAnchorTime(time)).toBe('2026-12-08T12:34:56');
    expect(parseAnchorTime(formatAnchorTime(time))).toBe(time);
  });

  it('should read nothing from a value that is not a time', () => {
    expect(parseAnchorTime('')).toBeNull();
    expect(parseAnchorTime('not a time')).toBeNull();
    expect(parseAnchorTime(5)).toBeNull();
  });
});

describe('getAnchoredHeadings and readAnchoredCreatedTimes', () => {
  it('should answer null for a note without the property', () => {
    expect(getAnchoredHeadings(undefined)).toBeNull();
    expect(getAnchoredHeadings({ other: 1 })).toBeNull();
    expect(getAnchoredHeadings({ 'advanced-metadata-cache': {} })).toBeNull();
  });

  it('should answer an empty map for the key with no value, so the note is opted in', () => {
    expect(getAnchoredHeadings({ 'advanced-metadata-cache': { headings: null } })).toEqual({});
  });

  it('should read the created times of heading ids only', () => {
    const frontmatter = {
      'advanced-metadata-cache': {
        headings: {
          'alpha-bravo': { created: 'nonsense' },
          'charlie-delta': { created: '2026-12-08T12:34:56' },
          'Not An Id': { created: '2026-12-08T12:34:56' }
        }
      }
    };

    expect([...readAnchoredCreatedTimes(frontmatter)]).toEqual([['charlie-delta', new Date(2026, 11, 8, 12, 34, 56).getTime()]]);
  });
});

describe('readHeadingAnchors and getUsableAnchorIds', () => {
  it('should find a block id on the first non-blank line under a heading, and nothing past a paragraph', () => {
    const lines = ['# A', '', '^charlie-delta', 'text', '# B', 'text', '^not-this', '# C'];

    expect(readHeadingAnchors(lines, [0, 4, 7])).toEqual([{ id: 'charlie-delta', line: 2 }, null, null]);
  });

  it('should read the lines a stale cache places past the end of the note as blank', () => {
    expect(readHeadingAnchors(['# A'], [0, 5])).toEqual([null, null]);
  });

  it('should drop a duplicate anchor and one that is not a heading id', () => {
    const anchors = [{ id: 'alpha-bravo', line: 1 }, { id: 'alpha-bravo', line: 3 }, { id: 'Custom', line: 5 }, null];

    expect(getUsableAnchorIds(anchors)).toEqual(['alpha-bravo', null, null, null]);
  });
});

describe('planHeadingAnchorWrite', () => {
  const created = new Date(2026, 11, 8, 12, 34, 56).getTime();

  it('should insert the anchor after the blank lines under the heading, followed by a blank line, and write created', () => {
    const plan = planHeadingAnchorWrite({
      content: '# A\n\ntext\n# B',
      existingHeadings: null,
      targets: [{ created, id: 'charlie-delta', line: 0 }, { created: null, id: 'alpha-bravo', line: 3 }]
    });

    expect(plan).toEqual({
      content: '# A\n\n^charlie-delta\n\ntext\n# B\n^alpha-bravo',
      headings: { 'charlie-delta': { created: '2026-12-08T12:34:56' } }
    });
  });

  it('should keep CRLF line breaks', () => {
    const plan = planHeadingAnchorWrite({ content: '# A\r\ntext', existingHeadings: null, targets: [{ created: null, id: 'alpha-bravo', line: 0 }] });

    expect(plan?.content).toBe('# A\r\n^alpha-bravo\r\n\r\ntext');
  });

  it('should re-key an anchor line that holds another heading id, and leave a user block id alone', () => {
    const plan = planHeadingAnchorWrite({
      content: '# A\n^alpha-bravo\n# B\n^Custom',
      existingHeadings: null,
      targets: [{ created: null, id: 'echo-golf', line: 0 }, { created: null, id: 'india-kilo', line: 2 }]
    });

    expect(plan).toEqual({ content: '# A\n^echo-golf\n# B\n^Custom', headings: null });
  });

  it('should keep a written created time and other keys, and drop entries no heading carries', () => {
    const plan = planHeadingAnchorWrite({
      content: '# A\n^alpha-bravo',
      existingHeadings: { 'alpha-bravo': { created: '2020-01-01T00:00:00', note: 'kept' }, 'gone-id': { created: '2020-01-01T00:00:00' } },
      targets: [{ created, id: 'alpha-bravo', line: 0 }]
    });

    expect(plan).toEqual({ content: null, headings: { 'alpha-bravo': { created: '2020-01-01T00:00:00', note: 'kept' } } });
  });

  it('should answer null for a note already up to date', () => {
    expect(planHeadingAnchorWrite({
      content: '# A\n^alpha-bravo',
      existingHeadings: { 'alpha-bravo': { created: '2026-12-08T12:34:56' } },
      targets: [{ created, id: 'alpha-bravo', line: 0 }]
    })).toBeNull();
  });
});
