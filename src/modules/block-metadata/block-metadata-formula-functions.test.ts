import type { FormulaFunction } from '@obsidian-typings/obsidian-public-latest';
import type {
  App as AppOriginal,
  Plugin,
  TFile as TFileOriginal,
  Value
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  BooleanValue,
  FileValue,
  ListValue,
  NullValue,
  NumberValue,
  StringValue
} from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { BlockMetadata } from '../../plugin-api.ts';

import {
  createBlockMetadataFormulaFunctions,
  registerBlockMetadataFormulaFunctions
} from './block-metadata-formula-functions.ts';

const POSITION = { end: { col: 3, line: 7, offset: 70 }, start: { col: 0, line: 4, offset: 40 } };

describe('block metadata formula functions', () => {
  let app: App;
  let blockMetadataByPath: Map<string, BlockMetadata[]> | null;
  let functions: Map<string, FormulaFunction>;
  let alpha: FileValue;

  beforeEach(() => {
    app = App.createConfigured__();
    blockMetadataByPath = new Map([
      ['Alpha.md', [
        entry({ priority: 2, status: 'done' }, 'Intro', null),
        entry({ status: ['open', true, null] }, null, 'para'),
        entry(null, null, null)
      ]]
    ]);
    functions = new Map(
      createBlockMetadataFormulaFunctions((path) => blockMetadataByPath ? blockMetadataByPath.get(path) ?? [] : null)
        .map((formulaFunction) => [formulaFunction.name, formulaFunction])
    );
    alpha = createFileValue('Alpha.md');
  });

  it('should list a note\'s fences as objects', () => {
    const result = call('blockMetadata', alpha);
    expect(result).toBeInstanceOf(ListValue);
    expect(castTo<ListData>(result).data).toEqual([
      { blockId: null, heading: 'Intro', line: 4, properties: { priority: 2, status: 'done' } },
      { blockId: 'para', heading: null, line: 4, properties: { status: ['open', true, null] } },
      { blockId: null, heading: null, line: 4, properties: null }
    ]);
    expect(castTo<ListData>(call('blockMetadata', createFileValue('Bravo.md'))).data).toEqual([]);
  });

  it('should list every non-null value of a property, spreading lists', () => {
    expect(castTo<ListData>(call('blockProperty', alpha, new StringValue('status'))).data).toEqual(['done', 'open', true]);
    expect(castTo<ListData>(call('blockProperty', alpha, new StringValue('missing'))).data).toEqual([]);
  });

  it('should tell whether a fence has a property, and a value when one is given', () => {
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('status')))).toBe(true);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('status'), NullValue.value))).toBe(true);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('status'), new StringValue('open')))).toBe(true);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('status'), new BooleanValue(true)))).toBe(true);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('priority'), new NumberValue(2)))).toBe(true);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('status'), new StringValue('closed')))).toBe(false);
    expect(isTrue(call('hasBlockProperty', alpha, new StringValue('missing')))).toBe(false);
    expect(call('hasBlockProperty', alpha, new StringValue('status'))).toBeInstanceOf(BooleanValue);
  });

  it('should answer null while the module is off, and for a receiver that is not a file', () => {
    blockMetadataByPath = null;
    expect(call('blockMetadata', alpha)).toBe(NullValue.value);
    expect(call('blockProperty', alpha, new StringValue('status'))).toBe(NullValue.value);
    expect(call('hasBlockProperty', alpha, new StringValue('status'))).toBe(NullValue.value);

    blockMetadataByPath = new Map();
    expect(call('blockMetadata', new StringValue('Alpha.md'))).toBe(NullValue.value);
  });

  it('should register each function as an instance function of files', () => {
    const registerInstanceFunction = vi.fn<(type: unknown, formulaFunction: FormulaFunction) => void>();
    registerBlockMetadataFormulaFunctions(
      strictProxy<Plugin>({
        // eslint-disable-next-line unicorn/name-replacements -- Obsidian names this method.
        registerInstanceFunc: registerInstanceFunction
      }),
      () => null
    );
    expect(registerInstanceFunction.mock.calls.map(([type, formulaFunction]) => [type, formulaFunction.name])).toEqual([
      [FileValue, 'blockMetadata'],
      [FileValue, 'blockProperty'],
      [FileValue, 'hasBlockProperty']
    ]);
  });

  function call(name: string, ...arguments_: Value[]): Value {
    return ensureNonNullable(functions.get(name)).apply(...arguments_);
  }

  function createFileValue(path: string): FileValue {
    const file = app.vault.createSync__(path, '');
    return castTo<FileValue>(new (castTo<new (app: AppOriginal, file: TFileOriginal) => FileValue>(FileValue))(castTo<AppOriginal>(app), castTo<TFileOriginal>(file)));
  }
});

/**
 * The raw elements a `ListValue` holds before Obsidian converts them.
 */
interface ListData {
  readonly data: unknown[];
}

function entry(properties: BlockMetadata['properties'], heading: null | string, blockId: null | string): BlockMetadata {
  return {
    error: properties ? null : 'Not a mapping',
    position: POSITION,
    properties,
    target: { blockId, heading, level: heading ? 2 : null, position: POSITION, type: heading ? 'heading' : 'paragraph' }
  };
}

function isTrue(value: Value): boolean {
  return value instanceof BooleanValue && value.isTruthy();
}
