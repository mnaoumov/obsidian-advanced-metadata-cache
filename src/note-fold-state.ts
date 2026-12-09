/**
 * @file
 *
 * Remembers which folded elements of a note the user unfolded, the way Obsidian remembers the note's own Properties
 * panel.
 *
 * Obsidian keeps a note's fold state in the vault's local storage (`<appId>-note-fold-<path>`, through its fold
 * manager), and the Properties panel's fold is one entry there: the fold at line 0. So it is per note, per device, and
 * survives a restart. This state follows the same model: it is kept in the vault's local storage, per note, and each
 * element is named by a KEY its owner chooses: a block metadata panel by its fence ordinal, a heading times line by its
 * heading text. What survives an edit is what the key survives, so each owner states its key's limit.
 *
 * Unlike Obsidian's fold manager, a rename carries the state to the new path, and a delete drops it. Only unfolded
 * elements are recorded, because folded is the default. Switching the owning module off keeps the stored state, as
 * Obsidian keeps folds; entries for notes that no longer exist are pruned when the module starts.
 */

/**
 * What {@link NoteFoldState} is built from.
 */
export interface NoteFoldStateConstructorParams<Key extends NoteFoldStateKey> {
  /**
   * Orders the keys of a note when they are saved, so the stored value does not depend on the order of the clicks.
   */
  readonly compareKeys: (a: Key, b: Key) => number;

  /**
   * Whether a stored value is a valid key; anything else is dropped on load.
   */
  readonly isKey: (value: unknown) => value is Key;

  /**
   * Where the state is stored.
   */
  readonly storage: NoteFoldStateStorage<Key>;
}

/**
 * What a key may be: a number or a string, both of which survive the JSON round trip of local storage.
 */
export type NoteFoldStateKey = number | string;

/**
 * Where the state is stored: the vault's local storage in the plugin, a plain object in the tests.
 */
export interface NoteFoldStateStorage<Key extends NoteFoldStateKey> {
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
  readonly save: (value: null | Readonly<Record<string, readonly Key[]>>) => void;
}

/**
 * The unfolded elements, per note, by key.
 */
export class NoteFoldState<Key extends NoteFoldStateKey> {
  private readonly compareKeys: (a: Key, b: Key) => number;
  private readonly isKey: (value: unknown) => value is Key;
  private readonly openKeysByPath = new Map<string, Set<Key>>();
  private readonly storage: NoteFoldStateStorage<Key>;

  public constructor(params: NoteFoldStateConstructorParams<Key>) {
    this.compareKeys = params.compareKeys;
    this.isKey = params.isKey;
    this.storage = params.storage;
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
      this.openKeysByPath.delete(notePath);
    }

    if (entries.length > 0) {
      this.save();
    }
  }

  /**
   * Whether the user left an element unfolded.
   *
   * @param path - The note's path.
   * @param key - Which element of the note it is.
   * @returns Whether it is unfolded.
   */
  public isOpen(path: string, key: Key): boolean {
    return this.openKeysByPath.get(path)?.has(key) ?? false;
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
    for (const [notePath, keys] of entries) {
      this.openKeysByPath.delete(notePath);
      this.openKeysByPath.set(newPath + notePath.slice(oldPath.length), keys);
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
    for (const path of this.openKeysByPath.keys()) {
      if (isExistingPath(path)) {
        continue;
      }

      this.openKeysByPath.delete(path);
      isChanged = true;
    }

    if (isChanged) {
      this.save();
    }
  }

  /**
   * Records that the user folded or unfolded an element.
   *
   * @param path - The note's path.
   * @param key - Which element of the note it is.
   * @param isOpen - Whether it is now unfolded.
   */
  public setOpen(path: string, key: Key, isOpen: boolean): void {
    if (this.isOpen(path, key) === isOpen) {
      return;
    }

    if (isOpen) {
      let keys = this.openKeysByPath.get(path);
      if (!keys) {
        keys = new Set<Key>();
        this.openKeysByPath.set(path, keys);
      }
      keys.add(key);
    } else {
      const keys = this.openKeysByPath.get(path);
      keys?.delete(key);
      if (keys?.size === 0) {
        this.openKeysByPath.delete(path);
      }
    }

    this.save();
  }

  private getEntries(path: string, isFolderPath: boolean): [string, Set<Key>][] {
    const prefix = `${path}/`;
    return [...this.openKeysByPath].filter(([notePath]) => isFolderPath ? notePath.startsWith(prefix) : notePath === path);
  }

  private load(): void {
    const value = this.storage.load();
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return;
    }

    for (const [path, keys] of Object.entries(value as Record<string, unknown>)) {
      if (!Array.isArray(keys)) {
        continue;
      }

      const validKeys = keys.filter((key) => this.isKey(key));
      if (validKeys.length > 0) {
        this.openKeysByPath.set(path, new Set(validKeys));
      }
    }
  }

  private save(): void {
    if (this.openKeysByPath.size === 0) {
      this.storage.save(null);
      return;
    }

    const value: Record<string, Key[]> = {};
    for (const [path, keys] of this.openKeysByPath) {
      value[path] = [...keys].sort(this.compareKeys);
    }
    this.storage.save(value);
  }
}

/**
 * Creates the state of elements keyed by their ordinal in the note, such as block metadata panels.
 *
 * @param storage - Where the state is stored.
 * @returns The state.
 */
export function createOrdinalNoteFoldState(storage: NoteFoldStateStorage<number>): NoteFoldState<number> {
  return new NoteFoldState<number>({
    compareKeys: (a, b): number => a - b,
    isKey: (value): value is number => Number.isSafeInteger(value) && (value as number) >= 0,
    storage
  });
}

/**
 * Creates the state of elements keyed by a text, such as heading times lines by their heading.
 *
 * @param storage - Where the state is stored.
 * @returns The state.
 */
export function createTextNoteFoldState(storage: NoteFoldStateStorage<string>): NoteFoldState<string> {
  return new NoteFoldState<string>({
    compareKeys: (a, b): number => a.localeCompare(b),
    isKey: (value): value is string => typeof value === 'string',
    storage
  });
}
