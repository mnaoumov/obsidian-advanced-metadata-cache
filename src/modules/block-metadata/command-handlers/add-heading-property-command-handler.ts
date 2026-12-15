import type {
  Editor,
  MarkdownFileInfo
} from 'obsidian';

import { EditorCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/editor-command-handler';

import type { HeadingPropertySuggest } from '../heading-property-suggest.ts';
import type { AddHeadingPropertyPlan } from '../heading-property.ts';

import { planAddHeadingProperty } from '../heading-property.ts';

/**
 * `Add heading property`: adds a property to the metadata fence of the heading whose section holds the cursor, creating
 * the fence right under the heading when it has none, and puts the cursor on the new property's line with the name
 * suggestions open.
 *
 * Works wherever an editor does, Source mode and Live Preview: Live Preview shows the fence as source while the cursor
 * is inside it. Available only while the cursor is under a heading.
 */
export class AddHeadingPropertyCommandHandler extends EditorCommandHandler {
  private readonly headingPropertySuggest: HeadingPropertySuggest;

  public constructor(headingPropertySuggest: HeadingPropertySuggest) {
    super({
      icon: 'lucide-list-plus',
      id: 'add-heading-property',
      name: 'Add heading property'
    });
    this.headingPropertySuggest = headingPropertySuggest;
  }

  protected override canExecuteEditor(editor: Editor): boolean {
    return plan(editor) !== null;
  }

  protected override executeEditor(editor: Editor, context: MarkdownFileInfo): void {
    const headingPropertyPlan = plan(editor);
    if (!headingPropertyPlan) {
      return;
    }

    if (headingPropertyPlan.insertion) {
      editor.replaceRange(headingPropertyPlan.insertion.text, headingPropertyPlan.insertion.position);
    }

    editor.setCursor(headingPropertyPlan.cursor);
    this.headingPropertySuggest.openForName({ editor, file: context.file, indent: headingPropertyPlan.indent });
  }
}

function plan(editor: Editor): AddHeadingPropertyPlan | null {
  return planAddHeadingProperty(editor.getValue().split('\n'), editor.getCursor().line);
}
