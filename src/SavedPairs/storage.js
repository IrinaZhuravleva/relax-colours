import { normalizeHex } from '../ColorPicker/color.js';

export const MAX_PAIRS = 5;
const KEY = 'relax.saved-pairs';

// shown until the user changes the list, for those who want ready-made colors
export const DEFAULT_PAIRS = [
  { color1: '#de443b', color2: '#006bb4' },
  { color1: '#10b981', color2: '#006bb4' },
  { color1: '#eab308', color2: '#006bb4' },
  { color1: '#06b6d4', color2: '#f43f5e' },
  { color1: '#7c3aed', color2: '#eab308' },
];

const isHex = (value) => typeof value === 'string' && normalizeHex(value) === value;

const readRaw = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

// localStorage may be unavailable or contain corrupted data
export function loadPairs() {
  const raw = readRaw();
  // nothing stored yet; an emptied list is stored as [] and stays empty
  if (raw === null) return DEFAULT_PAIRS.map((pair) => ({ ...pair }));
  try {
    const list = JSON.parse(raw);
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
