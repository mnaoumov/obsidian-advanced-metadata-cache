import type { MarkdownlintCli2ConfigurationSchema } from '@mnaoumov/typescript-dev-toolkit/linters/markdownlint-types/@types/markdownlint-cli2-config-schema';

import { obsidianMarkdownlintCli2Config } from '@mnaoumov/obsidian-dev-toolkit/linters/markdownlint-cli2-config';

/**
 * `docs/api.md` is the API reference: its reader writes code against the metadata cache, where the word is the API's
 * own (`frontmatter`, `frontmatterLinks`, `parseFrontMatterAliases`), so the user-facing wording rule does not apply.
 */
export const config: MarkdownlintCli2ConfigurationSchema = {
  ...obsidianMarkdownlintCli2Config,
  config: {
    ...obsidianMarkdownlintCli2Config.config,
    'no-user-facing-frontmatter': {
      excludedFiles: ['docs/api.md']
    }
  }
};
