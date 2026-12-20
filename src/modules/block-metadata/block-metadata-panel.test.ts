import type {
  App as AppOriginal,
  TFile
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import dedent from 'dedent';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import {
  BLOCK_METADATA_PANEL_CLASS,
  getBlockMetadataSummaryText,
  renderBlockMetadataPanel
} from './block-metadata-panel.ts';
import { NOT_A_MAPPING_ERROR } from './block-metadata-parser.ts';

const DAILY_NOTE_BUTTON_SELECTOR = `.${BLOCK_METADATA_PANEL_CLASS}-daily-note`;

/**
 * What the panel hands `getDailyNote`, as far as a test reads it.
 */
interface DailyNoteDate {
  readonly format: (format: string) => string;
}

describe('renderBlockMetadataPanel', () => {
  let app: App;
  let el: HTMLElement;
  let getDailyNote: ReturnType<typeof vi.fn<(date: DailyNoteDate) => Promise<null | TFile | undefined>>>;
  let isDailyNotesEnabled: boolean;

  beforeEach(() => {
    app = App.createConfigured__();
    el = createDiv();
    isDailyNotesEnabled = false;
    getDailyNote = vi.fn<(date: DailyNoteDate) => Promise<null | TFile | undefined>>();
    Object.assign(app, {
      internalPlugins: {
        getEnabledPluginById: vi.fn((id: string) => (isDailyNotesEnabled && id === 'daily-notes' ? { getDailyNote } : null))
      }
    });
  });

  it('should render a folded panel naming its properties, one row each', () => {
    render('status: done\npriority: 2\nflag: true\nempty:\n');

    const detailsEl = el.querySelector('details');
    expect(detailsEl?.classList.contains(BLOCK_METADATA_PANEL_CLASS)).toBe(true);
    expect(detailsEl?.open).toBe(false);
    expect(getSummary()).toBe('Metadata: status, priority, flag, empty');
    expect(getValues()).toEqual({ empty: '', flag: 'true', priority: '2', status: 'done' });
  });

  it('should start unfolded when told the panel was left so, and report each fold and unfold', () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    renderBlockMetadataPanel({
      app: castTo<AppOriginal>(app),
      el,
      isOpen: true,
      onOpenChange,
      source: 'status: done\n',
      sourcePath: 'Source.md',
      summaryPropertyNames: []
    });

    const detailsEl = el.querySelector('details');
    expect(detailsEl?.open).toBe(true);

    onOpenChange.mockClear();
    if (!detailsEl) {
      throw new Error('No panel');
    }
    detailsEl.open = false;
    detailsEl.dispatchEvent(new Event('toggle'));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    detailsEl.open = true;
    detailsEl.dispatchEvent(new Event('toggle'));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it('should cancel a press on the folded line, so focus stays in the editor around the panel', () => {
    render('status: done\n');

    const summaryEl = el.querySelector(`.${BLOCK_METADATA_PANEL_CLASS}-summary`);
    const mouseEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    summaryEl?.dispatchEvent(mouseEvent);

    expect(mouseEvent.defaultPrevented).toBe(true);
  });

  it('should replace what the element held', () => {
    el.createSpan({ text: 'old' });
    render('a: 1\n');

    expect(el.textContent).not.toContain('old');
  });

  it('should say an empty fence is empty', () => {
    render('');

    expect(getSummary()).toBe('Metadata: empty');
    expect(el.querySelectorAll(`.${BLOCK_METADATA_PANEL_CLASS}-property`)).toHaveLength(0);
  });

  it('should show the error of a fence that is not a mapping', () => {
    render('- a\n- b\n');

    expect(el.querySelector('details')?.classList.contains(`${BLOCK_METADATA_PANEL_CLASS}-invalid`)).toBe(true);
    expect(getSummary()).toBe('Metadata: invalid');
    expect(el.querySelector(`.${BLOCK_METADATA_PANEL_CLASS}-error`)?.textContent).toBe(NOT_A_MAPPING_ERROR);
  });

  it('should show the error of a fence whose YAML does not parse', () => {
    render('a: [\n');

    expect(getSummary()).toBe('Metadata: invalid');
    expect(el.querySelector(`.${BLOCK_METADATA_PANEL_CLASS}-error`)?.textContent).not.toBe('');
  });

  it('should render list members as items, and anything nested as JSON', () => {
    render('tags:\n  - one\n  - 2\n  - [x]\nnested:\n  a: 1\n');

    const items = [...el.querySelectorAll(`.${BLOCK_METADATA_PANEL_CLASS}-list-item`)].map((itemEl) => itemEl.textContent);
    expect(items).toEqual(['one', '2', '["x"]']);
    expect(getValueEl('nested').textContent).toBe('{"a":1}');
  });

  it('should render a quoted wikilink as a link that opens through the workspace', () => {
    const openLinkText = vi.spyOn(app.workspace, 'openLinkText').mockResolvedValue();
    render('related: "[[Notes/Target#Part|The target]]"\nplain: "[[Target]]"\ntext: "see [[Target]]"\n');

    const linkEl = getValueEl('related').querySelector('a');
    expect(linkEl?.classList.contains('internal-link')).toBe(true);
    expect(linkEl?.textContent).toBe('The target');
    expect(linkEl?.dataset['href']).toBe('Notes/Target#Part');
    expect(getValueEl('plain').querySelector('a')?.textContent).toBe('Target');
    expect(getValueEl('text').querySelector('a')?.textContent).toBe('Target');
    expect(getValueEl('text').textContent).toBe('see Target');

    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    linkEl?.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
    expect(openLinkText).toHaveBeenCalledWith('Notes/Target#Part', 'Source.md', false);
  });

  it('should render embeds as links to their targets, as Frontmatter Markdown Links renders them', () => {
    render(dedent`
      image: "![Shot](https://example.com/a.png)"
      note: "![[Notes/Target]]"
      list:
        - "![[Picture.png|Pic]]"\n
    `);

    const imageEl = getValueEl('image').querySelector('a');
    expect(imageEl?.classList.contains('external-link')).toBe(true);
    expect(imageEl?.textContent).toBe('Shot');
    expect(imageEl?.getAttribute('href')).toBe('https://example.com/a.png');

    const noteEl = getValueEl('note').querySelector('a');
    expect(noteEl?.classList.contains('internal-link')).toBe(true);
    expect(noteEl?.dataset['href']).toBe('Notes/Target');
    expect(noteEl?.textContent).toBe('Notes/Target');

    expect(getValueEl('list').querySelector('a.internal-link')?.textContent).toBe('Pic');
  });

  it('should render each link of a value holding several, with the text between them as text', () => {
    const openLinkText = vi.spyOn(app.workspace, 'openLinkText').mockResolvedValue();
    render('related: "[[Alpha]] and [Bravo](Notes/Bravo.md), see https://example.com/c"\n');

    const valueEl = getValueEl('related');
    const links = [...valueEl.querySelectorAll('a')].map((linkEl) => [linkEl.className, linkEl.textContent, linkEl.dataset['href']]);
    expect(links).toEqual([
      ['internal-link is-unresolved', 'Alpha', 'Alpha'],
      ['internal-link is-unresolved', 'Bravo', 'Notes/Bravo.md'],
      ['external-link', 'https://example.com/c', 'https://example.com/c']
    ]);
    expect(valueEl.textContent).toBe('Alpha and Bravo, see https://example.com/c');

    valueEl.querySelectorAll('a')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(openLinkText).toHaveBeenCalledWith('Notes/Bravo.md', 'Source.md', false);
  });

  it('should show the text of each link of a value in the folded line', () => {
    expect(getBlockMetadataSummaryText({ related: '[[Alpha]] and ![[Notes/Bravo|B]]' }, ['related'])).toBe('related Alpha and B');
  });

  it('should render a list of wikilinks as links', () => {
    render('links:\n  - "[[Alpha]]"\n  - "[[Bravo|B]]"\n  - "[[Charlie|]]"\n  - null\n');

    const linkTexts = [...getValueEl('links').querySelectorAll('a')].map((linkEl) => linkEl.textContent);
    expect(linkTexts).toEqual(['Alpha', 'B', 'Charlie']);
    expect(getValueEl('links').querySelectorAll(`.${BLOCK_METADATA_PANEL_CLASS}-list-item`)).toHaveLength(4);
  });

  it('should render markdown links and bare URLs as Obsidian renders them in a property', () => {
    render(dedent`
      site: "[Example](https://example.com/page)"
      note: "[The note](Notes/Target%20note.md)"
      bare: https://example.com/bare
      mail: someone@example.com
      links:
        - "[Example](https://example.com/page)"
        - https://example.com/bare
        - "[The note](Notes/Target%20note.md)"\n
    `);

    const siteEl = getValueEl('site').querySelector('a');
    expect(siteEl?.classList.contains('external-link')).toBe(true);
    expect(siteEl?.textContent).toBe('Example');
    expect(siteEl?.getAttribute('href')).toBe('https://example.com/page');
    expect(siteEl?.getAttribute('target')).toBe('_blank');

    const noteEl = getValueEl('note').querySelector('a');
    expect(noteEl?.classList.contains('internal-link')).toBe(true);
    expect(noteEl?.textContent).toBe('The note');
    expect(noteEl?.dataset['href']).toBe('Notes/Target note.md');

    expect(getValueEl('bare').querySelector('a.external-link')?.textContent).toBe('https://example.com/bare');
    expect(getValueEl('mail').querySelector('a.external-link')?.getAttribute('href')).toBe('mailto:someone@example.com');

    const listClasses = [...getValueEl('links').querySelectorAll('a')].map((linkEl) => linkEl.className);
    expect(listClasses).toEqual(['external-link', 'external-link', 'internal-link is-unresolved']);
  });

  it('should open an external link in a new window, and not through the workspace', () => {
    const openLinkText = vi.spyOn(app.workspace, 'openLinkText').mockResolvedValue();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render('site: "[Example](https://example.com/page)"\n');

    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    getValueEl('site').querySelector('a')?.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank');
    expect(openLinkText).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('should open a markdown link to a note through the workspace', () => {
    const openLinkText = vi.spyOn(app.workspace, 'openLinkText').mockResolvedValue();
    render('note: "[The note](Notes/Target%20note.md)"\n');

    getValueEl('note').querySelector('a')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(openLinkText).toHaveBeenCalledWith('Notes/Target note.md', 'Source.md', false);
  });

  it('should show the values of the chosen properties in the folded line', () => {
    render('created: 2020-05-01\nupdated: 2026-12-01\nstatus: done\n', ['created', 'updated']);

    expect(getSummary()).toBe('created 2020-05-01 · updated 2026-12-01 · +1 more');
    expect(getValues()).toEqual({ created: '2020-05-01', status: 'done', updated: '2026-12-01' });
  });

  it('should give a date the daily note button while the core Daily notes plugin is on', () => {
    isDailyNotesEnabled = true;
    render('due: 2026-12-31\nlist:\n  - 2026-01-02\n  - later\nwhen: 2026-12-31T10:00\nbad: 2026-02-30\ntext: due 2026-12-31\n');

    expect(getValues()).toMatchObject({ due: '2026-12-31', when: '2026-12-31T10:00' });
    expect(getValueEl('due').querySelectorAll(DAILY_NOTE_BUTTON_SELECTOR)).toHaveLength(1);
    expect(getValueEl('list').querySelectorAll(DAILY_NOTE_BUTTON_SELECTOR)).toHaveLength(1);
    expect(getValueEl('when').querySelector(DAILY_NOTE_BUTTON_SELECTOR)).toBeNull();
    expect(getValueEl('bad').querySelector(DAILY_NOTE_BUTTON_SELECTOR)).toBeNull();
    expect(getValueEl('text').querySelector(DAILY_NOTE_BUTTON_SELECTOR)).toBeNull();
  });

  it('should give a date no button while the core Daily notes plugin is off', () => {
    render('due: 2026-12-31\n');

    expect(getValueEl('due').textContent).toBe('2026-12-31');
    expect(getValueEl('due').querySelector(DAILY_NOTE_BUTTON_SELECTOR)).toBeNull();
  });

  it('should open the daily note of the date, as the Properties panel does', async () => {
    isDailyNotesEnabled = true;
    const dailyNote = castTo<TFile>({ path: '2026-12-31.md' });
    getDailyNote.mockResolvedValue(dailyNote);
    const openFile = vi.fn<(file: TFile) => Promise<void>>().mockResolvedValue();
    const getLeaf = vi.spyOn(app.workspace, 'getLeaf').mockReturnValue(castTo<ReturnType<typeof app.workspace.getLeaf>>({ openFile }));
    render('due: 2026-12-31\n');

    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    getValueEl('due').querySelector(DAILY_NOTE_BUTTON_SELECTOR)?.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(openFile).toHaveBeenCalledWith(dailyNote);
    });
    expect(getDailyNote.mock.calls[0]?.[0].format('YYYY-MM-DD')).toBe('2026-12-31');
    expect(getLeaf).toHaveBeenCalledWith(false);
  });

  it('should open nothing when the core Daily notes plugin went off before the click, or answers no note', async () => {
    isDailyNotesEnabled = true;
    getDailyNote.mockResolvedValue(null);
    const getLeaf = vi.spyOn(app.workspace, 'getLeaf');
    render('due: 2026-12-31\n');
    const buttonEl = getValueEl('due').querySelector(DAILY_NOTE_BUTTON_SELECTOR);

    buttonEl?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(getDailyNote).toHaveBeenCalledOnce();
    });
    await waitForAllAsyncOperations();

    isDailyNotesEnabled = false;
    buttonEl?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForAllAsyncOperations();

    expect(getDailyNote).toHaveBeenCalledOnce();
    expect(getLeaf).not.toHaveBeenCalled();
  });

  function getSummary(): null | string {
    return el.querySelector(`.${BLOCK_METADATA_PANEL_CLASS}-summary`)?.textContent ?? null;
  }

  function getValueEl(name: string): HTMLElement {
    const valueEl = el.querySelector<HTMLElement>(`[data-property="${CSS.escape(name)}"] .${BLOCK_METADATA_PANEL_CLASS}-value`);
    if (!valueEl) {
      throw new Error(`No property ${name}`);
    }
    return valueEl;
  }

  function getValues(): Record<string, null | string> {
    const values: Record<string, null | string> = {};
    for (const rowEl of el.querySelectorAll<HTMLElement>(`.${BLOCK_METADATA_PANEL_CLASS}-property`)) {
      values[rowEl.dataset['property'] ?? ''] = rowEl.querySelector(`.${BLOCK_METADATA_PANEL_CLASS}-value`)?.textContent ?? null;
    }
    return values;
  }

  function render(source: string, summaryPropertyNames: readonly string[] = []): void {
    renderBlockMetadataPanel({ app: castTo<AppOriginal>(app), el, source, sourcePath: 'Source.md', summaryPropertyNames });
  }
});

