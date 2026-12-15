import dedent from 'dedent';
import {
  describe,
  expect,
  it
} from 'vitest';

import type { AddHeadingPropertyPlan } from './heading-property.ts';

import {
  findHeadingLineAtOrAbove,
  planAddHeadingProperty
} from './heading-property.ts';

describe('findHeadingLineAtOrAbove', () => {
  it('should find the nearest heading at or above the line', () => {
    const lines = ['intro', '# One', 'text', '## Two', 'more'];

    expect(findHeadingLineAtOrAbove(lines, 0)).toBeNull();
    expect(findHeadingLineAtOrAbove(lines, 1)).toBe(1);
    expect(findHeadingLineAtOrAbove(lines, 2)).toBe(1);
    expect(findHeadingLineAtOrAbove(lines, 4)).toBe(3);
  });

  it('should skip the frontmatter and fenced code', () => {
    const lines = dedent`
      ---
      # not a heading: YAML
      ---
      # Real
      ~~~~sh
      # a shell comment
      ~~~
      still code
      ~~~~
      after
    `.split('\n');

    expect(findHeadingLineAtOrAbove(lines, 1)).toBeNull();
    expect(findHeadingLineAtOrAbove(lines, 9)).toBe(3);
  });

  it('should read an unclosed frontmatter as text, and need a space after the hashes', () => {
    expect(findHeadingLineAtOrAbove(['---', '# Heading'], 1)).toBe(1);
    expect(findHeadingLineAtOrAbove(['#tag', '####### seven', '#'], 2)).toBe(2);
    expect(findHeadingLineAtOrAbove(['#tag', '####### seven'], 1)).toBeNull();
  });
});

describe('planAddHeadingProperty', () => {
  it('should answer null under no heading', () => {
    expect(planAddHeadingProperty(['text'], 0)).toBeNull();
  });

  it('should create a fence right under a heading that has none, keeping a blank line before the text under it', () => {
    expect(apply('# Tasks\nBody', 1)).toEqual({
      cursor: { ch: 0, line: 3 },
      text: '# Tasks\n\n```advanced-metadata-cache\n\n```\n\nBody'
    });
  });

  it('should create a fence under a heading followed by a blank line or by nothing', () => {
    expect(apply('# Tasks\n\nBody', 2).text).toBe('# Tasks\n\n```advanced-metadata-cache\n\n```\n\nBody');
    expect(apply('# Tasks', 0).text).toBe('# Tasks\n\n```advanced-metadata-cache\n\n```');
  });

  it('should add a line at the end of the heading\'s fence', () => {
    const result = apply('# Tasks\n\n```advanced-metadata-cache\nstatus: open\n```\n\nBody', 6);

    expect(result.text).toBe('# Tasks\n\n```advanced-metadata-cache\nstatus: open\n\n```\n\nBody');
    expect(result.cursor).toEqual({ ch: 0, line: 4 });
  });

  it('should reuse an empty last line of the fence', () => {
    const plan = planAddHeadingProperty(['# Tasks', '', '```advanced-metadata-cache', 'a: 1', '', '```'], 0);

    expect(plan).toEqual<AddHeadingPropertyPlan>({ cursor: { ch: 0, line: 4 }, indent: '', insertion: null });
  });

  it('should keep an indented fence\'s indentation', () => {
    const result = apply('# Tasks\n  ```advanced-metadata-cache\n  a: 1\n  ```', 0);

    expect(result.text).toBe('# Tasks\n  ```advanced-metadata-cache\n  a: 1\n  \n  ```');
    expect(result.cursor).toEqual({ ch: 2, line: 3 });
  });

  it('should add a last line to an unclosed fence', () => {
    const result = apply('# Tasks\n```advanced-metadata-cache\na: 1', 0);

    expect(result.text).toBe('# Tasks\n```advanced-metadata-cache\na: 1\n');
    expect(result.cursor).toEqual({ ch: 0, line: 3 });
  });

  it('should create a new fence when the code block under the heading is another language', () => {
    expect(apply('# Tasks\n```js\nx\n```', 0).text).toBe('# Tasks\n\n```advanced-metadata-cache\n\n```\n\n```js\nx\n```');
  });

  it('should find the heading from a cursor inside its fence', () => {
    expect(apply('# Tasks\n\n```advanced-metadata-cache\na: 1\n```', 3).text).toBe('# Tasks\n\n```advanced-metadata-cache\na: 1\n\n```');
  });
});

interface AppliedPlan {
  readonly cursor: AddHeadingPropertyPlan['cursor'];
  readonly text: string;
}

function apply(text: string, cursorLine: number): AppliedPlan {
  const lines = text.split('\n');
  const plan = planAddHeadingProperty(lines, cursorLine);
  if (!plan) {
    throw new Error('No plan');
  }

  if (!plan.insertion) {
    return { cursor: plan.cursor, text };
  }

  const { position } = plan.insertion;
  const offset = lines.slice(0, position.line).reduce((sum, line) => sum + line.length + 1, 0) + position.ch;
  return { cursor: plan.cursor, text: text.slice(0, offset) + plan.insertion.text + text.slice(offset) };
}
