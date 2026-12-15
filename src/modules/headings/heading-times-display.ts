/**
 * @file
 *
 * The pure half of the heading times display: which recorded times belong to a heading on screen, and how they read.
 *
 * A rendered heading is matched to its times by TEXT first, the nearest line winning among headings of the same text,
 * and by line only when no heading has that text. Reading view keeps the DOM of a section that did not change, so a
 * heading rendered before lines were added above it still carries its old line, while its text is current.
 *
 * The folded line shows each time relative to now (`modified 2 hours ago`), the way discussion #5 asked; the unfolded
 * rows and the tooltip show it in full, in the user's locale. A time the plugin did not see is `unknown`, never a guess.
 * The time spent on the section follows the three times once there is any (`spent 12 min`, discussion #13).
 */

import type { HeadingTimes } from '../../plugin-api.ts';

/**
 * The class of the line's root element, and the prefix of every class inside it.
 */
export const HEADING_TIMES_LINE_CLASS = 'advanced-metadata-cache-heading-times';

/**
 * What {@link createHeadingTimesLineEl} creates a line for.
 */
export interface CreateHeadingTimesLineElParams extends HeadingTimesLineTarget {
  /**
   * The document of the window the line is shown in.
   */
  readonly doc: Document;

  /**
   * Whether the line starts unfolded, because the user left it so.
   */
  readonly isOpen?: boolean;

  /**
   * Called when the user folds or unfolds the line.
   */
  readonly onOpenChange?: (isOpen: boolean) => void;
}

/**
 * What {@link findHeadingLine} looks in.
 */
export interface FindHeadingLineParams {
  /**
   * The heading's text.
   */
  readonly headingText: string;

  /**
   * The section's last line.
   */
  readonly lineEnd: number;

  /**
   * The section's first line.
   */
  readonly lineStart: number;

  /**
   * The note's lines.
   */
  readonly noteLines: readonly string[];
}

/**
 * What a recorded time reads as.
 */
export interface HeadingTimeFormatter {
  /**
   * The time in full, in the user's locale: `December 8, 2026 1:58 PM`.
   */
  readonly formatAbsolute: (time: number) => string;

  /**
   * The time relative to now: `2 hours ago`.
   */
  readonly formatRelative: (time: number) => string;
}

/**
 * The names of the times, in the order the line shows them.
 */
export type HeadingTimeName = 'created' | 'modified' | 'seen';

/**
 * The heading a line belongs to.
 */
export interface HeadingTimesLineTarget {
  /**
   * The heading's text.
   */
  readonly headingText: string;

  /**
   * The zero-based line it was rendered at.
   */
  readonly line: number;

  /**
   * The note's path.
   */
  readonly path: string;
}

/**
 * One time of a heading, as the line shows it.
 */
export interface HeadingTimeText {
  /**
   * The time in full, or `null` when it is unknown.
   */
  readonly absolute: null | string;

  /**
   * Which time it is.
   */
  readonly name: HeadingTimeName;

  /**
   * The time relative to now, or `unknown`.
   */
  readonly relative: string;
}

const HEADING_TIME_NAMES: readonly HeadingTimeName[] = ['created', 'modified', 'seen'];

/**
 * What a `null` time reads as.
 */
export const UNKNOWN_TIME_TEXT = 'unknown';

const SUMMARY_SEPARATOR = ' · ';

const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/**
 * The name of the time spent, in the line.
 */
export const SPENT_NAME = 'spent';

const UNKNOWN_TIME_TITLES: Readonly<Record<HeadingTimeName, string>> = {
  created: 'The heading was already there when the note started being tracked.',
  modified: 'The section has not changed since the note started being tracked.',
  seen: 'The section has not been on screen in an editor since the note started being tracked.'
};

/**
 * Creates an empty line element, to be filled by {@link updateHeadingTimesLineEl}. It is a `<span>`, so it can sit
 * inside a heading in Reading view and inside a heading line of the editor. It records which heading it belongs to, so
 * a refresh needs nothing but the element. It starts unfolded when {@link CreateHeadingTimesLineElParams.isOpen} says
 * so, and reports each fold and unfold, so a line rendered again comes back the way the user left it.
 *
 * @param params - The window's document and the heading.
 * @returns The line's root element.
 */
