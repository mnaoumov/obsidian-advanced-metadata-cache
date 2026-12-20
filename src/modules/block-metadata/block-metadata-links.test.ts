import {
  describe,
  expect,
  it
} from 'vitest';

import {
  parseBlockMetadataLink,
  parseBlockMetadataValueParts
} from './block-metadata-links.ts';

// A script scheme built at run time, so the source holds no script URL.
const SCRIPT_SCHEME = 'javascript';

const NO_BREAK_SPACE = '\u{A0}';

describe('parseBlockMetadataLink', () => {
  it.each(
    [
      ['[[Target]]', { href: 'Target', kind: 'internal', text: 'Target' }],
      ['[[Notes/Target#Part|The target]]', { href: 'Notes/Target#Part', kind: 'internal', text: 'The target' }],
      ['[[Notes/Target#Part]]', { href: 'Notes/Target#Part', kind: 'internal', text: 'Notes/Target > Part' }],
      ['[[ Target | Alias ]]', { href: 'Target', kind: 'internal', text: 'Alias' }],
      ['[[Target|]]', { href: 'Target', kind: 'internal', text: 'Target' }],
      ['[[Target\\|Alias]]', { href: 'Target', kind: 'internal', text: 'Alias' }],
      [`[[Non${NO_BREAK_SPACE}breaking]]`, { href: 'Non breaking', kind: 'internal', text: `Non${NO_BREAK_SPACE}breaking` }]
    ] as const
  )('should read the wikilink %s as Obsidian does', (value, expected) => {
    expect(parseBlockMetadataLink(value)).toEqual(expected);
  });

  it.each(
    [
      ['[Site](https://example.com/a?b=c)', { href: 'https://example.com/a?b=c', kind: 'external', text: 'Site' }],
      ['[Site](<https://example.com/a b>)', { href: 'https://example.com/a b', kind: 'external', text: 'Site' }],
      ['[Site](https://example.com "Title")', { href: 'https://example.com', kind: 'external', text: 'Site' }],
      ['[Mail](mailto:someone@example.com)', { href: 'mailto:someone@example.com', kind: 'external', text: 'Mail' }],
      ['[Note](Notes/Target%20note.md)', { href: 'Notes/Target note.md', kind: 'internal', text: 'Note' }],
      ['[Note](<Notes/Target note.md>)', { href: 'Notes/Target note.md', kind: 'internal', text: 'Note' }],
      ['[Up](../Other.md#Part)', { href: '../Other.md#Part', kind: 'internal', text: 'Up' }],
      ['[Bad](%E0%A4%A)', { href: '%E0%A4%A', kind: 'internal', text: 'Bad' }]
    ] as const
  )('should read the markdown link %s as Obsidian does', (value, expected) => {
    expect(parseBlockMetadataLink(value)).toEqual(expected);
  });

  it.each(
    [
      ['https://example.com/page', { href: 'https://example.com/page', kind: 'external', text: 'https://example.com/page' }],
      ['obsidian://open?vault=v', { href: 'obsidian://open?vault=v', kind: 'external', text: 'obsidian://open?vault=v' }],
      ['someone@example.com', { href: 'mailto:someone@example.com', kind: 'external', text: 'someone@example.com' }]
    ] as const
  )('should read the bare value %s as an external link', (value, expected) => {
    expect(parseBlockMetadataLink(value)).toEqual(expected);
  });

  it.each([
    'plain text',
    'see [[Target]]',
    '[[Target]] and more',
    '![[Embed.png]]',
    '![Image](https://example.com/a.png)',
    '[No destination]()',
    '[Not a link] (https://example.com)',
    'https://example.com and text',
    `${SCRIPT_SCHEME}:alert(1)`,
    'data:text/plain,x',
    'example.com',
    '12:30',
    ''
  ])('should read %j as no link', (value) => {
    expect(parseBlockMetadataLink(value)).toBeNull();
  });
});

describe('parseBlockMetadataValueParts', () => {
  it('should read a value that is wholly one link as Obsidian does', () => {
    expect(parseBlockMetadataValueParts('[[Notes/Target#Part]]')).toEqual([{ href: 'Notes/Target#Part', kind: 'internal', text: 'Notes/Target > Part' }]);
    expect(parseBlockMetadataValueParts('someone@example.com')).toEqual([{ href: 'mailto:someone@example.com', kind: 'external', text: 'someone@example.com' }]);
  });

  it.each(
    [
      ['![[Embed.png]]', [{ href: 'Embed.png', kind: 'internal', text: 'Embed.png' }]],
      ['![[Notes/Target|Alias]]', [{ href: 'Notes/Target', kind: 'internal', text: 'Alias' }]],
      ['![Image](https://example.com/a.png)', [{ href: 'https://example.com/a.png', kind: 'external', text: 'Image' }]],
      ['![Image](Notes/a%20b.png)', [{ href: 'Notes/a b.png', kind: 'internal', text: 'Image' }]]
    ] as const
  )('should read the embed %s as a link to its target', (value, expected) => {
    expect(parseBlockMetadataValueParts(value)).toEqual(expected);
  });

  it('should split a value holding several links into links and the text between them', () => {
    expect(parseBlockMetadataValueParts('see [[A]] and [b](c.md), then https://example.com/d end')).toEqual([
      'see ',
      { href: 'A', kind: 'internal', text: 'A' },
      ' and ',
      { href: 'c.md', kind: 'internal', text: 'b' },
      ', then ',
      { href: 'https://example.com/d', kind: 'external', text: 'https://example.com/d' },
      ' end'
    ]);
  });

  it('should split values Obsidian would read as one link but that hold several', () => {
    expect(parseBlockMetadataValueParts('[[A]] and [[B|b]]')).toEqual([
      { href: 'A', kind: 'internal', text: 'A' },
      ' and ',
      { href: 'B', kind: 'internal', text: 'b' }
    ]);
  });

  it('should keep a whole link with a script scheme as text', () => {
    expect(parseBlockMetadataValueParts(`[x](${SCRIPT_SCHEME}:alert(1))`)).toBeNull();
  });

  it('should keep a link with a script scheme as text', () => {
    expect(parseBlockMetadataValueParts(`[[A]] [x](${SCRIPT_SCHEME}:alert(1))`)).toEqual([
      { href: 'A', kind: 'internal', text: 'A' },
      ` [x](${SCRIPT_SCHEME}:alert(1))`
    ]);
  });

  it.each(['plain text', 'www.example.com and more', '12:30', '`[[A]]`', ''])('should read %j as holding no link', (value) => {
    expect(parseBlockMetadataValueParts(value)).toBeNull();
  });
});