describe('getBlockMetadataSummaryText', () => {
  it('should name the properties when none is chosen', () => {
    expect(getBlockMetadataSummaryText({ due: '2026-12-01', status: 'open' }, [])).toBe('Metadata: due, status');
    expect(getBlockMetadataSummaryText({}, ['created'])).toBe('Metadata: empty');
  });

  it('should name the properties when no chosen property is in the fence', () => {
    expect(getBlockMetadataSummaryText({ status: 'open' }, ['created', ' '])).toBe('Metadata: status');
  });

  it('should show the chosen properties in the order of the entries, then count the rest', () => {
    expect(getBlockMetadataSummaryText({ a: 1, created: '2020-05-01', status: 'done', updated: '2026-12-01' }, ['updated', 'created']))
      .toBe('updated 2026-12-01 · created 2020-05-01 · +2 more');
  });

  it('should leave out the count when every property is shown', () => {
    expect(getBlockMetadataSummaryText({ created: '2020-05-01' }, ['created'])).toBe('created 2020-05-01');
  });

  it('should match patterns, in the fence order within one entry, showing each property once', () => {
    expect(getBlockMetadataSummaryText({ dueDate: '2026-12-01', startDate: '2026-11-01', status: 'open' }, ['*Date', 'startDate', 'status']))
      .toBe('dueDate 2026-12-01 · startDate 2026-11-01 · status open');
  });

  it('should match case-sensitively', () => {
    expect(getBlockMetadataSummaryText({ Created: '2020-05-01' }, ['created'])).toBe('Metadata: Created');
  });

  it('should show a link by its text, a list by its members, and a mapping as JSON', () => {
    expect(getBlockMetadataSummaryText({
      flag: true,
      links: ['[[Alpha]]', '[Bravo](https://example.com)', null, 2],
      nested: { a: 1 },
      related: '[[Notes/Target|The target]]'
    }, ['related', 'links', 'nested', 'flag'])).toBe('related The target · links Alpha, Bravo, 2 · nested {"a":1} · flag true');
  });

  it('should leave out and count a chosen property with an empty value', () => {
    expect(getBlockMetadataSummaryText({ created: null, status: 'open', tags: [], updated: '2026-12-01' }, ['created', 'tags', 'updated']))
      .toBe('updated 2026-12-01 · +3 more');
    expect(getBlockMetadataSummaryText({ created: null, title: '' }, ['created', 'title'])).toBe('Metadata: created, title');
  });
});
