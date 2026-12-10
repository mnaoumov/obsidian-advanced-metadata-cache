/**
 * @file
 *
 * The text hash the `Headings` module compares sections by and seeds heading ids from. Its own module, so
 * the snapshot reader, the id deriver and the anchor reader can all use it without importing each other.
 */

/**
 * Hashes a string's UTF-8 bytes with 32-bit FNV-1a, rendered in base 36.
 *
 * A change detector, not a security boundary: two different sections colliding costs one missed
 * `modified` stamp, which is the same as the edit never having been seen.
 *
 * @param text - The text to hash.
 * @returns The hash.
 */
export function hashText(text: string): string {
  // eslint-disable-next-line no-magic-numbers -- The FNV-1a 32-bit offset basis.
  let hash = 0x81_1C_9D_C5;

  for (const byte of new TextEncoder().encode(text)) {
    // eslint-disable-next-line no-bitwise -- FNV-1a is defined on XOR.
    hash ^= byte;
    // eslint-disable-next-line no-magic-numbers -- The FNV-1a 32-bit prime.
    hash = Math.imul(hash, 0x01_00_01_93);
  }

  // eslint-disable-next-line no-bitwise, no-magic-numbers -- `>>> 0` reads the 32 bits as unsigned; base 36 is the shortest radix `toString` offers.
  return (hash >>> 0).toString(36);
}
