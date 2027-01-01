import type { SearchResult } from 'obsidian';

import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { createNameMatcher } from './name-matcher.ts';

const searchedNames: string[] = [];

/*
 * Keeps the facts of Obsidian's fuzzy search the matcher rests on, that every letter of the query is in the name, in
 * order, and that both are compared in lower case, and records what was searched.
 */
vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  prepareFuzzySearch: (query: string) => (text: string): null | SearchResult => {
    searchedNames.push(text);
    let end = 0;

    for (const letter of query.toLowerCase()) {
      end = text.toLowerCase().indexOf(letter, end) + 1;

      if (end === 0) {
        return null;
      }
    }

    return { matches: [[0, end]], score: -end };
  }
}));

describe('createNameMatcher', () => {
  beforeEach(() => {
    searchedNames.length = 0;
  });

  it('should answer with every name the query matches, in the order of the list', () => {
    expect(match('zu', ['zulu', 'yankee', 'alpha zulu'])).toEqual(['zulu', 'alpha zulu']);
  });

  it('should answer with nothing for a note without names', () => {
    expect(match('zu', [])).toEqual([]);
  });

  it('should not search again a list the shorter query missed', () => {
    const names = ['yankee', 'xray'];
    expect(match('z', names)).toEqual([]);
    expect(searchedNames).toEqual(names);

    expect(match('zu', names)).toEqual([]);
    expect(match('zulu', names)).toEqual([]);
    expect(searchedNames).toEqual(names);
  });

  it('should search a whole list again while the shorter query matched any of it', () => {
    const names = ['zebra', 'yankee', 'zulu'];
    expect(match('z', names)).toEqual(['zebra', 'zulu']);

    expect(match('zu', names)).toEqual(['zulu']);
  });

  it('should find again once the query no longer continues the one that missed', () => {
    const names = ['zulu'];
    expect(match('zux', names)).toEqual([]);

    expect(match('zu', names)).toEqual(names);
    expect(match('zul', names)).toEqual(names);
    expect(match('ul', names)).toEqual(names);
  });

  it('should find by a longer query whose letters are not those of the shorter one that missed', () => {
    // The lower case of a capital sigma is another letter at the end of a word than inside it.
    const names = ['Αναστασία'];
    expect(match('ΑΝΑΣ', names)).toEqual([]);

    expect(match('ΑΝΑΣΤ', names)).toEqual(names);
  });

  it('should remember nothing about a new list, which is what a changed note gets', () => {
    expect(match('zu', ['yankee'])).toEqual([]);

    expect(match('zulu', ['zulu'])).toEqual(['zulu']);
  });

  function match(query: string, names: readonly string[]): string[] {
    return createNameMatcher(query)(names).map((nameMatch) => nameMatch.name);
  }
});
