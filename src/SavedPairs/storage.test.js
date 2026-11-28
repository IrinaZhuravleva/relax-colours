import { afterEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_PAIRS, MAX_PAIRS, loadPairs, storePairs } from './storage.js';
import { normalizeHex } from '../ColorPicker/color.js';

const valid = { color1: '#de443b', color2: '#006bb4' };

// replaces the browser storage with one that holds the given raw string
function stubStorage(raw) {
  const storage = { getItem: vi.fn(() => raw), setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPairs', () => {
  test('returns saved pairs', () => {
    stubStorage(JSON.stringify([valid]));
    expect(loadPairs()).toEqual([valid]);
  });

  test.each([
    '=1+1',
    '=HYPERLINK("http://example.com","click")',
    '+1',
    '-1',
    '@SUM(A1)',
    '#de443b,=1+1',
    '#de443b\r\n=1+1',
    '#de443b\n',
    ' #de443b',
    '#DE443B',
    '#abc',
    '<script>alert(1)</script>',
    ['#de443b'],
    { toString: '#de443b' },
    123,
    true,
    null,
  ])('drops a pair containing %j', (bad) => {
    stubStorage(
      JSON.stringify([
        { ...valid, color1: bad },
        { ...valid, color2: bad },
      ]),
    );
    expect(loadPairs()).toEqual([]);
  });

  test('keeps only the valid records of a mixed list', () => {
    stubStorage(JSON.stringify([null, 'text', {}, valid, { color1: '=1+1' }]));
    expect(loadPairs()).toEqual([valid]);
  });

  test(`returns at most ${MAX_PAIRS} pairs`, () => {
    const many = Array.from({ length: MAX_PAIRS + 3 }, (_, i) => ({
      ...valid,
      color1: `#00000${i}`,
    }));
    stubStorage(JSON.stringify(many));
    expect(loadPairs()).toEqual(many.slice(0, MAX_PAIRS));
  });

  test.each(['', 'null', '[]', '{broken', '{"color1":"#de443b"}', '"text"', '42'])(
    'returns an empty list for stored value %j',
    (raw) => {
      stubStorage(raw);
      expect(loadPairs()).toEqual([]);
    },
  );

  test('returns the default pairs when nothing is stored yet', () => {
    stubStorage(null);
    expect(loadPairs()).toEqual(DEFAULT_PAIRS);
  });

  test('returns a copy of the default pairs', () => {
    stubStorage(null);
    loadPairs()[0].color1 = '#000000';
    expect(loadPairs()).toEqual(DEFAULT_PAIRS);
  });

  test('returns the default pairs when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(loadPairs()).toEqual(DEFAULT_PAIRS);
  });
});

describe('DEFAULT_PAIRS', () => {
  test(`holds ${MAX_PAIRS} different pairs`, () => {
    const keys = DEFAULT_PAIRS.map((pair) => `${pair.color1} ${pair.color2}`);
    expect(new Set(keys).size).toBe(MAX_PAIRS);
    expect(DEFAULT_PAIRS).toHaveLength(MAX_PAIRS);
  });

  test('holds only valid color codes', () => {
    for (const color of DEFAULT_PAIRS.flatMap((pair) => [pair.color1, pair.color2])) {
      expect(normalizeHex(color)).toBe(color);
    }
  });
});

describe('storePairs', () => {
  test('writes the pairs and reports success', () => {
    const storage = stubStorage(null);
    expect(storePairs([valid])).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith('relax.saved-pairs', JSON.stringify([valid]));
  });

  test('reports failure when writing throws', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    expect(storePairs([valid])).toBe(false);
  });
});
