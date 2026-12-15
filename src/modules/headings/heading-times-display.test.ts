import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { HeadingTimes } from '../../plugin-api.ts';
import type { HeadingTimeFormatter } from './heading-times-display.ts';

import {
  createHeadingTimesLineEl,
  findHeadingLine,
  findHeadingTimes,
  formatSpentDuration,
  getHeadingTimesLineTarget,
  getHeadingTimesSummaryText,
  getHeadingTimeTexts,
  getSpentText,
  HEADING_TIMES_LINE_CLASS,
  parseAtxHeadingText,
  updateHeadingTimesLineEl
} from './heading-times-display.ts';

const FORMATTER: HeadingTimeFormatter = {
  formatAbsolute: (time) => `at ${String(time)}`,
  formatRelative: (time) => `${String(time)} ago`
};

function heading(text: string, line: number, times: Partial<Pick<HeadingTimes, 'created' | 'modified' | 'seen' | 'spent'>> = {}): HeadingTimes {
  return { created: null, heading: text, level: 2, line, modified: null, seen: null, spent: 0, ...times };
}

describe('findHeadingTimes', () => {
  const headingTimes = [heading('Intro', 0), heading('Notes', 4), heading('Notes', 10), heading('End', 20)];

  it('should match by text, the nearest line winning among headings of the same text', () => {
    expect(findHeadingTimes(headingTimes, 'Notes', 9)).toBe(headingTimes[2]);
    expect(findHeadingTimes(headingTimes, 'Notes', 5)).toBe(headingTimes[1]);
  });

  it('should match a heading by text although its rendered line is stale', () => {
    expect(findHeadingTimes(headingTimes, 'End', 2)).toBe(headingTimes[3]);
  });

  it('should fall back to the line when no heading has the text', () => {
    expect(findHeadingTimes(headingTimes, 'Renamed', 4)).toBe(headingTimes[1]);
    expect(findHeadingTimes(headingTimes, 'Renamed', 7)).toBeNull();
  });
});

describe('getHeadingTimeTexts and getHeadingTimesSummaryText', () => {
  it('should show unknown for a time the plugin did not see, never a guess', () => {
    const timeTexts = getHeadingTimeTexts(heading('A', 0, { modified: 5, seen: 7 }), FORMATTER);

    expect(timeTexts).toEqual([
      { absolute: null, name: 'created', relative: 'unknown' },
      { absolute: 'at 5', name: 'modified', relative: '5 ago' },
      { absolute: 'at 7', name: 'seen', relative: '7 ago' }
    ]);
    expect(getHeadingTimesSummaryText(timeTexts)).toBe('created unknown · modified 5 ago · seen 7 ago');
  });
});

describe('parseAtxHeadingText', () => {
  it.each([
    ['# Title', 'Title'],
    ['###   Spaced  ', 'Spaced'],
    ['## Closed ##', 'Closed'],
    ['   #### Indented', 'Indented'],
    ['#', ''],
    ['## C# notes', 'C# notes']
  ])('should read %j as %j', (lineText, expected) => {
    expect(parseAtxHeadingText(lineText)).toBe(expected);
  });

  it.each(['#Tag', '    # Code', 'Text', '####### Seven'])('should not read %j as a heading', (lineText) => {
    expect(parseAtxHeadingText(lineText)).toBeNull();
  });
});

describe('findHeadingLine', () => {
  it('should find the heading inside its section, else answer the section start', () => {
    const noteLines = ['text', '', '## Notes', 'more'];

    expect(findHeadingLine({ headingText: 'Notes', lineEnd: 3, lineStart: 2, noteLines })).toBe(2);
    expect(findHeadingLine({ headingText: 'Other', lineEnd: 3, lineStart: 2, noteLines })).toBe(2);
    expect(findHeadingLine({ headingText: 'Notes', lineEnd: 9, lineStart: 5, noteLines })).toBe(5);
  });
});

