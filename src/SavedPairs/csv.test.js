import { describe, expect, test } from 'vitest';
import { parseCsv, pairsToCsv } from './csv.js';

describe('pairsToCsv', () => {
  test('returns only the header for an empty list', () => {
    expect(pairsToCsv([])).toBe('pair,color1,color2\r\n');
  });

  test('writes numbered rows with CRLF line endings', () => {
    const pairs = [
      { color1: '#de443b', color2: '#006bb4' },
      { color1: '#10b981', color2: '#000000' },
    ];
    expect(pairsToCsv(pairs)).toBe(
      'pair,color1,color2\r\n1,#de443b,#006bb4\r\n2,#10b981,#000000\r\n',
    );
  });

  test('ignores extra fields', () => {
    const pairs = [{ color1: '#de443b', color2: '#006bb4', name: '=1+1' }];
    expect(pairsToCsv(pairs)).toBe('pair,color1,color2\r\n1,#de443b,#006bb4\r\n');
  });
});

describe('parseCsv', () => {
  const HEADER = 'pair,color1,color2';
  const pair = { color1: '#de443b', color2: '#006bb4' };
  const file = (...rows) => [HEADER, ...rows].join('\r\n');
  const numbered = (total) =>
    Array.from({ length: total }, (_, i) => `${i + 1},#00000${i},#006bb4`);

  test('reads what pairsToCsv writes', () => {
    const pairs = [pair, { color1: '#10b981', color2: '#000000' }];
    expect(parseCsv(pairsToCsv(pairs))).toEqual({ pairs, invalid: 0, extra: 0 });
  });

  test.each([
    ['LF line endings', 'pair,color1,color2\n1,#de443b,#006bb4\n'],
    ['CR line endings', 'pair,color1,color2\r1,#de443b,#006bb4'],
    ['a byte order mark', '﻿pair,color1,color2\r\n1,#de443b,#006bb4'],
    ['semicolons', 'pair;color1;color2\r\n1;#de443b;#006bb4'],
    ['quoted values', '"pair","color1","color2"\r\n"1","#de443b","#006bb4"'],
    ['capital letters and spaces', 'Pair, Color1, Color2\r\n1, #DE443B , 006BB4'],
    ['blank lines', 'pair,color1,color2\r\n\r\n1,#de443b,#006bb4\r\n\r\n'],
  ])('accepts a file with %s', (_, text) => {
    expect(parseCsv(text)).toEqual({ pairs: [pair], invalid: 0, extra: 0 });
  });

  test('keeps the first five pairs and counts the rest', () => {
    const result = parseCsv(file(...numbered(8)));

    expect(result.pairs.map((p) => p.color1)).toEqual(
      ['#000000', '#000001', '#000002', '#000003', '#000004'],
    );
    expect(result.extra).toBe(3);
  });

  test('applies the limit to valid pairs only', () => {
    const result = parseCsv(file('0,=1+1,#006bb4', ...numbered(5)));

    expect(result.pairs).toHaveLength(5);
    expect(result).toMatchObject({ invalid: 1, extra: 0 });
  });

  test('merges repeated pairs', () => {
    const result = parseCsv(file('1,#de443b,#006bb4', '2,#DE443B,#006BB4'));

    expect(result).toEqual({ pairs: [pair], invalid: 0, extra: 0 });
  });

  test.each([
    '1,=1+1,#006bb4',
    '1,#006bb4,+1',
    '1,-1,#006bb4',
    '1,#006bb4,@SUM(A1)',
    '1,"=HYPERLINK(""http://example.com"")",#006bb4',
    '1,<script>alert(1)</script>,#006bb4',
    '1,#de443b',
    '1,#de443b,#006bb4,=1+1',
    '1,red,blue',
    'text',
  ])('skips the row %j', (row) => {
    expect(parseCsv(file(row))).toEqual({ pairs: [], invalid: 1, extra: 0 });
  });

  test('never takes the pair column into the result', () => {
    expect(parseCsv(file('=1+1,#de443b,#006bb4')).pairs).toEqual([pair]);
  });

  test.each([
    '',
    'name,email\r\na,b',
    'color1,color2\r\n#de443b,#006bb4',
    'pair,color1,color2,note\r\n1,#de443b,#006bb4,x',
    '1,#de443b,#006bb4',
    '<html></html>',
    '{"color1":"#de443b"}',
  ])('rejects the whole file %j', (text) => {
    expect(parseCsv(text)).toBeNull();
  });
});