export function createHeadingTimesLineEl(params: CreateHeadingTimesLineElParams): HTMLElement {
  const lineEl = params.doc.win.createSpan();
  lineEl.addClass(HEADING_TIMES_LINE_CLASS);
  lineEl.dataset['path'] = params.path;
  lineEl.dataset['heading'] = params.headingText;
  lineEl.dataset['line'] = String(params.line);
  lineEl.setAttribute('contenteditable', 'false');
  const detailsEl = lineEl.createEl('details');
  detailsEl.open = params.isOpen ?? false;
  // The `toggle` that setting the initial state queues reports that same state again, which is harmless.
  detailsEl.addEventListener('toggle', () => {
    params.onOpenChange?.(detailsEl.open);
  });
  const summaryEl = detailsEl.createEl('summary', { cls: `${HEADING_TIMES_LINE_CLASS}-summary` });
  // A `<summary>` is focusable: a press on it would take focus out of the Live Preview editor and, on a phone, close
  // the on-screen keyboard. The `click` that follows still folds and unfolds it.
  summaryEl.addEventListener('mousedown', (mouseEvent) => {
    mouseEvent.preventDefault();
  });
  // A click inside a heading in Reading view would otherwise fold the heading's section.
  lineEl.addEventListener('click', (clickEvent) => {
    clickEvent.stopPropagation();
  });
  return lineEl;
}

/**
 * Finds the line of a heading inside a section Reading view rendered.
 *
 * @param params - The section and the heading.
 * @returns The first line of the section that is that heading, else the section's first line.
 */
export function findHeadingLine(params: FindHeadingLineParams): number {
  for (let line = params.lineStart; line <= params.lineEnd; line++) {
    if (parseAtxHeadingText(params.noteLines[line] ?? '') === params.headingText) {
      return line;
    }
  }

  return params.lineStart;
}

/**
 * Finds the recorded times of a heading on screen.
 *
 * @param headingTimes - The note's headings and their times, in document order.
 * @param headingText - The heading's text, as the metadata cache reports it.
 * @param line - The zero-based line the heading was rendered at.
 * @returns Its times, or `null` when no recorded heading matches.
 */
export function findHeadingTimes<T extends HeadingTimes>(headingTimes: readonly T[], headingText: string, line: number): null | T {
  let best: null | T = null;

  for (const candidate of headingTimes) {
    if (candidate.heading !== headingText) {
      continue;
    }

    if (!best || Math.abs(candidate.line - line) < Math.abs(best.line - line)) {
      best = candidate;
    }
  }

  return best ?? headingTimes.find((candidate) => candidate.line === line) ?? null;
}

/**
 * How a time spent reads, to the minute: `under a minute`, `12 min`, `1 h 5 min`, `3 h`.
 *
 * @param duration - The time spent, in milliseconds.
 * @returns The text.
 */
export function formatSpentDuration(duration: number): string {
  const totalMinutes = Math.floor(duration / MILLISECONDS_PER_MINUTE);
  if (totalMinutes < 1) {
    return 'under a minute';
  }
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  if (hours === 0) {
    return `${String(minutes)} min`;
  }
  return minutes === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(minutes)} min`;
}

/**
 * Reads which heading a line belongs to, as {@link createHeadingTimesLineEl} recorded it.
 *
 * @param lineEl - The line's root element.
 * @returns The heading.
 */
export function getHeadingTimesLineTarget(lineEl: HTMLElement): HeadingTimesLineTarget {
  return {
    headingText: lineEl.dataset['heading'] ?? '',
    line: Number(lineEl.dataset['line'] ?? '0'),
    path: lineEl.dataset['path'] ?? ''
  };
}

/**
 * The text of the folded line: `created unknown · modified 2 hours ago · seen a few seconds ago · spent 12 min`.
 *
 * @param timeTexts - The times, from {@link getHeadingTimeTexts}.
 * @param spentText - The time spent, from {@link getSpentText}, or `null` when there is none.
 * @returns The line.
 */
export function getHeadingTimesSummaryText(timeTexts: readonly HeadingTimeText[], spentText: null | string = null): string {
  const parts = timeTexts.map((timeText) => `${timeText.name} ${timeText.relative}`);
  if (spentText !== null) {
    parts.push(`${SPENT_NAME} ${spentText}`);
  }
  return parts.join(SUMMARY_SEPARATOR);
}

/**
 * The three times of a heading, as the line shows them.
 *
 * @param headingTimes - The heading's times.
 * @param formatter - How a time reads.
 * @returns Created, modified and seen, in that order.
 */
export function getHeadingTimeTexts(headingTimes: HeadingTimes, formatter: HeadingTimeFormatter): HeadingTimeText[] {
  return HEADING_TIME_NAMES.map((name) => {
    const time = headingTimes[name];
    return time === null
      ? { absolute: null, name, relative: UNKNOWN_TIME_TEXT }
      : { absolute: formatter.formatAbsolute(time), name, relative: formatter.formatRelative(time) };
  });
}

/**
 * The time spent on a heading's section, as the line shows it.
 *
 * @param headingTimes - The heading's times.
 * @returns The text, or `null` when the section has not been on screen, so the line does not grow for it.
 */
export function getSpentText(headingTimes: HeadingTimes): null | string {
  // A provider of a contract before 1.17.0 answers no `spent`.
  const spent = headingTimes.spent as number | undefined;
  return spent === undefined || spent <= 0 ? null : formatSpentDuration(spent);
}

/**
 * Reads a heading line's text the way the metadata cache reports it: without its `#` marks, its closing `#` run and
 * the space around them.
 *
 * @param lineText - The line.
 * @returns The heading text, or `null` when the line is no ATX heading.
 */
