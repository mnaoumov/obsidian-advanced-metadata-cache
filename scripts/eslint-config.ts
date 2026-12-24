import type { Linter } from 'eslint';

import { defineEslintConfigs } from '@mnaoumov/obsidian-dev-toolkit/linters/eslint-config';

export const configs: Linter.Config[] = defineEslintConfigs({
  customConfigs() {
    return [
      {
        files: ['src/modules/headings/heading-anchors.ts'],
        rules: {
          // The heading ids and created times the plugin writes into the note are the note's data, not a setting.
          'obsidian-dev-toolkit/note-settings-under-plugin-key': ['error', { allowedKeys: ['advanced-metadata-cache'] }]
        }
      },
      {
        files: ['demo-vault/_assets/CodeScriptToolkit/demoSetup.ts'],
        rules: {
          // `stage` is the bundled screenplay's own data, not a setting.
          'obsidian-dev-toolkit/note-settings-under-plugin-key': ['error', { allowedKeys: ['stage'] }]
        }
      }
    ];
  },
  editContext(context) {
    // The published contract sits at the repo root beside `api.d.ts`, so a consumer can copy it; lint it as source.
    context.sourceFiles.push('api-contract.ts');
  }
});
