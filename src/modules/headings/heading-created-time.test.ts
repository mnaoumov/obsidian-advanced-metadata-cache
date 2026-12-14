import {
  describe,
  expect,
  it
} from 'vitest';

import {
  findHeadingIndexAtLine,
  formatCreatedTime,
  getCreatedTimeFormatsDescription,
  parseCreatedTime
} from './heading-created-time.ts';

describe('findHeadingIndexAtLine', () => {
  const headings = [{ line: 2 }, { line: 5 }, { line: 9 }];

  it('should answer the heading whose own section holds the line', () => {
    expect(findHeadingIndexAtLine(headings, 2)).toBe(0);
    expect(findHeadingIndexAtLine(headings, 4)).toBe(0);
    expect(findHeadingIndexAtLine(headings, 5)).toBe(1);
    expect(findHeadingIndexAtLine(headings, 100)).toBe(2);
  });

  it('should answer null above the first heading and in a note with none', () => {
    expect(findHeadingIndexAtLine(headings, 1)).toBeNull();
    expect(findHeadingIndexAtLine([], 0)).toBeNull();
  });
});

describe('parseCreatedTime', () => {
  it('should read a date alone as its first moment, in local time', () => {
    expect(parseCreatedTime('2024-03-15')).toBe(new Date(2024, 2, 15).getTime());
  });

  it('should read a date with a time to the minute or the second, with a space or a T', () => {
    expect(parseCreatedTime('2024-03-15 09:41')).toBe(new Date(2024, 2, 15, 9, 41).getTime());
    expect(parseCreatedTime('2024-03-15T09:41:07')).toBe(new Date(2024, 2, 15, 9, 41, 7).getTime());
    expect(parseCreatedTime('  2024-03-15 09:41  ')).toBe(new Date(2024, 2, 15, 9, 41).getTime());
  });

  it('should refuse other forms and moments that do not exist', () => {
    for (const text of ['', '2024-3-15', '15.03.2024', '2024-03-15 9:41', '2024-02-30', '2024-03-15 25:00', '2024-03-15 09:60', 'yesterday']) {
      expect(parseCreatedTime(text)).toBeNull();
    }
  });
});

describe('formatCreatedTime', () => {
  it('should write a time to the minute, in a form parseCreatedTime reads back', () => {
    const time = new Date(2024, 2, 5, 7, 4, 59, 123).getTime();

    expect(formatCreatedTime(time)).toBe('2024-03-05 07:04');
    expect(parseCreatedTime(formatCreatedTime(time))).toBe(new Date(2024, 2, 5, 7, 4).getTime());
  });
});

describe('the custom format', () => {
  const format = 'YYYY-MM-DD HH.mm.ss';

  it('should be read strictly, besides the built-in forms', () => {
    expect(parseCreatedTime('2024-03-15 09.41.07', format)).toBe(new Date(2024, 2, 15, 9, 41, 7).getTime());
    expect(parseCreatedTime('2024-03-15 09:41', format)).toBe(new Date(2024, 2, 15, 9, 41).getTime());
    expect(parseCreatedTime('15.03.2024', 'DD.MM.YYYY')).toBe(new Date(2024, 2, 15).getTime());
  });

  it('should refuse a near miss, a moment that does not exist, and nothing typed', () => {
    for (const text of ['', '2024-03-15 09.41', '2024-03-15 9.41.07', '2024-02-30 09.41.07', '2024-03-15 25.00.00']) {
      expect(parseCreatedTime(text, format)).toBeNull();
    }
  });

  it('should be ignored when blank', () => {
    expect(parseCreatedTime('2024-03-15 09.41.07', '  ')).toBeNull();
  });

  it('should write the time in that format', () => {
    const time = new Date(2024, 2, 5, 7, 4, 59, 123).getTime();

    expect(formatCreatedTime(time, format)).toBe('2024-03-05 07.04.59');
    expect(formatCreatedTime(time, '  ')).toBe('2024-03-05 07:04');
  });

  it('should name the accepted forms', () => {
    expect(getCreatedTimeFormatsDescription()).toBe('Enter a date as YYYY-MM-DD, optionally followed by a time as HH:mm or HH:mm:ss.');
    expect(getCreatedTimeFormatsDescription(format)).toBe(`Enter a time as ${format}, or a date as YYYY-MM-DD, optionally followed by a time as HH:mm or HH:mm:ss.`);
  });
});
