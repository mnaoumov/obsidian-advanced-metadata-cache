/**
 * @file
 *
 * Remembers which metadata panels the user unfolded, the way Obsidian remembers the note's own Properties panel.
 *
 * Obsidian keeps a note's fold state in the vault's local storage (`<appId>-note-fold-<path>`, through its fold
 * manager), and the Properties panel's fold is one entry there: the fold at line 0. So it is per note, per device,
 * survives a restart, and survives any edit of the YAML, since the entry names a position rather than a content. This
 * state follows the same model: it is kept in the vault's local storage, per note, and a panel is named by its ORDINAL,
 * the how-many-th metadata fence of the note it is, counted from the top. Editing a fence's YAML or the text around it
 * keeps its state; adding or removing a metadata fence above it shifts the ordinals below, as an edit above a folded
 * heading shifts Obsidian's own line-keyed folds.
 *
 * Unlike Obsidian's fold manager, a rename carries the state to the new path, and a delete drops it. Only unfolded
 * panels are recorded, because folded is the default. Switching the module off keeps the stored state, as Obsidian
 * keeps folds; entries for notes that no longer exist are pruned when the module starts.
 */

/**
 * Where the state is stored: the vault's local storage in the plugin, a plain object in the tests.
 */
export interface BlockMetadataFoldStateStorage {
  /**
   * Reads the stored state.
   *
   * @returns What was saved last, or `null`.
   */
  readonly load: () => unknown;

  /**
   * Replaces the stored state.
   *
   * @param value - The state, or `null` to remove it.
   */
  readonly save: (value: null | Readonly<Record<string, readonly number[]>>) => void;
}

/**
 * The unfolded metadata panels, per note, by ordinal.
 */
export class BlockMetadataFoldState {
  private readonly openOrdinalsByPath = new Map<string, Set<number>>();

  public constructor(private readonly storage: BlockMetadataFoldStateStorage) {
    this.load();
  }

  /**
   * Forgets a deleted note, or every note under a deleted folder.
   *
   * @param path - The deleted path.
   * @param isFolderPath - Whether it is a folder's.
   */
  public deletePath(path: string, isFolderPath: boolean): void {
    const entries = this.getEntries(path, isFolderPath);
    for (const [notePath] of entries) {
      this.openOrdinalsByPath.delete(notePath);
    }

    if (entries.length > 0) {
      this.save();
    }
  }

  /**
   * Whether the user left a panel unfolded.
   *
   * @param path - The note's path.
   * @param ordinal - Which metadata fence of the note it is, from 0.
   * @returns Whether it is unfolded.
   */
  public isOpen(path: string, ordinal: number): boolean {
    return this.openOrdinalsByPath.get(path)?.has(ordinal) ?? false;
  }

  /**
   * Carries a renamed note's state, or that of every note under a renamed folder, to its new path.
   *
   * @param oldPath - The path renamed away from.
   * @param newPath - The new path.
   * @param isFolderPath - Whether it is a folder's.
   */
  public renamePath(oldPath: string, newPath: string, isFolderPath: boolean): void {
    const entries = this.getEntries(oldPath, isFolderPath);
    for (const [notePath, ordinals] of entries) {
      this.openOrdinalsByPath.delete(notePath);
      this.openOrdinalsByPath.set(newPath + notePath.slice(oldPath.length), ordinals);
    }

    if (entries.length > 0) {
      this.save();
    }
  }

  /**
   * Drops the state of every note that no longer exists, such as one deleted while the module was off.
   *
   * @param isExistingPath - Whether a note exists at a path.
   */
  public retainExistingPaths(isExistingPath: (path: string) => boolean): void {
    let isChanged = false;
    // A Map iterator stays valid while the entry it is on is deleted.
    for (const path of this.openOrdinalsByPath.keys()) {
      if (isExistingPath(path)) {
        continue;
      }

      this.openOrdinalsByPath.delete(path);
      isChanged = true;
    }

    if (isChanged) {
      this.save();
    }
  }

  /**
   * Records that the user folded or unfolded a panel.
   *
   * @param path - The note's path.
   * @param ordinal - Which metadata fence of the note it is, from 0.
   * @param isOpen - Whether it is now unfolded.
   */
  public setOpen(path: string, ordinal: number, isOpen: boolean): void {
    if (this.isOpen(path, ordinal) === isOpen) {
      return;
    }

    if (isOpen) {
      let ordinals = this.openOrdinalsByPath.get(path);
      if (!ordinals) {
        ordinals = new Set<number>();
        this.openOrdinalsByPath.set(path, ordinals);
      }
      ordinals.add(ordinal);
    } else {
      const ordinals = this.openOrdinalsByPath.get(path);
      ordinals?.delete(ordinal);
      if (ordinals?.size === 0) {
        this.openOrdinalsByPath.delete(path);
      }
    }

    this.save();
  }

  private getEntries(path: string, isFolderPath: boolean): [string, Set<number>][] {
    const prefix = `${path}/`;
    return [...this.openOrdinalsByPath].filter(([notePath]) => isFolderPath ? notePath.startsWith(prefix) : notePath === path);
  }

  private load(): void {
    const value = this.storage.load();
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return;
    }

    for (const [path, ordinals] of Object.entries(value as Record<string, unknown>)) {
      if (!Array.isArray(ordinals)) {
        continue;
      }

      const validOrdinals = ordinals.filter((ordinal): ordinal is number => Number.isSafeInteger(ordinal) && (ordinal as number) >= 0);
      if (validOrdinals.length > 0) {
        this.openOrdinalsByPath.set(path, new Set(validOrdinals));
      }
    }
  }

  private save(): void {
    if (this.openOrdinalsByPath.size === 0) {
      this.storage.save(null);
      return;
    }

    const value: Record<string, number[]> = {};
    for (const [path, ordinals] of this.openOrdinalsByPath) {
      value[path] = [...ordinals].sort((a, b) => a - b);
    }
    this.storage.save(value);
  }
}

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
