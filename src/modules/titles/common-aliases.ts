/**
 * @file
 *
 * Common aliases: groups of words that mean one name, such as `Alexander, Alex, Sasha`, which let a search by one form
 * find a note whose name parts hold another.
 *
 * What is built from them is a GUESS, never a name of the note: `Sasha` is as often `Alexandra`. So the names stay out of
 * `getTitles` and out of the name index, whose readers take what they get as fact, and only the two searches a person
 * picks from use them: the Quick switcher and the `[[` autocomplete. Both offer at most ONE such name per note, and only
 * when it matches better than everything written about that note. Offered like titles, five forms under four name
 * patterns would list one person twenty times for a search by the last name.
 *
 * A plugin with a search of its own gets them from the API's `getCommonAliasNames`, whose documentation asks the same of it.
 */

import type {
  App,
  SearchResult,
  TFile
} from 'obsidian';

import { normalizeLinkName } from '@mnaoumov/obsidian-lib/link-name';

import type { NameMatch } from './name-matcher.ts';
import type { TitleIndex } from './title-index.ts';

import { createNameMatcher } from './name-matcher.ts';

/**
 * What a match loses for being derived, so that a name written in a note ranks above an equal one that is only derived.
 *
 * Obsidian's fuzzy score is `0` for a perfect match and loses 0.1 for a word matched from its middle, 1 for each gap, and
 * 0.001 for each character before the match. So this puts a derived name below a written word and above a part of one.
 */
const DERIVED_SCORE = 0.09;

/**
 * The score Obsidian takes off a match in a file the user excluded (`Excluded files` under `Files and links`).
 */
const DOWNRANK_SCORE = 10;

/**
 * The other forms of each form, by the form in normalized space.
 */
export type CommonAliasLookup = ReadonlyMap<string, readonly string[]>;

/**
 * One note found by a name built from the common aliases.
 */
export interface CommonAliasMatch {
  /**
   * The name that matched.
   */
  readonly alias: string;
  readonly file: TFile;

  /**
   * Whether the user excluded the file, which its score already accounts for.
   */
  readonly isDownranked: boolean;
  readonly match: SearchResult;
}

/**
 * What a search has already found about one file.
 */
export interface FoundFile {
  readonly file: null | TFile;
  readonly score: number;
}

interface FindCommonAliasMatchesParams {
  readonly app: App;

  /**
   * The files the search may offer.
   */
  readonly files: readonly TFile[];

  /**
   * Everything the search found by what is written: file names, aliases and titles, scored as they will be listed.
   */
  readonly foundFiles: readonly FoundFile[];
  readonly query: string;
  readonly titleIndex: TitleIndex;
}

/**
 * Turns the groups into a lookup from each form to the forms it stands for.
 *
 * A form listed in several groups gets the forms of all of them, and nothing beyond: `Sasha` in the groups of `Alexander`
 * and of `Alexandra` finds both, while `Alexander` never finds `Alexandra`.
 *
 * @param groups - The groups, each a list of forms.
 * @returns The lookup, matching a form in any case and spacing.
 */
export function createCommonAliasLookup(groups: readonly (readonly string[])[]): CommonAliasLookup {
  const lookup = new Map<string, string[]>();

  for (const group of groups) {
    for (const form of group) {
      const normalizedForm = normalizeLinkName(form);
      const otherForms = lookup.get(normalizedForm) ?? [];
      lookup.set(normalizedForm, otherForms);
      otherForms.push(...group.filter((otherForm) => normalizeLinkName(otherForm) !== normalizedForm));
    }
  }

  return lookup;
}

/**
 * Finds the notes a query matches by a common alias better than by anything written about them.
 *
 * The score alone does not say so. Obsidian takes off 0.01 for each character between the matched words, so for
 * `Smith John` the derived `Smith Gus John` can outscore the written `Smith Konstantinos John`, though the query names no
 * short form. So a match must also touch a word the common aliases put in.
 *
 * @param params - The query, the files to search and what was already found.
 * @returns At most one match per file, its best.
 */
export function findCommonAliasMatches(params: FindCommonAliasMatchesParams): CommonAliasMatch[] {
  const { app, files, foundFiles, query, titleIndex } = params;
  const matchNames = createNameMatcher(query);
  const bestNameMatches = new Map<TFile, NameMatch>();
  const matchedPaths = new Set<string>();

  for (const [file, names] of titleIndex.getCommonAliasNames(files)) {
    let bestNameMatch: NameMatch | null = null;

    for (const nameMatch of matchNames(names)) {
      if (!bestNameMatch || nameMatch.match.score > bestNameMatch.match.score) {
        bestNameMatch = nameMatch;
      }
    }

    if (!bestNameMatch) {
      continue;
    }

    bestNameMatches.set(file, bestNameMatch);
    matchedPaths.add(file.path);
  }

  if (bestNameMatches.size === 0) {
    return [];
  }

  const bestScores = new Map<string, number>();

  for (const { file, score } of foundFiles) {
    if (file && matchedPaths.has(file.path)) {
      bestScores.set(file.path, Math.max(score, bestScores.get(file.path) ?? -Infinity));
    }
  }

  const commonAliasMatches: CommonAliasMatch[] = [];

  for (const [file, { match, name }] of bestNameMatches) {
    const isDownranked = app.metadataCache.isUserIgnored(file.path);
    const score = match.score - DERIVED_SCORE - (isDownranked ? DOWNRANK_SCORE : 0);

    if (score > (bestScores.get(file.path) ?? -Infinity) && !isMatchedByWrittenWords(name, match, titleIndex.getTitles(file))) {
      commonAliasMatches.push({ alias: name, file, isDownranked, match: { matches: match.matches, score } });
    }
  }

  return commonAliasMatches;
}

/**
 * Whether a match lies wholly in the words a derived name shares with a title of the same note, which the query then
 * matches too.
 *
 * @param alias - The derived name.
 * @param match - What of it the query matched.
 * @param titles - The note's titles.
 * @returns Whether some title starts and ends with the words that matched.
 */
function isMatchedByWrittenWords(alias: string, match: SearchResult, titles: readonly string[]): boolean {
  const aliasWords = alias.toLowerCase().split(' ');

  return titles.some((title) => {
    const titleWords = title.toLowerCase().split(' ');
    const maxSharedCount = Math.min(aliasWords.length, titleWords.length);
    let leadingCount = 0;
    let trailingCount = 0;

    while (leadingCount < maxSharedCount && aliasWords[leadingCount] === titleWords[leadingCount]) {
      leadingCount++;
    }

    while (trailingCount < maxSharedCount - leadingCount && aliasWords.at(-1 - trailingCount) === titleWords.at(-1 - trailingCount)) {
      trailingCount++;
    }

    const leadingEnd = aliasWords.slice(0, leadingCount).join(' ').length;
    const trailingStart = alias.length - aliasWords.slice(aliasWords.length - trailingCount).join(' ').length;
    return match.matches.every(([start, end]) => end <= leadingEnd || start >= trailingStart);
  });
}
