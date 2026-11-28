import { describe, expect, test } from 'vitest';
import { pairsToCsv } from './csv.js';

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
