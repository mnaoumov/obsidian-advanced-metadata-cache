import type { Linter } from 'eslint';

import { defineEslintConfigs } from '@mnaoumov/obsidian-dev-toolkit/linters/eslint-config';
import { defineConfig } from 'eslint/config';

export const configs: Linter.Config[] = defineEslintConfigs({
  customConfigs(context) {
    return defineConfig([
      {
        files: context.allFiles(),
        rules: {
          // "No value" is `null` in this plugin's own code, as in the libraries it builds on. A shape that
          // Mirrors an Obsidian or other library API keeps `undefined` under a `-- Mirrors <API>` disable.
          'typescript-dev-toolkit/no-undefined-return-type': 'error'
        }
      }
    ]);
  },
  editContext(context) {
    // The published contract sits at the repo root beside `api.d.ts`, so a consumer can copy it; lint it as source.
    context.sourceFiles.push('api-contract.ts');
  }
});
