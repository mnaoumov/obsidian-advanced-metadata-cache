import { SyntaxHighlightingComponent } from '@mnaoumov/obsidian-lib/components/syntax-highlighting-component';

import { BLOCK_METADATA_LANGUAGE } from './block-metadata-parser.ts';

/**
 * The CodeMirror 5 mode the editor highlights a metadata fence as: its body is YAML, read with `parseYaml`.
 */
export const BLOCK_METADATA_EDITOR_MODE = 'yaml';

/**
 * Highlights the `advanced-metadata-cache` fence as YAML in Source mode and in Live Preview while the cursor is inside
 * it, for as long as the `Block metadata` module is on.
 *
 * No Prism grammar is registered: in Reading view and Live Preview the fence is replaced by the properties panel, which
 * shows the parsed values or the parse error, never the raw YAML, so Prism never sees it.
 */
export class BlockMetadataSyntaxHighlightingComponent extends SyntaxHighlightingComponent {
  public override async onloadAsync(): Promise<void> {
    await super.onloadAsync();
    await this.registerCodeBlockLanguage({
      editorMode: BLOCK_METADATA_EDITOR_MODE,
      language: BLOCK_METADATA_LANGUAGE
    });
  }
}
