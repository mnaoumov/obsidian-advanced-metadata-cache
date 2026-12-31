# Advanced Metadata Cache

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-advanced-metadata-cache)](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27advanced-metadata-cache%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/advanced-metadata-cache) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-advanced-metadata-cache?label=Obsidian)](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-advanced-metadata-cache)

Answers the built-in backlink and link-suggestion lookups from an index kept current, instead of scanning every note on every call.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/images/films/backlinks.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-advanced-metadata-cache/HEAD/images/films/backlinks.png"><img src="images/films/backlinks.gif" alt="In a vault of 4,121 notes, Show backlinks lists all 120 backlinks from the index, and the timed lookup takes 0.075 ms from the cache against 15.6 ms for Obsidian's own" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- A faster Backlinks pane, and faster backlinks for every plugin that asks, with the same answer Obsidian gives.
- A faster `[[` autocomplete, which stops walking the whole vault each time it opens.
- Notes found by a `title` property too, in the Quick switcher and, if you ask, in the `[[` autocomplete.
- Ready-made indexes other plugins can ask: properties and dates, tags, link texts, external links, heading times and block metadata.
- Every index is a module you switch on or off, so a vault pays only for what it uses.

## Quick start

1. Install the plugin from [the official Community Plugins repository](https://community.obsidian.md/plugins/advanced-metadata-cache) and enable it.
2. Open the Backlinks pane on any note: the **Backlinks** module is on by default and already answers it from the index.
3. Open the plugin's settings and switch on the other modules you want, such as **Names** for the `[[` autocomplete.

The documentation is an interactive demo vault, with buttons that measure the difference for real. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-advanced-metadata-cache/), with nothing installed.
2. Running the `Advanced Metadata Cache: Open demo vault` command, on desktop.
3. Downloading `advanced-metadata-cache-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/releases).

## Feature tour

### Backlinks

Obsidian finds a note's backlinks by scanning every note, on every call, and the Backlinks pane pays that cost each time it refreshes. This plugin keeps a live index of every link and answers the same call from it, so the pane and every plugin that asks stay fast as the vault grows. Canvas files are indexed too, and so are links to notes that do not exist yet.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="The Backlinks module: all 120 backlinks in a big vault" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Backlink cache](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/backlink-cache/)

### Link suggestions

The `[[` autocomplete asks Obsidian for every note's name and aliases, and Obsidian walks the whole vault to answer, every time you open it. The **Names** module keeps that list as an index and hands back the same suggestions, in the same order.

More: [Name index](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/name-index/)

### Titles

A property such as `title` can name a note too, so the Quick switcher finds it by that name and, if you ask, the `[[` autocomplete offers it. Name patterns build a person's other names from parts such as `lastName` and `firstName`, or a note's from a property and its file name, so none has to be stored as an alias. On top of the name patterns, common aliases, a list you write once, find a person by a short name too: with `Alexander, Alex, Sasha`, a search for `Sasha` finds everyone whose `firstName` is `Alexander`.

More: [Titles](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/titles/)

### Indexes for other plugins

Other plugins can ask which notes carry a property value or a date, a tag, a link text, a link to a website, or a block marked with its own properties, without reading every note. They can also ask when each heading was created, modified and seen, recorded without touching the note.

More: [Property index](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/property-index/)

### Modules

Every index is a module of its own, switched on or off without touching the others, and a module switched off unloads completely. **Backlinks**, **Properties**, **Link texts**, **Code block links** and **Non-Markdown** are on by default, and the last two read nothing until configured or registered by a plugin.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/images/screenshots/screenshot-desktop-4.png"><img src="images/screenshots/screenshot-desktop-4.png" alt="Every index is a module, switched on by itself" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Settings](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/settings/)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-advanced-metadata-cache/): the demo vault as a website, one guide per module.
- [Settings](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/settings/): every module and option.
- [Fast, safe, and original backlinks](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/fast-safe-and-original-backlinks/), [Canvas backlinks](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/canvas-backlinks/), [Heading times](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/heading-times/), [Unlinked mentions](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/unlinked-mentions/), [Link texts](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/link-texts/), [Code block links](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/code-block-links/), [Tags](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/tags/), [External links](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/external-links/), [Non-Markdown](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/non-markdown/), [HTML](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/html/) and [Block metadata](https://mnaoumov.dev/obsidian-advanced-metadata-cache/guides/block-metadata/): the other modules.
- [Storage and sync](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/docs/storage.md): derived caches stay on each device; heading history and registered property names sync through ordinary vault files.
- [For plugin developers](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/docs/api.md): how to get the API, declared in `api.d.ts`, and what each member answers.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `advanced-metadata-cache`) are hidden by default.
- [Changelog](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-advanced-metadata-cache).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Advanced Metadata Cache` differs |
| --- | --- | --- |
| [`Backlink Cache`](https://community.obsidian.md/plugins/backlink-cache) (my plugin) | Retired; points to its successor, which now carries the backlink index | Supersedes `Backlink Cache`: includes its backlink index; adds: names, titles, headings, properties, unlinked mentions, link texts, tags, external links and more |
| [`Boost Link Suggestions`](https://community.obsidian.md/plugins/boost-link-suggestions) | Alternative wikilink suggester; link-count and manual-boost ordering | Same suggestion goal; keeps core suggester/order; indexed lookup instead of vault walks |
| [`Datacore`](https://community.obsidian.md/plugins/datacore) | Reactive indexed query engine; JavaScript and JSX views | Different integration: accelerates core calls and their consumers; no query language |
| [`Dataview`](https://community.obsidian.md/plugins/dataview) | Page/inline-field indexes; query language and JavaScript tables/lists/tasks | Different integration: core calls and startup-loaded property lookups; no query language |
| [`External Link Autocomplete`](https://community.obsidian.md/plugins/external-link-autocomplete) | Own index of external links; suggests used links while typing; link browser and vault-wide link edit; data for scripts | Different integration: external-link index as a plugin API for other plugins; no suggester or views |
| [`Front Matter Title`](https://community.obsidian.md/plugins/obsidian-front-matter-title-plugin) | Titles from properties in explorer, tabs and graph | Complementary title lookup: finds notes by title; offers titles in autocomplete; no display changes |
| [`Indexed Search`](https://community.obsidian.md/plugins/indexed-search) (my plugin) | Trigram index behind core Search; same results, faster on large vaults | Same approach for different core lookups: metadata calls, not full-text search |
| [`Vault Map`](https://community.obsidian.md/plugins/vault-map) | JSON Lines export of properties, links, embeds and backlinks | Alternative index access: in-memory core calls and plugin API; no export file |

Last searched for similar plugins on 2026-11-22.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Advanced Metadata Cache: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `Advanced Metadata Cache: Request a feature` opens the feature request form with the plugin version filled in, and `Advanced Metadata Cache: Start a discussion` opens a new question in the repository's Discussions.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-metadata-cache/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
