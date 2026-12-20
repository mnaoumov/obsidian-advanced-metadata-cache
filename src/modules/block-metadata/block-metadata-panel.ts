/**
 * @file
 *
 * Renders a metadata fence in Reading view and Live Preview as a compact, foldable, read-only properties panel, in
 * place of the code block Obsidian would show. Source mode is untouched: Obsidian runs no code block processor there.
 *
 * The panel is folded by default, so a fence costs one line on a narrow screen, and comes back unfolded when the caller
 * says the user left it so (see `NoteFoldState` in `note-fold-state.ts`); its summary names the properties it
 * holds, or, for the properties the user chose in the settings, shows their values (see
 * {@link getBlockMetadataSummaryText}). Unfolded, each property is a row: a scalar is its text, a list is its members, and a string that is wholly one
 * link (a wikilink, a markdown link, a bare URL or an e-mail address, read the way Obsidian's Properties panel reads
 * them, see `block-metadata-links.ts`) is a link that opens like any other. Like `Frontmatter Markdown Links` does for
 * note properties, an embed is a link to its target, and a string holding several links shows each as its own link with
 * the text between them as text. A string that is wholly one date
 * (`YYYY-MM-DD`) gets the button the Properties panel gives a `date` property while the core Daily notes plugin is on,
 * which opens that day's daily note, creating it if it is missing. Anything else (a mapping, a list inside a list) is
 * shown as JSON. A fence whose YAML does not read as a mapping shows the error instead, the same one the API
 * reports.
 */

import type { App } from 'obsidian';

import { appendCodeBlock } from '@mnaoumov/obsidian-lib/html-element';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import {
  castTo,
  extractDefaultExportInterop
} from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { InternalPluginName } from '@obsidian-typings/obsidian-public-latest/implementations';
import {
  getLinkpath,
  Keymap,
  moment as moment_,
  setIcon,
  setTooltip
} from 'obsidian';

import type { BlockMetadataLink } from './block-metadata-links.ts';

import { isMatchingNamePattern } from '../../name-patterns.ts';
import { parseBlockMetadataValueParts } from './block-metadata-links.ts';
import { parseBlockMetadataProperties } from './block-metadata-parser.ts';

/**
 * The class of the panel's root element, and the prefix of every class inside it.
 */
export const BLOCK_METADATA_PANEL_CLASS = 'advanced-metadata-cache-block-metadata';

const moment = extractDefaultExportInterop(moment_);

const SUMMARY_SEPARATOR = ' · ';

/**
 * The format of a value that gets the daily note button, the one the Properties panel stores a `date` property in.
 */
const DAILY_NOTE_DATE_FORMAT = 'YYYY-MM-DD';

/**
 * What {@link renderBlockMetadataPanel} renders.
 */
export interface RenderBlockMetadataPanelParams {
  /**
   * The Obsidian app, which opens a clicked link.
   */
  readonly app: App;

  /**
   * The element Obsidian handed the code block processor.
   */
  readonly el: HTMLElement;

  /**
   * Whether the panel starts unfolded, because the user left it so.
   */
  readonly isOpen?: boolean;

  /**
   * Called each time the panel is folded or unfolded, with whether it is now unfolded.
   */
  readonly onOpenChange?: (isOpen: boolean) => void;

  /**
   * The fence's content, as Obsidian handed it to the processor.
   */
  readonly source: string;

  /**
   * The path of the note holding the fence, which a link is resolved from.
   */
  readonly sourcePath: string;

  /**
   * The properties whose values the folded line shows: exact names or `*` patterns, the
   * `blockMetadataSummaryPropertyNames` setting.
   */
  readonly summaryPropertyNames: readonly string[];
}

/**
 * The text of a panel's folded line, for a fence that reads as a mapping.
 *
 * With no chosen property in the fence, it names every property (`Metadata: status, due`), or says the fence is empty.
 * Otherwise it shows each chosen property as its name and its value, in the order of the entries and in the fence's
 * order within one entry, joined by ` · `, then `+<n> more` for the properties it leaves out (`created 2020-05-01 ·
 * updated 2026-12-01 · +3 more`). A link shows its text, a list its members joined by `, `, and a mapping or a nested
 * list its JSON. A chosen property with an empty value (`null`, or an empty list) is left out and counted.
 *
 * @param properties - The fence's properties.
 * @param summaryPropertyNames - The chosen properties: exact names or `*` patterns.
 * @returns The line.
 */
