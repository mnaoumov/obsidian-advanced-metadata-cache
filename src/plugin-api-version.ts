/**
 * The version of the contract in `plugin-api.ts` — independent of the plugin's own version, so a consumer asks for
 * `'^1'` and keeps working across releases that change nothing it depends on.
 *
 * `1.0.0` is the `Titles` module's pair of reads, the first answer this plugin publishes that Obsidian
 * has no method of its own for. `1.1.0` adds `migrateSettings`, purely additively, so a plugin handing
 * its title property over asks for `'^1'` with a contract naming that member, and against `1.0.0` its
 * offer simply waits. `1.2.0` adds `getHeadingTimes`, as additively: the `Headings` module's answer,
 * which `Advanced Note Composer` sorts headings by. `1.3.0` adds what the `Backlinks` and `Names` modules
 * offer beyond the core method each replaces — the `Safe` and `Original` variants and the reverse name
 * lookup — which until then were grafted onto the patched core methods themselves. A consumer that asks
 * for `'^1.3.0'` with a contract naming them finds the module through the registry instead of by probing
 * an Obsidian function for members Obsidian never declared. `1.4.0` adds the `Properties` module, as
 * additively: `registerPropertyName` and the four lookups of notes by a frontmatter property and its value,
 * which `Permanent Links` resolves its keys with. `1.5.0` adds `getDatedValues` and its `Safe` variant, as
 * additively: the module's ordered index of date-shaped values, by range and by recurring month and day.
 * `1.6.0` adds `getNonDateValues` and its `Safe` variant, and widens what `getDatedValues` answers without
 * changing its shape: properties are picked by name as well as by type, and a datetime may carry an offset or
 * a time zone annotation, ordered by its local part, and a date property's year or month of reduced precision
 * is a date standing for its whole period. `1.7.0` adds `getUnlinkedMentions`, as additively: the `Unlinked mentions`
 * module's answer to which notes mention a note without linking to it.
 * `1.8.0` adds UTC date queries and per-query missing-zone policies, preserving wall-clock defaults.
 * `1.9.0` adds `getLinkTexts`, its `Safe` variant and `onLinkTextsChanged`, as additively: the `Link texts` module's
 * answer to which display texts the links pointing at a file use instead of its name. `1.10.0` adds
 * `registerCodeBlockLanguage`, `getCodeBlockReferences` and its `Safe` variant, as additively: the `Code block links`
 * module, which counts the links written inside code blocks of the registered languages. `1.11.0` adds
 * `getPathsWithTag` and its `Safe` variant, as additively: the `Tags` module's answer to which notes carry a tag. `1.12.0` adds `getUnresolvedBacklinks` and its `Safe` variant, as additively: the
 * `Backlinks` module's answer to which notes link to a name no file answers to. `1.13.0` adds `getExternalLinks`,
 * `getPathsLinkingToUrl`, `getPathsLinkingToHost`, `getExternalLinkHosts`, `getExternalLinkUrls` and `getSimilarHosts`, each with
 * its `Safe` variant, as additively: the `External links` module's answer to which notes link to a URL or a site.
 * `1.15.0` adds shared HTML ranges and fragment diagnostics, with Safe variants.
 * `1.14.0` adds `registerMetadataParser`, supplying core metadata for non-native file extensions.
 * `1.16.0` adds `getBlockMetadata`, `getBlockMetadataWithProperty`, each with its `Safe` variant, and
 * `onBlockMetadataChanged`, as additively: the `Block metadata` module's answer to which metadata fences describe
 * which block of a note.
 * `1.17.0` adds `spent` to each heading `getHeadingTimes` answers, as additively: how long the heading's own section has
 * been on screen, summed over every device.
 * `1.18.0` adds `getCommonAliasNames` and `onTitlesChanged`, as additively: the names the user's common aliases give notes,
 * for a consumer with a search of its own, and a signal that a setting changed what the `Titles` module answers.
 */
export const PLUGIN_API_VERSION = '1.18.0';
