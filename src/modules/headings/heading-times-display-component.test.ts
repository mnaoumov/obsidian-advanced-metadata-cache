import type { Extension } from '@codemirror/state';
import type { ViewPlugin } from '@codemirror/view';
import type { ReconfigurableEditorExtensionComponent } from '@mnaoumov/obsidian-lib/components/reconfigurable-editor-extension-component';
import type {
  App as AppOriginal,
  MarkdownPostProcessorContext,
  MarkdownSectionInformation
} from 'obsidian';

import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { editorInfoField } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { HeadingTimes } from '../../plugin-api.ts';
import type { HeadingTimesIndex } from './heading-times-index.ts';

import { HEADING_TIMES_LINE_CLASS } from './heading-times-display.ts';

interface TestDecoration {
  readonly spec: TestWidgetSpec;
}

interface TestDecorationCursor {
  readonly value: null | TestDecoration;
}

interface TestDecorationSet {
  readonly iter: () => TestDecorationCursor;
}

interface TestDecorationsValue {
  readonly decorations: TestDecorationSet;
}

interface TestEditorFile {
  readonly path: string;
}

interface TestEditorInfo {
  readonly file: null | TestEditorFile;
}

interface TestEditorInfoField {
  readonly init: (create: () => unknown) => Extension;
}

interface TestWidget {
  readonly ignoreEvent: () => boolean;
}

interface TestWidgetSpec {
  readonly widget: TestWidget;
}

