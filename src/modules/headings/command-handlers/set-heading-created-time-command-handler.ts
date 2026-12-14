import type {
  App,
  Editor,
  MarkdownFileInfo,
  TFile
} from 'obsidian';

import { EditorCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/editor-command-handler';
import { prompt } from '@mnaoumov/obsidian-lib/modals/prompt';

import type { HeadingTimesIndex } from '../heading-times-index.ts';

import {
  formatAnchorTime,
  HEADING_ANCHORS_HEADINGS_KEY,
  HEADING_ANCHORS_PROPERTY_NAME,
  readAnchoredCreatedTimes
} from '../heading-anchors.ts';
import {
  findHeadingIndexAtLine,
  formatCreatedTime,
  getCreatedTimeFormatsDescription,
  parseCreatedTime
} from '../heading-created-time.ts';
import { canSetCreatedTime } from '../heading-times-index.ts';

/**
 * What the command asks the user, so a test can answer without a modal.
 */
export interface CreatedTimePromptParams {
  readonly app: App;
  readonly defaultValue: string;
  readonly headingText: string;
  readonly placeholder: string;
  readonly validate: (value: string) => null | string;
}

/**
 * What {@link validateCreatedTime} checks.
 */
export interface ValidateCreatedTimeParams {
  /**
   * The heading's recorded created time.
   */
  readonly created: null | number;

  /**
   * The custom `moment` format accepted besides the built-in forms; empty for none.
   */
  readonly format?: string;

  /**
   * The current time.
   */
  readonly now: number;

  /**
   * What was typed.
   */
  readonly text: string;
}

interface HeadingAtCursor {
  readonly created: null | number;
  readonly file: TFile;
  readonly headingIndex: number;
  readonly id: string;
  readonly path: string;
  readonly text: string;
}

interface SetHeadingCreatedTimeCommandHandlerConstructorParams {
  readonly app: App;
  readonly getCreatedTimeFormat?: () => string;
  readonly headingTimesIndex: HeadingTimesIndex;
  readonly promptCreatedTime?: (params: CreatedTimePromptParams) => Promise<null | string>;
  readonly requestSave: () => void;
}

/**
 * `Set created time of the heading at the cursor`: fills or moves earlier the created time of the heading whose section
 * holds the cursor, in the plugin data. The note is written only when its properties already carry a `created` time
 * for that heading (an opted-in anchored note): that written time wins over the plugin data at every parse, so it is
 * updated too, or the next parse would put the old time back.
 *
 * Available only while the note is tracked and the cursor is under a heading. The time can only be filled or moved
 * earlier, because every synchronize keeps the minimum `created` across devices.
 */
export class SetHeadingCreatedTimeCommandHandler extends EditorCommandHandler {
  private readonly app: App;
  private readonly getCreatedTimeFormat: () => string;
  private readonly headingTimesIndex: HeadingTimesIndex;
  private readonly promptCreatedTime: (params: CreatedTimePromptParams) => Promise<null | string>;
  private readonly requestSave: () => void;

  public constructor(params: SetHeadingCreatedTimeCommandHandlerConstructorParams) {
    super({
      icon: 'lucide-calendar-clock',
      id: 'set-heading-created-time',
      name: 'Set created time of the heading at the cursor'
    });
    this.app = params.app;
    this.getCreatedTimeFormat = params.getCreatedTimeFormat ?? ((): string => '');
    this.headingTimesIndex = params.headingTimesIndex;
    this.promptCreatedTime = params.promptCreatedTime ?? promptCreatedTimeInModal;
    this.requestSave = params.requestSave;
  }

  protected override canExecuteEditor(editor: Editor, context: MarkdownFileInfo): boolean {
    return this.findHeadingAtCursor(editor, context) !== null;
  }

  protected override async executeEditor(editor: Editor, context: MarkdownFileInfo): Promise<void> {
    const heading = this.findHeadingAtCursor(editor, context);

    if (!heading) {
      return;
    }

    const format = this.getCreatedTimeFormat().trim();
    const defaultValue = heading.created === null ? '' : formatCreatedTime(heading.created, format);
    const value = await this.promptCreatedTime({
      app: this.app,
      defaultValue,
      headingText: heading.text,
      placeholder: format || 'YYYY-MM-DD HH:mm',
      validate: (text) => validateCreatedTime({ created: heading.created, format, now: Date.now(), text })
    });

    // The prefill is to the minute (or to what the custom format shows), so accepting it as it stands must not move the
    // time by what it leaves out.
    if (value === null || (heading.created !== null && value.trim() === defaultValue)) {
      return;
    }

    const time = parseCreatedTime(value, format);

    if ((time === null) || (this.headingTimesIndex.setCreated({ headingIndex: heading.headingIndex, path: heading.path, time }) !== 'set')) {
      return;
    }

    this.requestSave();
    await this.updateWrittenCreatedTime(heading, time);
  }

  private findHeadingAtCursor(editor: Editor, context: MarkdownFileInfo): HeadingAtCursor | null {
    const file = context.file;

    if (!file) {
      return null;
    }

    const path = file.path;

    const headings = this.headingTimesIndex.get(path)?.headings ?? [];
    const headingIndex = findHeadingIndexAtLine(headings, editor.getCursor().line);
    const heading = headingIndex === null ? undefined : headings[headingIndex];

    return headingIndex === null || !heading ? null : { created: heading.created, file, headingIndex, id: heading.id, path, text: heading.text };
  }

  private async updateWrittenCreatedTime(heading: HeadingAtCursor, time: number): Promise<void> {
    const frontmatter = this.app.metadataCache.getFileCache(heading.file)?.frontmatter;

    if (!readAnchoredCreatedTimes(frontmatter).has(heading.id)) {
      return;
    }

    await this.app.fileManager.processFrontMatter(heading.file, (properties: Record<string, unknown>) => {
      const entry = getRecord(getRecord(getRecord(properties[HEADING_ANCHORS_PROPERTY_NAME])?.[HEADING_ANCHORS_HEADINGS_KEY])?.[heading.id]);
      if (entry) {
        entry['created'] = formatAnchorTime(time);
      }
    });
  }
}

/**
 * Checks a typed created time.
 *
 * @param params - What to check.
 * @returns The reason it cannot be set, or `null` when it can.
 */
export function validateCreatedTime(params: ValidateCreatedTimeParams): null | string {
  const { created, format = '', now, text } = params;
  const time = parseCreatedTime(text, format);

  if (time === null) {
    return getCreatedTimeFormatsDescription(format);
  }

  if (time > now) {
    return 'The created time cannot be in the future.';
  }

  if (created !== null && !canSetCreatedTime(created, time)) {
    return `The created time can only be moved earlier than ${formatCreatedTime(created, format)}: a later time would be undone by the next sync.`;
  }

  return null;
}

function getRecord(value: unknown): null | Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

async function promptCreatedTimeInModal(params: CreatedTimePromptParams): Promise<null | string> {
  return await prompt({
    app: params.app,
    defaultValue: params.defaultValue,
    placeholder: params.placeholder,
    title: `Created time of "${params.headingText}"`,
    valueValidator: params.validate
  });
}
