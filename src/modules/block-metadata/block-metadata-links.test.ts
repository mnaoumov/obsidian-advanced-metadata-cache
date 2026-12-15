import {
  describe,
  expect,
  it
} from 'vitest';

import { parseBlockMetadataLink } from './block-metadata-links.ts';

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
