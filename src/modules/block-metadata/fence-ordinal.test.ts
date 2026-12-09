import dedent from 'dedent';
import {
  describe,
  expect,
  it
} from 'vitest';

import { getFenceOrdinal } from './fence-ordinal.ts';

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
