import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { findHtmlRanges } from './html-ranges.ts';
import { HtmlValidation } from './html-validation.ts';

const imported = vi.hoisted(() => ({ ownerDocuments: [] as Document[] }));

vi.mock('obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  return {
    ...original,
    // Obsidian 1.15.1's shape: DOMPurify answers in an inert document, then the answer is imported into the window's.
    sanitizeHTMLToDom(html: string): DocumentFragment {
      const fragment = document.implementation.createHTMLDocument('').adoptNode(original.sanitizeHTMLToDom(html));
      const result = document.importNode(fragment, true);
      imported.ownerDocuments.push(result.ownerDocument);
      return result;
    }
  };
});

describe('HTML fragment validation without resource loads', () => {
  it('never lets the sanitizer import a fragment into the live document, and restores importNode', () => {
    imported.ownerDocuments.length = 0;
    const importNode = vi.spyOn(Document.prototype, 'importNode');
    const diagnostics = new HtmlValidation().diagnose(findHtmlRanges({ content: '<img src="!!files/missing.png"><nonExistingTag>' }));
    expect(diagnostics.map((diagnostic) => [diagnostic.kind, diagnostic.range.tagName])).toContainEqual(['unknown', 'nonexistingtag']);
    expect(imported.ownerDocuments.length).toBeGreaterThan(0);
    expect(imported.ownerDocuments.every((ownerDocument) => ownerDocument !== document)).toBe(true);
    expect(importNode).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyDescriptor(document, 'importNode')).toBeUndefined();
    importNode.mockRestore();
  });

  it('puts back an own importNode the document already had', () => {
    const own = vi.fn(<T extends Node>(node: T): T => node);
    Object.defineProperty(document, 'importNode', { configurable: true, value: own, writable: true });
    try {
      new HtmlValidation().diagnose(findHtmlRanges({ content: '<img src="x.png">' }));
      expect(own).not.toHaveBeenCalled();
      expect(document.importNode).toBe(own);
    } finally {
      Reflect.deleteProperty(document, 'importNode');
    }
  });
});
