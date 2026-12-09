import type {
  Extension,
  StateField
} from '@codemirror/state';
import type {
  DecorationSet,
  EditorView,
  PluginValue,
  ViewUpdate
} from '@codemirror/view';
import type { ReconfigurableEditorExtensionComponent } from '@mnaoumov/obsidian-lib/components/reconfigurable-editor-extension-component';
import type {
  App,
  MarkdownFileInfo,
  MarkdownPostProcessorContext
} from 'obsidian';

import { RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  WidgetType
} from '@codemirror/view';
import { createLivePreviewOnlyExtension } from '@mnaoumov/obsidian-lib/codemirror/editor-mode-extension';
import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { isMarkdownFile } from '@mnaoumov/obsidian-lib/file-system';
import { rerenderPreviews } from '@mnaoumov/obsidian-lib/markdown-view';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import {
  castTo,
  extractDefaultExportInterop
} from '@mnaoumov/typescript-lib/object-utils';
import {
  editorInfoField,
  moment as moment_
} from 'obsidian';

import type { HeadingTimes } from '../../plugin-api.ts';
import type {
  HeadingTimeFormatter,
  HeadingTimesLineTarget
} from './heading-times-display.ts';
import type { HeadingTimesIndex } from './heading-times-index.ts';

import { isPluginDataPath } from '../../persistence/storage-paths.ts';
import {
  createHeadingTimesLineEl,
  findHeadingLine,
  findHeadingTimes,
  getHeadingTimesLineTarget,
  HEADING_TIMES_LINE_CLASS,
  parseAtxHeadingText,
  updateHeadingTimesLineEl
} from './heading-times-display.ts';

const moment = extractDefaultExportInterop(moment_);

// Obsidian.d.ts reaches @codemirror/state through its CommonJS declarations and this module through the ES ones, and
// StateField has private members, so the two declarations of one runtime class do not type-check against each other.
const editorInfoStateField = castTo<StateField<MarkdownFileInfo>>(editorInfoField);

/**
 * How often the lines on screen are brought up to date: a new stamp, a time synced from another device, and the
 * relative wording, which moves on with the clock.
 */
export const HEADING_TIMES_DISPLAY_REFRESH_INTERVAL_IN_MILLISECONDS = 2000;

/**
 * Formats a time with Obsidian's `moment`, which follows the language the user chose.
 */
export const MOMENT_HEADING_TIME_FORMATTER: HeadingTimeFormatter = {
  formatAbsolute: (time) => moment(time).format('LLL'),
  formatRelative: (time) => moment(time).fromNow()
};

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

interface HeadingTimesDisplayComponentConstructorParams {
  readonly app: App;
  readonly headingTimesIndex: HeadingTimesIndex;
  readonly reconfigurableEditorExtensionComponent: ReconfigurableEditorExtensionComponent;
}

class HeadingTimesWidget extends WidgetType {
  public constructor(private readonly component: HeadingTimesDisplayComponent, private readonly target: HeadingTimesLineTarget) {
    super();
  }

  public override eq(other: HeadingTimesWidget): boolean {
    return other.target.path === this.target.path && other.target.headingText === this.target.headingText
      && other.target.line === this.target.line;
  }

  public override ignoreEvent(): boolean {
    // A press on the line folds it; it never moves the cursor.
    return true;
  }

  public override toDOM(view: EditorView): HTMLElement {
    return this.component.createLineEl(view.dom.ownerDocument, this.target);
  }
}

/**
 * Shows the `headings` module's recorded times next to each heading, in Reading view and Live Preview, as a folded,
 * read-only line. Nothing is written into the note.
 *
 * A module of its own (`heading-times-display`), on while both the `headings` module and its `Show heading times`
 * setting are on, so its whole footprint goes with this component:
 *
 * - Reading view: the plugin registers one post processor for its whole life, which calls
 *   {@link processReadingView} on the loaded component and does nothing while there is none. Switching on or off
 *   renders the open Reading views again.
 * - Live Preview: a `ViewPlugin` put into the plugin's reconfigurable editor extension on load and taken out again on
 *   unload. Source mode shows nothing.
 *
 * The lines are found in the DOM, never kept in a list: Reading view detaches the sections scrolled out of sight and
 * attaches them again without rendering, so a list would hold lines that come back. Every line on screen is refreshed
 * on an interval, rewriting only what changed, so a new stamp, a time synced from another device and the relative
 * wording stay current without an event from the index.
 */
export class HeadingTimesDisplayComponent extends ComponentEx {
  private readonly app: App;
  private readonly headingTimesIndex: HeadingTimesIndex;
  private readonly reconfigurableEditorExtensionComponent: ReconfigurableEditorExtensionComponent;

  public constructor(params: HeadingTimesDisplayComponentConstructorParams) {
    super();
    this.app = params.app;
    this.headingTimesIndex = params.headingTimesIndex;
    this.reconfigurableEditorExtensionComponent = params.reconfigurableEditorExtensionComponent;
  }

  /**
   * Creates a line for a heading and fills it.
   *
   * @param doc - The document of the window it is shown in.
   * @param target - The heading.
   * @returns The line's root element.
   */
  public createLineEl(doc: Document, target: HeadingTimesLineTarget): HTMLElement {
    const lineEl = createHeadingTimesLineEl({ doc, ...target });
    this.updateLineEl(lineEl, new Map());
    return lineEl;
  }

