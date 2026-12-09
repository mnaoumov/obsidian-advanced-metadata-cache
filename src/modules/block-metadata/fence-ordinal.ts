/**
 * @file
 *
 * Which metadata fence of a note a fence is, by its place among the note's metadata fences: the key under which
 * `NoteFoldState` remembers a block metadata panel.
 */

/**
 * Which metadata fence of a note the one opening at a line is: how many metadata fences open above it.
 *
 * Fences are tracked line by line, the way CommonMark closes them, so a metadata fence shown inside another code block
 * is not counted. Indentation and quote markers are skipped, so a fence in a list item or a quote counts too, since
 * Obsidian renders those as panels as well.
 *
 * @param text - The note's text.
 * @param lineStart - The line the fence opens on, from 0.
 * @param language - The metadata fence's language.
 * @returns Its ordinal, from 0.
 */
export function getFenceOrdinal(text: string, lineStart: number, language: string): number {
  let ordinal = 0;
  // The fence that opened the code block the walk is inside, if any.
  let openFence: string | undefined;

  for (const rawLineText of text.split('\n').slice(0, lineStart)) {
    const lineText = rawLineText.replace(/^(?:[ \t]*>)*[ \t]*/, '');
    if (openFence !== undefined) {
      const closing = /^(?<Fence>`{3,}|~{3,})[ \t]*$/.exec(lineText)?.groups?.['Fence'];
      if (closing?.startsWith(openFence.charAt(0)) && closing.length >= openFence.length) {
        openFence = undefined;
      }
      continue;
    }

    const groups = /^(?<Fence>`{3,}|~{3,})[ \t]*(?<Language>[^\s`]*)/.exec(lineText)?.groups;
    if (!groups) {
      continue;
    }

    openFence = groups['Fence'];
    if (groups['Language'] === language) {
      ordinal++;
    }
  }

  return ordinal;
}