export function getBlockMetadataSummaryText(properties: Readonly<Record<string, unknown>>, summaryPropertyNames: readonly string[]): string {
  const names = Object.keys(properties);
  const shownNames = new Set<string>();
  const parts: string[] = [];

  for (const pattern of summaryPropertyNames) {
    for (const name of names) {
      if (shownNames.has(name) || !isMatchingNamePattern(pattern, name)) {
        continue;
      }

      const valueText = getSummaryValueText(properties[name]);
      if (valueText === '') {
        continue;
      }

      shownNames.add(name);
      parts.push(`${name} ${valueText}`);
    }
  }

  if (parts.length === 0) {
    return names.length === 0 ? 'Metadata: empty' : `Metadata: ${names.join(', ')}`;
  }

  const hiddenCount = names.length - shownNames.size;
  if (hiddenCount > 0) {
    parts.push(`+${String(hiddenCount)} more`);
  }

  return parts.join(SUMMARY_SEPARATOR);
}

/**
 * Renders a metadata fence as a properties panel.
 *
 * @param params - The fence and where to render it.
 */
export function renderBlockMetadataPanel(params: RenderBlockMetadataPanelParams): void {
  const { el } = params;
  el.empty();

  const { error, properties } = parseBlockMetadataProperties(params.source);
  const detailsEl = el.createEl('details', { cls: BLOCK_METADATA_PANEL_CLASS });
  detailsEl.open = params.isOpen ?? false;
  // The `toggle` that setting the initial state queues reports that same state again, which is harmless.
  detailsEl.addEventListener('toggle', () => {
    params.onOpenChange?.(detailsEl.open);
  });
  const summaryEl = detailsEl.createEl('summary', { cls: `${BLOCK_METADATA_PANEL_CLASS}-summary` });
  keepFocusOnPress(summaryEl);

  if (properties === null) {
    detailsEl.addClass(`${BLOCK_METADATA_PANEL_CLASS}-invalid`);
    summaryEl.setText('Metadata: invalid');
    detailsEl.createDiv({ cls: `${BLOCK_METADATA_PANEL_CLASS}-error`, text: ensureNonNullable(error) });
    return;
  }

  summaryEl.setText(getBlockMetadataSummaryText(properties, params.summaryPropertyNames));

  for (const [name, value] of Object.entries(properties)) {
    const rowEl = detailsEl.createDiv({ cls: `${BLOCK_METADATA_PANEL_CLASS}-property` });
    rowEl.dataset['property'] = name;
    rowEl.createSpan({ cls: `${BLOCK_METADATA_PANEL_CLASS}-key`, text: name });
    const valueEl = rowEl.createSpan({ cls: `${BLOCK_METADATA_PANEL_CLASS}-value` });
    renderValue(params, valueEl, value);
  }
}

function getSummaryScalarText(value: unknown): string {
  if (value === null) {
    return '';
  }

  if (typeof value === 'string') {
    return parseBlockMetadataValueParts(value)?.map((part) => (typeof part === 'string' ? part : part.text)).join('') ?? value;
  }

  // A parsed fence holds JSON values only, whose text is never `undefined`.
  return ensureNonNullable(JSON.stringify(value));
}

function getSummaryValueText(value: unknown): string {
  return Array.isArray(value)
    ? value.map((item) => getSummaryScalarText(item)).filter((text) => text !== '').join(', ')
    : getSummaryScalarText(value);
}

/**
 * Whether a string value is wholly one valid date, which the Properties panel would show as a `date` property. A date
 * with a time is not: the Properties panel gives a `datetime` property no daily note button either.
 *
 * @param value - The value.
 * @returns Whether it is a date.
 */
function isDailyNoteDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && moment(value, DAILY_NOTE_DATE_FORMAT, true).isValid();
}

/**
 * Stops a press on the summary from moving focus to it. A `<summary>` is focusable, so a press on it takes focus away
 * from the Live Preview editor around the panel, and on a phone the on-screen keyboard closes with it. Cancelling the
 * `mousedown` keeps focus where it was; the `click` that follows still folds and unfolds the panel.
 *
 * @param summaryEl - The panel's summary.
 */
function keepFocusOnPress(summaryEl: HTMLElement): void {
  summaryEl.addEventListener('mousedown', (mouseEvent) => {
    mouseEvent.preventDefault();
  });
}

