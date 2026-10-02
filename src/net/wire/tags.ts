/**
 * The tags of the wire's values (net/wire/values.ts has what each means), and the limits both the packer and the
 * reader hold to.
 */

/** How deep a value may nest (a state in a snapshot in a message is about ten). */
export const DEPTH = 48;

export const T = {
  NegBase: 0xa0,
  Null: 0xa0,
  False: 0xa1,
  True: 0xa2,
  Up: 0xa3,
  Down: 0xa4,
  F32: 0xa5,
  F64: 0xa6,
  NaN: 0xa7,
  Inf: 0xa8,
  NegInf: 0xa9,
  NegZero: 0xaa,
  Text: 0xab,
  Word: 0xac,
  Array: 0xad,
  Object: 0xae,
  Units: 0xaf,
  Set: 0xb0,
  Fields: 0xb1,
  FieldsGone: 0xb2,
  Places: 0xb3,
  PlacesLength: 0xb4,
  ById: 0xb5,
  ByUid: 0xb6,
  Whole: 0xb7,
  /** A fraction over 2^k is tag `Scaled + k` (k 1..16). */
  Scaled: 0xbf,
  ScaledLast: 0xcf,
  /** One of the dictionary's first `SHORT_WORDS` words. */
  ShortWord: 0xe0,
} as const;

/** The dictionary's words that are one byte as a value. */
export const SHORT_WORDS = 32;
/** The largest folded numerator a fraction is worth writing with (three bytes: with its tag, one less than a 32-bit float). */
export const SCALED_MOST = 1 << 21;
export const SAFE = Number.MAX_SAFE_INTEGER;
/** The last place a list has (an array's largest index). */
export const PLACE_MOST = 2 ** 32 - 2;

export const plain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
