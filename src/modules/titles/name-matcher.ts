/**
 * @file
 *
 * Matches a query against the lists of names notes go by, as a person types it.
 *
 * A search asks about every name in the vault at each key press, and name patterns give one person several names, the
 * common aliases several times as many again. But a query is typed letter by letter, and a name the shorter query does not
 * match is never matched by a longer one: Obsidian's fuzzy search wants every letter of the query in the name, in order.
 * So each list remembers the query that matched nothing in it, and is skipped while that query is only being continued.
 *
 * Queries are compared in LOWER CASE, as Obsidian matches them, because a letter's lower case can depend on what follows:
 * a capital sigma is `ς` at the end of a word and `σ` inside it, so `ΑΝΑΣ` misses `Αναστασία` and `ΑΝΑΣΤ` matches it.
 *
 * What is remembered hangs on the LIST, so nothing has to drop it: `TitleIndex` hands out the same list until the note or
 * the settings change, and a new one after that.
 */

import type { SearchResult } from 'obsidian';

import { prepareFuzzySearch } from 'obsidian';

const NO_MATCHES: readonly NameMatch[] = [];

/**
 * The last query that matched no name of a list, in lower case, by the list.
 */
const missedQueries = new WeakMap<readonly string[], string>();

/**
 * One name a query matched.
 */
export interface NameMatch {
  readonly match: SearchResult;
  readonly name: string;
}

/**
 * Finds the names of one list that a query matches, in their order.
 */
export type NameMatcher = (names: readonly string[]) => readonly NameMatch[];

/**
 * Prepares a query for matching against many lists of names.
 *
 * @param query - The query, as the person typed it so far.
 * @returns The matcher. A list handed to it must never be changed afterwards.
 */
export function createNameMatcher(query: string): NameMatcher {
  const fuzzySearch = prepareFuzzySearch(query);
  const lowerCasedQuery = query.toLowerCase();

  return (names) => {
    if (names.length === 0) {
      return NO_MATCHES;
    }

    const missedQuery = missedQueries.get(names);

    if (missedQuery !== undefined && lowerCasedQuery.startsWith(missedQuery)) {
      return NO_MATCHES;
    }

    const nameMatches: NameMatch[] = [];

    for (const name of names) {
      const match = fuzzySearch(name);

      if (match) {
        nameMatches.push({ match, name });
      }
    }

    if (nameMatches.length === 0) {
      missedQueries.set(names, lowerCasedQuery);
    }

    return nameMatches;
  };
}