  /**
   * Whether a path is a note whose headings get a line.
   *
   * @param path - The vault-relative path.
   * @returns `true` for a Markdown note other than the plugin's own data.
   */
  public isShownNotePath(path: string): boolean {
    const file = this.app.vault.getFileByPath(path);
    return !!file && isMarkdownFile(file) && !isPluginDataPath(path);
  }

  public override onload(): void {
    super.onload();
    this.reconfigurableEditorExtensionComponent.reconfigure(createHeadingTimesEditorExtension(this));
    this.registerInterval(window.setInterval(() => {
      this.refresh();
    }, HEADING_TIMES_DISPLAY_REFRESH_INTERVAL_IN_MILLISECONDS));
    this.rerenderReadingViews();
  }

  public override onunload(): void {
    this.reconfigurableEditorExtensionComponent.reconfigure([]);
    for (const lineEl of this.getLineEls()) {
      lineEl.remove();
    }
    // Reading view keeps the sections scrolled out of sight detached, out of reach of the loop above.
    this.rerenderReadingViews();
    super.onunload();
  }

  /**
   * Adds a line to each heading of a section Obsidian has just rendered in Reading view.
   *
   * @param el - The section's element.
   * @param context - Where it comes from.
   */
  public processReadingView(el: HTMLElement, context: MarkdownPostProcessorContext): void {
    if (!this._loaded || !this.isShownNotePath(context.sourcePath)) {
      return;
    }

    const headingEls = [...el.querySelectorAll<HTMLElement>(HEADING_SELECTOR)];
    if (headingEls.length === 0) {
      return;
    }

    const sectionInfo = context.getSectionInfo(el);
    if (!sectionInfo) {
      // An embed or an export: not a heading of the note on screen.
      return;
    }

    const noteLines = sectionInfo.text.split('\n');
    for (const headingEl of headingEls) {
      const headingText = headingEl.dataset['heading'] ?? headingEl.textContent;
      const line = findHeadingLine({ headingText, lineEnd: sectionInfo.lineEnd, lineStart: sectionInfo.lineStart, noteLines });
      headingEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}`)?.remove();
      headingEl.append(this.createLineEl(headingEl.doc, { headingText, line, path: context.sourcePath }));
    }
  }

  /**
   * Lists the lines in every Markdown view, in every window, Reading view and Live Preview alike.
   *
   * @returns The lines' root elements.
   */
  private getLineEls(): HTMLElement[] {
    return this.app.workspace.getLeavesOfType('markdown').flatMap((leaf) =>
      [...leaf.view.containerEl.querySelectorAll<HTMLElement>(`.${HEADING_TIMES_LINE_CLASS}`)]
    );
  }

  private refresh(): void {
    const headingTimesByPath = new Map<string, HeadingTimes[]>();
    for (const lineEl of this.getLineEls()) {
      this.updateLineEl(lineEl, headingTimesByPath);
    }
  }

  private rerenderReadingViews(): void {
    invokeAsyncSafely(async () => {
      await rerenderPreviews({ app: this.app });
    });
  }

  private updateLineEl(lineEl: HTMLElement, headingTimesByPath: Map<string, HeadingTimes[]>): void {
    const { headingText, line, path } = getHeadingTimesLineTarget(lineEl);
    let headingTimes = headingTimesByPath.get(path);
    if (!headingTimes) {
      const file = this.app.vault.getFileByPath(path);
      headingTimes = file ? this.headingTimesIndex.getHeadingTimes(file) : [];
      headingTimesByPath.set(path, headingTimes);
    }

    updateHeadingTimesLineEl(lineEl, findHeadingTimes(headingTimes, headingText, line), MOMENT_HEADING_TIME_FORMATTER);
  }
}

/**
 * Builds the Live Preview half: a widget at the end of each ATX heading line in sight, in Live Preview only.
 *
 * @param component - The component that fills the lines.
 * @returns The editor extension.
 */
function createHeadingTimesEditorExtension(component: HeadingTimesDisplayComponent): Extension {
  function buildDecorations(view: EditorView): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    const path = view.state.field(editorInfoStateField, false)?.file?.path;
    if (path === undefined || !component.isShownNotePath(path)) {
      return builder.finish();
    }

    for (const { from, to } of view.visibleRanges) {
      let position = from;
      while (position <= to) {
        const line = view.state.doc.lineAt(position);
        const headingText = parseAtxHeadingText(line.text);
        if (headingText !== null) {
          builder.add(
            line.to,
            line.to,
            Decoration.widget({ side: 1, widget: new HeadingTimesWidget(component, { headingText, line: line.number - 1, path }) })
          );
        }
        position = line.to + 1;
      }
    }

    return builder.finish();
  }

  class HeadingTimesDecorations implements PluginValue {
    public decorations: DecorationSet;

    public constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    public update(viewUpdate: ViewUpdate): void {
      if (viewUpdate.docChanged || viewUpdate.viewportChanged) {
        this.decorations = buildDecorations(viewUpdate.view);
      }
    }
  }

  const viewPlugin = ViewPlugin.fromClass(HeadingTimesDecorations, {
    decorations: (value) => value.decorations
  });
  // Source mode shows the note as written: the line is a Live Preview and Reading view affair.
  return createLivePreviewOnlyExtension(viewPlugin);
}
