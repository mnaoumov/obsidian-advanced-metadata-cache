/**
 * @file
 *
 * Which notes the `headingAnchorFolders` setting opts in to in-note heading anchors. Its entries take the
 * `@mnaoumov/obsidian-lib` `PathSettings` syntax: plain paths (a folder covers its subfolders), globs (`*`, `**`, `?`,
 * `[abc]`) and `/regular expressions/flags`, all case-insensitive. The entry `/` alone stands for the whole vault, as it
 * did before the move.
 *
 * Settings saved before version {@link HEADING_ANCHOR_PATH_SYNTAX_VERSION} held folder names matched literally: the entry
 * was trimmed, its leading and trailing `/` dropped, and a note matched when its path started with the folder and a `/`.
 * {@link convertLegacyHeadingAnchorFolder} carries such an entry over with the same meaning, letter case aside.
 */

import { PathSettings } from '@mnaoumov/obsidian-lib/path-settings';

/**
 * The version of the path entry syntax `headingAnchorFolders` is saved in. Version 2 is `PathSettings`.
 */
export const HEADING_ANCHOR_PATH_SYNTAX_VERSION = 2;

/**
 * The entry that opts in the whole vault.
 */
export const WHOLE_VAULT_ENTRY = '/';

const MAX_CACHED_MATCHERS = 20;
const matcherCache = new Map<string, (path: string) => boolean>();

/**
 * Converts one entry saved in the old folder-name syntax to a `PathSettings` entry of the same meaning.
 *
 * @param entry - The entry as saved.
 * @returns The converted entry, or `null` for an entry that matched nothing.
 */
export function convertLegacyHeadingAnchorFolder(entry: string): null | string {
  const trimmed = entry.trim();
  if (trimmed === WHOLE_VAULT_ENTRY) {
    return WHOLE_VAULT_ENTRY;
  }
  const normalized = trimmed.replaceAll(/^\/+|\/+$/g, '');
  return normalized === '' ? null : escapePathSettingsEntry(normalized);
}

/**
 * Writes a vault path as a `PathSettings` plain-path entry, escaping the characters that would make it a glob.
 *
 * @param path - The vault path.
 * @returns The entry.
 */
export function escapePathSettingsEntry(path: string): string {
  return path.replaceAll(/[*?[\\]/g, (character) => `\\${character}`);
}

/**
 * Whether a note is opted in by the entries of `headingAnchorFolders`. A list holding an entry that does not compile
 * matches nothing but `/`, as `PathSettings` does, so a typo never opts in the whole vault.
 *
 * @param path - The note's vault-relative path.
 * @param entries - The setting's entries.
 * @returns Whether the note is opted in.
 */
export function isInHeadingAnchorPaths(path: string, entries: readonly string[]): boolean {
  if (entries.length === 0) {
    return false;
  }
  const key = JSON.stringify(entries);
  let matcher = matcherCache.get(key);
  if (!matcher) {
    matcher = createMatcher(entries);
    if (matcherCache.size >= MAX_CACHED_MATCHERS) {
      matcherCache.clear();
    }
    matcherCache.set(key, matcher);
  }
  return matcher(path);
}

function createMatcher(entries: readonly string[]): (path: string) => boolean {
  if (entries.includes(WHOLE_VAULT_ENTRY)) {
    return () => true;
  }
  const pathEntries = entries.filter((entry) => entry.trim() !== '');
  if (pathEntries.length === 0) {
    return () => false;
  }
  // `excludePaths` is used as the opt-in set because an invalid list falls back to matching NOTHING there, while
  // `includePaths` would fall back to matching everything.
  const pathSettings = new PathSettings();
  pathSettings.excludePaths = pathEntries;
  return (path) => pathSettings.isPathIgnored(path);
}
