import { describe, expect, test } from 'vitest';
import { hexToHsv, hsvToHex, normalizeHex } from './color.js';

describe('normalizeHex', () => {
  test.each([
    ['#de443b', '#de443b'],
    ['DE443B', '#de443b'],
    ['#ABC', '#aabbcc'],
    ['  #de443b\n', '#de443b'],
  ])('accepts %j', (input, expected) => {
    expect(normalizeHex(input)).toBe(expected);
  });

  test.each([
    '',
    '#12',
    '#1234',
    '#1234567',
    '#ggg',
    'red',
    '=1+1',
    '+1',
    '-1',
    '@SUM(A1)',
    '#de443b,=1+1',
    '#de443b\r\n=1+1',
    '<script>alert(1)</script>',
  ])('rejects %j', (input) => {
    expect(normalizeHex(input)).toBeNull();
  });
});

describe('HSV conversion', () => {
  test.each([
    '#000000',
    '#ffffff',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#de443b',
    '#006bb4',
    '#94a3b8',
  ])('keeps %s after a round trip', (hex) => {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  test('clamps saturation and brightness to the valid range', () => {
    expect(hsvToHex({ h: 0, s: 2, v: 2 })).toBe('#ff0000');
    expect(hsvToHex({ h: 0, s: -1, v: -1 })).toBe('#000000');
  });
});
