/**
 * @file
 *
 * Bases formula functions that read a note's metadata fences: `file.blockMetadata()`, `file.blockProperty(name)` and
 * `file.hasBlockProperty(name, value?)`, so a base can filter, sort and show notes by the properties of their blocks.
 *
 * A Bases row is a note, so these describe the note's fences; a fence is never a row of its own.
 *
 * Registered by the plugin for its whole life, because Obsidian's function registry is emptied only by the owning
 * plugin's unload. While the `Block metadata` module is off, `getBlockMetadata` answers `null` and so does every
 * function: an unknown, never an empty answer that would read as "no fences".
 */

import type { FormulaFunction } from '@obsidian-typings/obsidian-public-latest';
import type {
  Plugin,
  Value
} from 'obsidian';

import {
  createFormulaFunction,
  createFormulaFunctionParameter
} from '@mnaoumov/obsidian-lib/formula-function';
import {
  BooleanValue,
  FileValue,
  ListValue,
  NullValue,
  NumberValue,
  StringValue
} from 'obsidian';

import type { BlockMetadata } from '../../plugin-api.ts';

import { getBlockMetadataStringValues } from './block-metadata-index.ts';

/**
 * Answers a note's fences, or `null` while the module is off.
 */
export type GetBlockMetadata = (path: string) => BlockMetadata[] | null;

/**
 * One fence as `file.blockMetadata()` lists it, converted by Obsidian into an object value.
 */
interface BlockMetadataFormulaEntry {
  readonly blockId: null | string;
  readonly heading: null | string;
  readonly line: number;
  readonly properties: null | Readonly<Record<string, unknown>>;
}

/**
 * Builds the three functions.
 *
 * @param getBlockMetadata - Reads a note's fences by path.
 * @returns The functions, each an instance function of `FileValue`.
 */
export function createBlockMetadataFormulaFunctions(getBlockMetadata: GetBlockMetadata): FormulaFunction[] {
  const self = createFormulaFunctionParameter({ name: 'self', type: [FileValue] });
  const name = createFormulaFunctionParameter({ name: 'name', type: [StringValue] });

  return [
    createFormulaFunction({
      docString: 'Lists the note\'s metadata fences (Advanced Metadata Cache): each with its properties, the heading text and block id of the section it describes, and its 0-based line.',
      evaluate: (_context, receiver): Value => {
        const blockMetadataList = readBlockMetadata(getBlockMetadata, receiver);
        return blockMetadataList ? new ListValue(blockMetadataList.map((blockMetadata) => toFormulaEntry(blockMetadata))) : NullValue.value;
      },
      instanceType: FileValue,
      name: 'blockMetadata',
      params: [self]
    }),
    createFormulaFunction({
      docString: 'Lists every value of a property across the note\'s metadata fences (Advanced Metadata Cache), the members of a list value one by one.',
      evaluate: (_context, receiver, propertyName): Value => {
        const blockMetadataList = readBlockMetadata(getBlockMetadata, receiver);
        return blockMetadataList ? new ListValue(getPropertyValues(blockMetadataList, String(propertyName))) : NullValue.value;
      },
      instanceType: FileValue,
      name: 'blockProperty',
      params: [self, name]
    }),
    createFormulaFunction({
      docString: 'Whether one of the note\'s metadata fences (Advanced Metadata Cache) has a property, holding a value when one is given: matched against a scalar\'s text or each scalar member of a list.',
      evaluate: (_context, receiver, propertyName, value): Value => {
        const blockMetadataList = readBlockMetadata(getBlockMetadata, receiver);
        if (!blockMetadataList) {
          return NullValue.value;
        }
        const expectedValue = value instanceof NullValue ? undefined : value?.toString();
        return new BooleanValue(hasProperty(blockMetadataList, String(propertyName), expectedValue));
      },
      instanceType: FileValue,
      name: 'hasBlockProperty',
      params: [
        self,
        name,
        createFormulaFunctionParameter({ isOptional: true, name: 'value', type: [StringValue, NumberValue, BooleanValue] })
      ]
    })
  ];
}

/**
 * Registers the three functions for the plugin's whole life.
 *
 * @param plugin - The plugin whose unload removes them.
 * @param getBlockMetadata - Reads a note's fences by path.
 */
export function registerBlockMetadataFormulaFunctions(plugin: Plugin, getBlockMetadata: GetBlockMetadata): void {
  for (const formulaFunction of createBlockMetadataFormulaFunctions(getBlockMetadata)) {
    plugin.registerInstanceFunc(FileValue, formulaFunction);
  }
}

function getPropertyValues(blockMetadataList: readonly BlockMetadata[], propertyName: string): unknown[] {
  const values: unknown[] = [];
  for (const blockMetadata of blockMetadataList) {
    if (!blockMetadata.properties || !Object.hasOwn(blockMetadata.properties, propertyName)) {
      continue;
    }
    const value = blockMetadata.properties[propertyName];
    for (const member of Array.isArray(value) ? value : [value]) {
      if (member !== null && member !== undefined) {
        values.push(member);
      }
    }
  }
  return values;
}

function hasProperty(blockMetadataList: readonly BlockMetadata[], propertyName: string, expectedValue: string | undefined): boolean {
  return blockMetadataList.some((blockMetadata) =>
    !!blockMetadata.properties
    && Object.hasOwn(blockMetadata.properties, propertyName)
    && (expectedValue === undefined || getBlockMetadataStringValues(blockMetadata.properties[propertyName]).includes(expectedValue))
  );
}

/**
 * Reads the receiver's fences. A `FileValue`'s text form is its file's path, which is the public way to name the note.
 *
 * @param getBlockMetadata - Reads a note's fences by path.
 * @param receiver - The value the function was called on.
 * @returns The fences, or `null` while the module is off or for a receiver that is not a file.
 */
function readBlockMetadata(getBlockMetadata: GetBlockMetadata, receiver: null | undefined | Value): BlockMetadata[] | null {
  return (receiver instanceof FileValue) ? getBlockMetadata(receiver.toString()) : null;
}

function toFormulaEntry(blockMetadata: BlockMetadata): BlockMetadataFormulaEntry {
  return {
    blockId: blockMetadata.target?.blockId ?? null,
    heading: blockMetadata.target?.heading ?? null,
    line: blockMetadata.position.start.line,
    properties: blockMetadata.properties
  };
}