const hoisted = vi.hoisted(() => ({
  rerenderPreviews: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('@mnaoumov/obsidian-lib/markdown-view', () => ({
  rerenderPreviews: hoisted.rerenderPreviews
}));

// The Live Preview scoping is the library's, tested there; here the editor always counts as Live Preview.
vi.mock('@mnaoumov/obsidian-lib/codemirror/editor-mode-extension', () => ({
  createLivePreviewOnlyExtension: (extension: unknown): unknown => extension
}));

// The mock's field is built on the CommonJS copy of `@codemirror/state`, which an editor built here does not know.
vi.mock('obsidian', async (importOriginal) => {
  const { StateField } = await import('@codemirror/state');
  return {
    ...(await importOriginal<object>()),
    editorInfoField: StateField.define<TestEditorInfo>({
      create: () => ({ file: null }),
      update: (value) => value
    })
  };
});

/* eslint-disable import-x/first -- vi.mock must precede imports. */
import {
  HEADING_TIMES_DISPLAY_REFRESH_INTERVAL_IN_MILLISECONDS,
  HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY,
  HeadingTimesDisplayComponent
} from './heading-times-display-component.ts';
/* eslint-enable import-x/first -- End of the mocked imports. */

const NOW = Date.UTC(2026, 11, 8, 12);
const HOUR_IN_MILLISECONDS = 3_600_000;

describe('HeadingTimesDisplayComponent', () => {
  let app: App;
  let component: HeadingTimesDisplayComponent;
  let containerEl: HTMLElement;
  let headingTimes: HeadingTimes[];
  let reconfigure: ReturnType<typeof vi.fn<(extension: Extension) => void>>;
  let views: EditorView[];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
    app = App.createConfigured__();
    app.vault.createSync__('Note.md', '# One\n\n## Two\n');
    app.vault.createSync__('Other.txt', 'text');
    headingTimes = [
      { created: null, heading: 'One', level: 1, line: 0, modified: NOW - HOUR_IN_MILLISECONDS, seen: null },
      { created: NOW, heading: 'Two', level: 2, line: 2, modified: NOW, seen: NOW }
    ];
    containerEl = document.body.createDiv();
    views = [];
    vi.spyOn(app.workspace, 'getLeavesOfType').mockReturnValue([castTo<never>({ view: { containerEl } })]);
    reconfigure = vi.fn<(extension: Extension) => void>();
    component = new HeadingTimesDisplayComponent({
      app: castTo<AppOriginal>(app),
      headingTimesIndex: strictProxy<HeadingTimesIndex>({
        getHeadingTimes: () => headingTimes
      }),
      reconfigurableEditorExtensionComponent: strictProxy<ReconfigurableEditorExtensionComponent>({ reconfigure })
    });
  });

  afterEach(() => {
    for (const view of views) {
      view.destroy();
    }
    containerEl.remove();
    component.unload();
    vi.useRealTimers();
  });

  describe('fold state', () => {
    function context(): MarkdownPostProcessorContext {
      return createContext('Note.md', { lineEnd: 0, lineStart: 0, text: '# One\n\n## Two\n' });
    }

    function setOpen(sectionEl: HTMLElement, isOpen: boolean): void {
      const detailsEl = sectionEl.querySelector('details');
      if (!detailsEl) {
        throw new Error('No line.');
      }
      detailsEl.open = isOpen;
      detailsEl.dispatchEvent(new Event('toggle'));
    }

    function isOpenIn(sectionEl: HTMLElement): boolean | null {
      return sectionEl.querySelector('details')?.open ?? null;
    }

    it('should bring an unfolded line back unfolded when rendered again, also by a new instance after a restart', () => {
      component.load();
      const sectionEl = renderSection('# One', 'One');
      component.processReadingView(sectionEl, context());
      expect(isOpenIn(sectionEl)).toBe(false);

      setOpen(sectionEl, true);
      component.processReadingView(sectionEl, context());
      expect(isOpenIn(sectionEl)).toBe(true);
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toEqual({ 'Note.md': ['One'] });

      component.unload();
      const restarted = new HeadingTimesDisplayComponent({
        app: castTo<AppOriginal>(app),
        headingTimesIndex: strictProxy<HeadingTimesIndex>({ getHeadingTimes: () => headingTimes }),
        reconfigurableEditorExtensionComponent: strictProxy<ReconfigurableEditorExtensionComponent>({ reconfigure })
      });
      restarted.load();
      const renderedAgainEl = renderSection('# One', 'One');
      restarted.processReadingView(renderedAgainEl, context());
      expect(isOpenIn(renderedAgainEl)).toBe(true);

      setOpen(renderedAgainEl, false);
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toBeNull();
      restarted.unload();
    });

    it('should carry the state on a rename and drop it on a delete', async () => {
      component.load();
      const sectionEl = renderSection('# One', 'One');
      component.processReadingView(sectionEl, context());
      setOpen(sectionEl, true);

      const file = app.vault.getFileByPath('Note.md');
      if (!file) {
        throw new Error('No note.');
      }
      await app.vault.rename(file, 'Moved.md');
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toEqual({ 'Moved.md': ['One'] });

      await app.vault.delete(file);
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toBeNull();
    });

    it('should prune the state of notes that no longer exist once the layout is ready', () => {
      app.saveLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY, { 'Gone.md': ['One'], 'Note.md': ['Two'] });
      const pruned = new HeadingTimesDisplayComponent({
        app: castTo<AppOriginal>(app),
        headingTimesIndex: strictProxy<HeadingTimesIndex>({ getHeadingTimes: () => headingTimes }),
        reconfigurableEditorExtensionComponent: strictProxy<ReconfigurableEditorExtensionComponent>({ reconfigure })
      });
      const unloadedFirst = new HeadingTimesDisplayComponent({
        app: castTo<AppOriginal>(app),
        headingTimesIndex: strictProxy<HeadingTimesIndex>({ getHeadingTimes: () => headingTimes }),
        reconfigurableEditorExtensionComponent: strictProxy<ReconfigurableEditorExtensionComponent>({ reconfigure })
      });
      unloadedFirst.load();
      unloadedFirst.unload();
      pruned.load();
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toEqual({ 'Gone.md': ['One'], 'Note.md': ['Two'] });

      app.workspace.setLayoutReady__();
      expect(app.loadLocalStorage(HEADING_TIMES_FOLD_STATE_LOCAL_STORAGE_KEY)).toEqual({ 'Note.md': ['Two'] });
      pruned.unload();
    });
  });

  describe('Reading view', () => {
    it('should add a folded line to each heading of a rendered section', () => {
      component.load();
      const sectionEl = renderSection('## Two', 'Two');

      component.processReadingView(sectionEl, createContext('Note.md', { lineEnd: 2, lineStart: 2, text: '# One\n\n## Two\n' }));

      expect(getSummaries(sectionEl)).toEqual(['created a few seconds ago · modified a few seconds ago · seen a few seconds ago']);
      expect(sectionEl.querySelector<HTMLElement>(`.${HEADING_TIMES_LINE_CLASS}`)?.dataset['line']).toBe('2');
    });

    it('should replace the line of a heading rendered again in place', () => {
      component.load();
      const sectionEl = renderSection('# One', 'One');
      const context = createContext('Note.md', { lineEnd: 0, lineStart: 0, text: '# One\n\n## Two\n' });

      component.processReadingView(sectionEl, context);
      component.processReadingView(sectionEl, context);

      expect(getSummaries(sectionEl)).toEqual(['created unknown · modified an hour ago · seen unknown']);
    });

    it('should read the heading text from the element when it carries no data-heading', () => {
      component.load();
      const sectionEl = containerEl.createDiv();
      sectionEl.createEl('h2', { text: 'Two' });

      component.processReadingView(sectionEl, createContext('Note.md', { lineEnd: 2, lineStart: 2, text: '# One\n\n## Two\n' }));

      expect(getSummaries(sectionEl)).toHaveLength(1);
    });

    it('should add nothing while unloaded, outside a note, to a section with no heading, or to an embed', () => {
      const sectionEl = renderSection('# One', 'One');
      const context = createContext('Note.md', { lineEnd: 0, lineStart: 0, text: '# One\n' });
      component.processReadingView(sectionEl, context);

      component.load();
      component.processReadingView(sectionEl, createContext('Other.txt', { lineEnd: 0, lineStart: 0, text: '# One\n' }));
      component.processReadingView(sectionEl, createContext('Missing.md', { lineEnd: 0, lineStart: 0, text: '# One\n' }));
      component.processReadingView(containerEl.createDiv({ text: 'Plain' }), context);
      component.processReadingView(sectionEl, createContext('Note.md', null));

      expect(getSummaries(sectionEl)).toEqual([]);
    });

    it('should render the open Reading views again when switched on and off, and remove its lines when off', () => {
      component.load();
      expect(hoisted.rerenderPreviews).toHaveBeenCalledTimes(1);
      const sectionEl = renderSection('# One', 'One');
      component.processReadingView(sectionEl, createContext('Note.md', { lineEnd: 0, lineStart: 0, text: '# One\n' }));

      component.unload();

      expect(hoisted.rerenderPreviews).toHaveBeenCalledTimes(2);
      expect(reconfigure).toHaveBeenLastCalledWith([]);
      expect(getSummaries(sectionEl)).toEqual([]);
    });

    it('should bring the lines on screen up to date on each refresh', () => {
      component.load();
      const sectionEl = renderSection('# One', 'One');
      component.processReadingView(sectionEl, createContext('Note.md', { lineEnd: 0, lineStart: 0, text: '# One\n' }));
      containerEl.createDiv().append(castTo<HTMLElement>(sectionEl.querySelector(`.${HEADING_TIMES_LINE_CLASS}`)?.cloneNode(true)));
      const strayEl = containerEl.createSpan({ cls: HEADING_TIMES_LINE_CLASS });
      strayEl.createEl('details').createEl('summary');
      strayEl.dataset['path'] = 'Missing.md';

      headingTimes = [{ ...castTo<HeadingTimes>(headingTimes[0]), created: NOW - 2 * HOUR_IN_MILLISECONDS }];
      vi.advanceTimersByTime(HEADING_TIMES_DISPLAY_REFRESH_INTERVAL_IN_MILLISECONDS);

      expect(getSummaries(sectionEl)).toEqual(['created 2 hours ago · modified an hour ago · seen unknown']);
      expect(strayEl.classList.contains(`${HEADING_TIMES_LINE_CLASS}-empty`)).toBe(true);
    });
  });

  describe('Live Preview', () => {
    it('should add a line at the end of each heading line of a note', () => {
      const view = createEditor('# One\n\ntext\n\n## Two\n', 'Note.md');

      expect(getSummaries(view.dom)).toEqual([
        'created unknown · modified an hour ago · seen unknown',
        'created a few seconds ago · modified a few seconds ago · seen a few seconds ago'
      ]);
    });

    it('should follow edits, keeping a widget whose heading did not change', () => {
      const view = createEditor('# One\n', 'Note.md');
      const lineEl = view.dom.querySelector(`.${HEADING_TIMES_LINE_CLASS}`);

      view.dispatch({ changes: { from: view.state.doc.length, insert: '\ntext' } });
      expect(view.dom.querySelector(`.${HEADING_TIMES_LINE_CLASS}`)).toBe(lineEl);

      view.dispatch({ changes: { from: view.state.doc.length, insert: '\n## Two' } });
      expect(getSummaries(view.dom)).toHaveLength(2);

      view.dispatch({ selection: { anchor: 0 } });
      expect(getSummaries(view.dom)).toHaveLength(2);
    });

    it('should let a press on the line fold it rather than move the cursor', () => {
      const view = createEditor('# One\n', 'Note.md');
      const plugin = view.plugin(castTo<ViewPlugin<TestDecorationsValue>>(getViewPlugin()));
      expect(plugin?.decorations.iter().value?.spec.widget.ignoreEvent()).toBe(true);
    });

    it('should add nothing to an editor with no note, or to a file that is no note', () => {
      expect(getSummaries(createEditor('# One\n', null).dom)).toEqual([]);
      expect(getSummaries(createEditor('# One\n', 'Other.txt').dom)).toEqual([]);
    });
  });

  function createContext(sourcePath: string, sectionInfo: MarkdownSectionInformation | null): MarkdownPostProcessorContext {
    return strictProxy<MarkdownPostProcessorContext>({
      getSectionInfo: () => sectionInfo,
      sourcePath
    });
  }

  function createEditor(doc: string, path: null | string): EditorView {
    if (!component._loaded) {
      component.load();
    }
    const state = EditorState.create({
      doc,
      extensions: [
        castTo<TestEditorInfoField>(editorInfoField).init(() => ({ file: path === null ? null : { path } })),
        getViewPlugin()
      ]
    });
    const view = new EditorView({ parent: containerEl, state });
    views.push(view);
    return view;
  }

  function getSummaries(el: HTMLElement): string[] {
    return [...el.querySelectorAll(`.${HEADING_TIMES_LINE_CLASS}-summary`)].map((summaryEl) => summaryEl.textContent);
  }

  function getViewPlugin(): Extension {
    return castTo<Extension>(reconfigure.mock.calls[0]?.[0]);
  }

  function renderSection(markdown: string, headingText: string): HTMLElement {
    const sectionEl = containerEl.createDiv();
    const level = markdown.indexOf(' ');
    const headingEl = sectionEl.createEl(castTo<'h1'>(`h${String(level)}`), { text: headingText });
    headingEl.dataset['heading'] = headingText;
    return sectionEl;
  }
});
