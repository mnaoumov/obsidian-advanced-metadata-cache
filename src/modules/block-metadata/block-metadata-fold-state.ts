/**
 * @file
 *
 * Remembers which metadata panels the user unfolded, so a panel rendered again (navigating back or forward, switching
 * notes, a settings change re-rendering the open views) comes back the way it was left, as the note's own Properties
 * panel does.
 *
 * A fence has no identity of its own, so it is keyed by the note's path and its own text. Its line number would move
 * with every edit above it; its text does not. Two fences with the same text in one note therefore share a state,
 * which is a stated limit. Editing a fence's text forgets its state, since the result is a different fence.
 *
 * Only unfolded fences are recorded, because folded is the default. Nothing is persisted: the state lives as long as
 * the module is on.
 */

/**
 * The unfolded metadata panels, per note.
 */
export class BlockMetadataFoldState {
  private readonly openSourcesByPath = new Map<string, Set<string>>();

  /**
   * Forgets everything.
   */
  public clear(): void {
    this.openSourcesByPath.clear();
  }

  /**
   * Forgets a deleted note, or every note under a deleted folder.
   *
   * @param path - The deleted path.
   * @param isFolderPath - Whether it is a folder's.
   */
  public deletePath(path: string, isFolderPath: boolean): void {
    for (const notePath of this.getPaths(path, isFolderPath)) {
      this.openSourcesByPath.delete(notePath);
    }
  }

  /**
   * Whether the user left a panel unfolded.
   *
   * @param path - The note's path.
   * @param source - The fence's text.
   * @returns Whether it is unfolded.
   */
  public isOpen(path: string, source: string): boolean {
    return this.openSourcesByPath.get(path)?.has(source) ?? false;
  }

  /**
   * Carries a renamed note's state, or that of every note under a renamed folder, to its new path.
   *
   * @param oldPath - The path renamed away from.
   * @param newPath - The new path.
   * @param isFolderPath - Whether it is a folder's.
   */
  public renamePath(oldPath: string, newPath: string, isFolderPath: boolean): void {
    for (const notePath of this.getPaths(oldPath, isFolderPath)) {
      const sources = this.openSourcesByPath.get(notePath);
      if (!sources) {
        continue;
      }

      this.openSourcesByPath.delete(notePath);
      this.openSourcesByPath.set(newPath + notePath.slice(oldPath.length), sources);
    }
  }

  /**
   * Records that the user folded or unfolded a panel.
   *
   * @param path - The note's path.
   * @param source - The fence's text.
   * @param isOpen - Whether it is now unfolded.
   */
  public setOpen(path: string, source: string, isOpen: boolean): void {
    let sources = this.openSourcesByPath.get(path);
    if (isOpen) {
      if (!sources) {
        sources = new Set<string>();
        this.openSourcesByPath.set(path, sources);
      }
      sources.add(source);
      return;
    }

    if (!sources) {
      return;
    }

    sources.delete(source);
    if (sources.size === 0) {
      this.openSourcesByPath.delete(path);
    }
  }

  private getPaths(path: string, isFolderPath: boolean): string[] {
    if (!isFolderPath) {
      return this.openSourcesByPath.has(path) ? [path] : [];
    }

    const prefix = `${path}/`;
    return [...this.openSourcesByPath.keys()].filter((notePath) => notePath.startsWith(prefix));
  }
}