function renderDate(params: RenderBlockMetadataPanelParams, parentEl: HTMLElement, value: string): void {
  parentEl.appendText(value);

  // The Properties panel shows the button only while the core plugin is on, and reads the plugin again on each click.
  if (!params.app.internalPlugins.getEnabledPluginById(InternalPluginName.DailyNotes)) {
    return;
  }

  const buttonEl = parentEl.createSpan({ cls: ['clickable-icon', `${BLOCK_METADATA_PANEL_CLASS}-daily-note`] });
  setIcon(buttonEl, 'lucide-link');
  setTooltip(buttonEl, 'Open daily note');
  buttonEl.addEventListener('click', (clickEvent) => {
    // As for a link: Reading view and Live Preview must not act on the click as well.
    clickEvent.preventDefault();
    clickEvent.stopPropagation();
    invokeAsyncSafely(async () => {
      const dailyNotesPlugin = params.app.internalPlugins.getEnabledPluginById(InternalPluginName.DailyNotes);
      if (!dailyNotesPlugin) {
        return;
      }

      // Like the Properties panel: the note of that day, created from the plugin's template when it is missing.
      // `obsidian-typings` declares the parameter as the `moment` function itself; Obsidian calls `format` on it.
      const date = castTo<Parameters<typeof dailyNotesPlugin.getDailyNote>[0]>(moment(value, DAILY_NOTE_DATE_FORMAT, true));
      const dailyNote = await dailyNotesPlugin.getDailyNote(date);
      if (!dailyNote) {
        return;
      }

      await params.app.workspace.getLeaf(Keymap.isModEvent(clickEvent)).openFile(dailyNote);
    });
  });
}

function renderExternalLink(parentEl: HTMLElement, link: BlockMetadataLink): void {
  const linkEl = parentEl.createEl('a', {
    attr: { 'data-href': link.href, 'rel': 'noopener nofollow', 'target': '_blank' },
    cls: 'external-link',
    href: link.href,
    text: link.text
  });

  linkEl.addEventListener('click', (clickEvent) => {
    // Reading view has its own handler for `a.external-link`; stopping here keeps the link from opening twice.
    clickEvent.preventDefault();
    clickEvent.stopPropagation();
    // The Properties panel opens an external link exactly this way.
    window.open(link.href, '_blank');
  });
}

function renderInternalLink(params: RenderBlockMetadataPanelParams, parentEl: HTMLElement, link: BlockMetadataLink): void {
  const linkEl = parentEl.createEl('a', {
    attr: { 'data-href': link.href },
    cls: 'internal-link',
    href: link.href,
    text: link.text
  });
  linkEl.toggleClass('is-unresolved', params.app.metadataCache.getFirstLinkpathDest(getLinkpath(link.href), params.sourcePath) === null);

  linkEl.addEventListener('click', (clickEvent) => {
    // Obsidian's own link handlers differ between Reading view and Live Preview; this one opens the link in both.
    clickEvent.preventDefault();
    clickEvent.stopPropagation();
    invokeAsyncSafely(async () => {
      await params.app.workspace.openLinkText(link.href, params.sourcePath, Keymap.isModEvent(clickEvent));
    });
  });
}

function renderScalar(params: RenderBlockMetadataPanelParams, parentEl: HTMLElement, value: unknown): void {
  if (value === null) {
    return;
  }

  if (typeof value === 'string') {
    const parts = parseBlockMetadataValueParts(value);
    if (parts) {
      for (const part of parts) {
        if (typeof part === 'string') {
          parentEl.appendText(part);
        } else if (part.kind === 'internal') {
          renderInternalLink(params, parentEl, part);
        } else {
          renderExternalLink(parentEl, part);
        }
      }
    } else if (isDailyNoteDate(value)) {
      renderDate(params, parentEl, value);
    } else {
      parentEl.appendText(value);
    }
    return;
  }

  if (typeof value === 'object') {
    // A parsed fence holds JSON values only, whose text is never `undefined`.
    appendCodeBlock(parentEl, ensureNonNullable(JSON.stringify(value)));
    return;
  }

  // What is left of a JSON value is a number or a boolean, whose JSON text is how YAML wrote it.
  parentEl.appendText(ensureNonNullable(JSON.stringify(value)));
}

function renderValue(params: RenderBlockMetadataPanelParams, valueEl: HTMLElement, value: unknown): void {
  if (!Array.isArray(value)) {
    renderScalar(params, valueEl, value);
    return;
  }

  valueEl.addClass(`${BLOCK_METADATA_PANEL_CLASS}-list`);
  for (const item of value) {
    renderScalar(params, valueEl.createSpan({ cls: `${BLOCK_METADATA_PANEL_CLASS}-list-item` }), item);
  }
}
