import { normalizeHex } from '../ColorPicker/color.js';

export const MAX_PAIRS = 5;
const KEY = 'relax.saved-pairs';

const isHex = (value) => typeof value === 'string' && normalizeHex(value) === value;

// localStorage may be unavailable or contain corrupted data
export function loadPairs() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    if (!Array.isArray(list)) return [];
    return list
      .filter((pair) => isHex(pair?.color1) && isHex(pair?.color2))
      .slice(0, MAX_PAIRS);
  } catch {
    return [];
  }
}

// returns false if writing failed
export function storePairs(pairs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pairs));
    return true;
  } catch {
    return false;
  }
}
