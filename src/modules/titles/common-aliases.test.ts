import type {
  App as AppOriginal,
  SearchMatchPart,
  SearchResult,
  TFile as TFileOriginal
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type {
  CommonAliasMatch,
  FoundFile
} from './common-aliases.ts';
import type { TitleIndex } from './title-index.ts';

import {
  createCommonAliasLookup,
  findCommonAliasMatches
} from './common-aliases.ts';

/*
 * The shared mock scores a better match LOWER, the reverse of Obsidian, and what is tested here is which score wins. So
 * this stand-in keeps the facts of Obsidian's scoring that matter: `0` is perfect, each gap between the matched words
 * costs 1, each character in the gaps 0.01, and each character before the match 0.001.
 */
vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  prepareFuzzySearch: (query: string) => (text: string): null | SearchResult => {
    const matches: SearchMatchPart[] = [];
    let end = 0;

    for (const word of query.toLowerCase().split(' ')) {
      const wordStart = text.toLowerCase().indexOf(word, end);

      if (wordStart === -1) {
        return null;
      }

      end = wordStart + word.length;
      matches.push([wordStart, end]);
    }

    const start = matches[0]?.[0] ?? 0;
    return { matches, score: 1 - matches.length - (end - start - query.length) / 100 - start / 1000 };
  }
}));

const file = strictProxy<TFileOriginal>({ path: 'People/Smith Alexander.md' });
const otherFile = strictProxy<TFileOriginal>({ path: 'People/Smith Alexandra.md' });

describe('createCommonAliasLookup', () => {
  it('should give each form the other forms of its group, in any case and spacing', () => {
    const lookup = createCommonAliasLookup([['Alexander', 'Alex', 'Mary  Ann']]);

    expect(lookup.get('alexander')).toEqual(['Alex', 'Mary  Ann']);
    expect(lookup.get('mary ann')).toEqual(['Alexander', 'Alex']);
  });

  it('should give a form of several groups the forms of all of them, without joining the groups', () => {
    const lookup = createCommonAliasLookup([['Alexander', 'Sasha'], ['Alexandra', 'Sasha']]);

    expect(lookup.get('sasha')).toEqual(['Alexander', 'Alexandra']);
    expect(lookup.get('alexander')).toEqual(['Sasha']);
  });

  it('should not give a form itself, however often its group repeats it', () => {
    expect(createCommonAliasLookup([['Alex', 'alex']]).get('alex')).toEqual([]);
  });
});

describe('findCommonAliasMatches', () => {
  it('should offer a note under its best matching name only', () => {
    expect(summarize(find({ names: ['Smith Sasha', 'Sasha Smith', 'Smith Alex'], query: 'Sasha' }))).toEqual(['Sasha Smith']);
    expect(summarize(find({ names: ['Sasha Smith', 'Smith Sasha'], query: 'Sasha' }))).toEqual(['Sasha Smith']);
  });

  it('should offer every note a form belongs to', () => {
    const matches = findCommonAliasMatches({
      app: createApp(),
      files: [file, otherFile],
      foundFiles: [],
      query: 'Sasha',
      titleIndex: createTitleIndex(new Map([[file, ['Sasha Smith']], [otherFile, ['Sasha Smith']]]))
    });

    expect(matches.map((match) => match.file)).toEqual([file, otherFile]);
  });

  it('should offer nothing that the query does not match', () => {
    expect(find({ names: ['Sasha Smith'], query: 'Zulu' })).toEqual([]);
  });

  it('should leave out a note that something written matches as well', () => {
    // The last name is in both, so listing the derived name would only repeat the person.
    expect(find({ foundFiles: [{ file, score: 0 }], names: ['Smith Sasha'], query: 'Smith' })).toEqual([]);
  });

  it('should judge a note by the best of what was found about it, not by the last', () => {
    expect(find({ foundFiles: [{ file, score: 0 }, { file, score: -3 }], names: ['Sasha Smith'], query: 'Sasha' })).toEqual([]);
  });

  it('should offer a note that something written matches only by scattered letters', () => {
    expect(summarize(find({ foundFiles: [{ file, score: -3 }], names: ['Sasha Smith'], query: 'Sasha' }))).toEqual(['Sasha Smith']);
  });

  it('should leave out a guess whose own words the query does not match, even when it scores better', () => {
    // The shorter middle word brings the matched words closer, which Obsidian scores higher.
    const written = { foundFiles: [{ file, score: -1.142 }], names: ['Smith Gus John'], titles: ['John Smith', 'Smith Konstantinos John'] };

    expect(find({ ...written, query: 'Smith John' })).toEqual([]);
    expect(summarize(find({ ...written, foundFiles: [], query: 'Smith Gus' }))).toEqual(['Smith Gus John']);
  });

  it('should not judge a note by what was found about another, or about no file', () => {
    const foundFiles = [{ file: otherFile, score: 0 }, { file: null, score: 0 }];

    expect(summarize(find({ foundFiles, names: ['Sasha Smith'], query: 'Sasha' }))).toEqual(['Sasha Smith']);
  });

  it('should rank a derived name below the same name written in another note', () => {
    const [match] = find({ names: ['Sasha Smith'], query: 'Sasha' });

    expect(match?.match.score).toBeLessThan(0);
    // But above a word matched from its middle, which costs 0.1 in Obsidian.
    expect(match?.match.score).toBeGreaterThan(-0.1);
  });

  it('should downrank a note the user excluded, as Obsidian does', () => {
    const [match] = find({ isIgnored: true, names: ['Sasha Smith'], query: 'Sasha' });

    expect(match?.isDownranked).toBe(true);
    expect(match?.match.score).toBeLessThan(-10);
  });
});

interface FindParams {
  readonly foundFiles?: readonly FoundFile[];
  readonly isIgnored?: boolean;
  readonly names: readonly string[];
  readonly query: string;
  readonly titles?: readonly string[];
}

function createApp(isIgnored = false): AppOriginal {
  return strictProxy<AppOriginal>({ metadataCache: { isUserIgnored: (): boolean => isIgnored } });
}

function createTitleIndex(namesByFile: Map<TFileOriginal, readonly string[]>, titles: readonly string[] = []): TitleIndex {
  return strictProxy<TitleIndex>({ getCommonAliasNames: () => namesByFile, getTitles: () => titles });
}

function find(params: FindParams): CommonAliasMatch[] {
  return findCommonAliasMatches({
    app: createApp(params.isIgnored),
    files: [file],
    foundFiles: params.foundFiles ?? [],
    query: params.query,
    titleIndex: createTitleIndex(new Map([[castTo<TFileOriginal>(file), params.names]]), params.titles)
  });
}

function summarize(matches: readonly CommonAliasMatch[]): string[] {
  return matches.map((match) => match.alias);
}