describe('createHeadingTimesLineEl and updateHeadingTimesLineEl', () => {
  it('should record its heading, fill a folded line and its rows, and mark an unknown time', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });

    expect(lineEl.classList.contains(HEADING_TIMES_LINE_CLASS)).toBe(true);
    expect(getHeadingTimesLineTarget(lineEl)).toEqual({ headingText: 'Notes', line: 3, path: 'Note.md' });

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1, modified: 2 }), FORMATTER);

    const detailsEl = lineEl.querySelector('details');
    expect(detailsEl?.open).toBe(false);
    expect(lineEl.querySelector('summary')?.textContent).toBe('created 1 ago · modified 2 ago · seen unknown');
    const rows = [...lineEl.querySelectorAll<HTMLElement>(`.${HEADING_TIMES_LINE_CLASS}-time`)];
    expect(rows.map((rowEl) => [rowEl.dataset['time'], rowEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-value`)?.textContent])).toEqual([
      ['created', 'at 1 (1 ago)'],
      ['modified', 'at 2 (2 ago)'],
      ['seen', 'unknown']
    ]);
    expect(lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-unknown`)).not.toBeNull();
  });

  it('should leave the DOM alone, the fold included, while the times stand still', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });
    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1 }), FORMATTER);
    const detailsEl = lineEl.querySelector('details');
    if (detailsEl) {
      detailsEl.open = true;
    }
    const rowEl = lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`);

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1 }), FORMATTER);
    expect(lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`)).toBe(rowEl);

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1, seen: 9 }), FORMATTER);
    expect(lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`)).not.toBe(rowEl);
    expect(lineEl.querySelector('summary')?.textContent).toBe('created 1 ago · modified unknown · seen 9 ago');
    expect(detailsEl?.open).toBe(true);
  });

  it('should start folded or unfolded as asked, and report each fold and unfold', () => {
    expect(createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' }).querySelector('details')?.open)
      .toBe(false);

    const changes: boolean[] = [];
    const lineEl = createHeadingTimesLineEl({
      doc: document,
      headingText: 'Notes',
      isOpen: true,
      line: 3,
      onOpenChange: (isOpen) => {
        changes.push(isOpen);
      },
      path: 'Note.md'
    });
    const detailsEl = lineEl.querySelector('details');
    expect(detailsEl?.open).toBe(true);

    if (detailsEl) {
      detailsEl.open = false;
      detailsEl.dispatchEvent(new Event('toggle'));
    }
    expect(changes).toEqual([false]);
  });

  it('should keep a press on the folded line from taking focus, and a click from reaching the heading', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });
    const parentEl = createDiv();
    parentEl.append(lineEl);
    let parentClickCount = 0;
    parentEl.addEventListener('click', () => {
      parentClickCount++;
    });
    const summaryEl = lineEl.querySelector('summary');

    const mousedownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    summaryEl?.dispatchEvent(mousedownEvent);
    lineEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(mousedownEvent.defaultPrevented).toBe(true);
    expect(parentClickCount).toBe(0);
  });

  it('should read an element without a recorded heading as an empty target', () => {
    expect(getHeadingTimesLineTarget(createSpan())).toEqual({ headingText: '', line: 0, path: '' });
  });

  it('should only mark an element that has no folded line', () => {
    const lineEl = createSpan();

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1 }), FORMATTER);

    expect(lineEl.classList.contains(`${HEADING_TIMES_LINE_CLASS}-empty`)).toBe(false);
    expect(lineEl.childElementCount).toBe(0);
  });

  it('should hide the line for a heading with no recorded times', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });

    updateHeadingTimesLineEl(lineEl, null, FORMATTER);

    expect(lineEl.classList.contains(`${HEADING_TIMES_LINE_CLASS}-empty`)).toBe(true);
    expect(lineEl.querySelector('summary')?.textContent).toBe('');
  });
});

describe('formatSpentDuration and getSpentText', () => {
  it.each([
    [0, 'under a minute'],
    [59_999, 'under a minute'],
    [60_000, '1 min'],
    [12 * 60_000 + 30_000, '12 min'],
    [65 * 60_000, '1 h 5 min'],
    [3 * 60 * 60_000, '3 h']
  ])('should read %d ms as %j', (duration, expected) => {
    expect(formatSpentDuration(duration)).toBe(expected);
  });

  it('should show no time spent for a section never on screen, or from a provider that answers none', () => {
    expect(getSpentText(heading('A', 0))).toBeNull();
    expect(getSpentText({ ...heading('A', 0), spent: castTo<number>(undefined) })).toBeNull();
    expect(getSpentText(heading('A', 0, { spent: 120_000 }))).toBe('2 min');
  });

  it('should put the time spent after the three times in the folded line, its tooltip and its rows', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { created: 1, spent: 12 * 60_000 }), FORMATTER);

    const summaryEl = lineEl.querySelector('summary');
    expect(summaryEl?.textContent).toBe('created 1 ago · modified unknown · seen unknown · spent 12 min');
    expect(summaryEl?.title).toBe('created: at 1\nmodified: unknown\nseen: unknown\nspent: 12 min');
    const rowEl = lineEl.querySelector<HTMLElement>(`.${HEADING_TIMES_LINE_CLASS}-time[data-time="spent"]`);
    expect(rowEl?.querySelector(`.${HEADING_TIMES_LINE_CLASS}-value`)?.textContent).toBe('12 min');
  });

  it('should rewrite the line only when the time spent shown changes', () => {
    const lineEl = createHeadingTimesLineEl({ doc: document, headingText: 'Notes', line: 3, path: 'Note.md' });
    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { spent: 60_000 }), FORMATTER);
    const rowEl = lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`);

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { spent: 90_000 }), FORMATTER);
    expect(lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`)).toBe(rowEl);

    updateHeadingTimesLineEl(lineEl, heading('Notes', 3, { spent: 120_000 }), FORMATTER);
    expect(lineEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}-time`)).not.toBe(rowEl);
    expect(lineEl.querySelector('summary')?.textContent).toContain('spent 2 min');
  });
});
