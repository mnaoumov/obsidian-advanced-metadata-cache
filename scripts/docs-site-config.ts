/**
 * @file
 *
 * This plugin's documentation site, built from its demo vault, shared by `astro.config.ts` and the `docs:*` scripts.
 */

import type { PluginDocsSiteConfig } from '@mnaoumov/obsidian-dev-toolkit/docs-site/plugin-docs-site';

export const DOCS_SITE_CONFIG: PluginDocsSiteConfig = {
  codeBlockLanguages: {
    'ad-*': 'md',
    'advanced-metadata-cache': 'yaml'
  },
  repo: 'obsidian-advanced-metadata-cache',
  repoHomepage: 'set',
  title: 'Advanced Metadata Cache'
};
