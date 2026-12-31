import type {
  CachedMetadata,
  MetadataCache
} from 'obsidian';

import { MonkeyAroundComponent } from '@mnaoumov/obsidian-lib/components/monkey-around-component';

interface GetCachePatchComponentConstructorParams {
  /**
   * The entries to supply, by path. The owner keeps changing this map; the patch reads it at each call.
   */
  readonly entries: ReadonlyMap<string, CachedMetadata>;
  readonly metadataCache: MetadataCache;
}

/**
 * Answers `metadataCache.getCache` from a module's own entries for the files Obsidian keeps no metadata of.
 *
 * Every `getFileCache` of every plugin goes through this patch, and plugins walk the whole vault with it, so what it
 * adds for a path without an entry has to stay close to nothing:
 *
 * 1. It is a raw function patch. `registerMethodPatch` builds a params object, a closure and a bound function per call,
 *    which cost more than Obsidian's own `getCache` does.
 * 2. The path is only looked up in the map. It is never resolved to a file, which is an O(vault) scan on a miss, and its
 *    extension is never parsed.
 */
export class GetCachePatchComponent extends MonkeyAroundComponent {
  private readonly entries: ReadonlyMap<string, CachedMetadata>;
  private readonly metadataCache: MetadataCache;

  public constructor(params: GetCachePatchComponentConstructorParams) {
    super();
    this.entries = params.entries;
    this.metadataCache = params.metadataCache;
  }

  public override onload(): void {
    const entries = this.entries;
    this.registerFunctionPatch({
      $object: this.metadataCache,
      functionName: 'getCache',
      patchHandler: (originalGetCache) =>
        function getCache(this: MetadataCache, path: string): CachedMetadata | null {
          const cache = originalGetCache.call(this, path);
          const entry = entries.size > 0 ? entries.get(path) : undefined;
          if (!entry) {
            // Core's answer goes through as it is. For a file not parsed yet that is `{}`, and never `null`: core
            // `resolveLinks` drops a file with no cache, and a canvas is queued for resolution only once.
            return cache;
          }

          // A non-empty answer from below is another owner's full entry (`Advanced Canvas` builds one with the
          // `frontmatter` and the node links), so it wins, whichever of the patches was installed first.
          return cache && Object.keys(cache).length > 0 ? cache : entry;
        }
    });
  }
}