export function parseAtxHeadingText(lineText: string): null | string {
  const match = /^ {0,3}#{1,6}(?:[ \t]+(?<text>.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(lineText);
  return match ? match.groups?.['text'] ?? '' : null;
}

/**
 * Fills a line element with a heading's times, or with nothing when it has none. Writes only what changed, so a
 * refresh keeps the user's fold and costs nothing while the times stand still.
 *
 * @param lineEl - The line's root element, from {@link createHeadingTimesLineEl}.
 * @param headingTimes - The heading's times, or `null`.
 * @param formatter - How a time reads.
 */
export function updateHeadingTimesLineEl(lineEl: HTMLElement, headingTimes: HeadingTimes | null, formatter: HeadingTimeFormatter): void {
  const timeTexts = headingTimes ? getHeadingTimeTexts(headingTimes, formatter) : null;
  const spentText = headingTimes ? getSpentText(headingTimes) : null;
  const key = timeTexts ? JSON.stringify({ spentText, timeTexts }) : '';
  if (lineEl.dataset['key'] === key) {
    return;
  }

  lineEl.dataset['key'] = key;
  lineEl.toggleClass(`${HEADING_TIMES_LINE_CLASS}-empty`, timeTexts === null);
  const detailsEl = lineEl.querySelector('details');
  const summaryEl = lineEl.querySelector('summary');
  if (!detailsEl || !summaryEl) {
    return;
  }

  for (const rowEl of detailsEl.querySelectorAll(`.${HEADING_TIMES_LINE_CLASS}-time`)) {
    rowEl.remove();
  }

  if (!timeTexts) {
    summaryEl.setText('');
    return;
  }

  summaryEl.setText(getHeadingTimesSummaryText(timeTexts, spentText));
  const titleLines = timeTexts.map((timeText) => `${timeText.name}: ${timeText.absolute ?? UNKNOWN_TIME_TEXT}`);
  if (spentText !== null) {
    titleLines.push(`${SPENT_NAME}: ${spentText}`);
  }
  summaryEl.title = titleLines.join('\n');

  for (const timeText of timeTexts) {
    const rowEl = detailsEl.createDiv({ cls: `${HEADING_TIMES_LINE_CLASS}-time` });
    rowEl.dataset['time'] = timeText.name;
    rowEl.createSpan({ cls: `${HEADING_TIMES_LINE_CLASS}-key`, text: timeText.name });
    const valueEl = rowEl.createSpan({ cls: `${HEADING_TIMES_LINE_CLASS}-value` });
    if (timeText.absolute === null) {
      valueEl.addClass(`${HEADING_TIMES_LINE_CLASS}-unknown`);
      valueEl.setText(UNKNOWN_TIME_TEXT);
      valueEl.title = UNKNOWN_TIME_TITLES[timeText.name];
    } else {
      valueEl.setText(`${timeText.absolute} (${timeText.relative})`);
    }
  }

  if (spentText === null) {
    return;
  }

  const spentRowEl = detailsEl.createDiv({ cls: `${HEADING_TIMES_LINE_CLASS}-time` });
  spentRowEl.dataset['time'] = SPENT_NAME;
  spentRowEl.createSpan({ cls: `${HEADING_TIMES_LINE_CLASS}-key`, text: SPENT_NAME });
  spentRowEl.createSpan({ cls: `${HEADING_TIMES_LINE_CLASS}-value`, text: spentText });
}
