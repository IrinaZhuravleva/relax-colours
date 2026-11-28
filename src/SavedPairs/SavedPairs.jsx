import { useState } from 'react';
import CsvActions from './CsvActions.jsx';
import { MAX_PAIRS, loadPairs, storePairs } from './storage.js';
import './SavedPairs.css';

export default function SavedPairs({ color1, color2, onApply }) {
  const [pairs, setPairs] = useState(loadPairs);
  const [failed, setFailed] = useState(false);

  const isCurrent = (pair) => pair.color1 === color1 && pair.color2 === color2;
  const alreadySaved = pairs.some(isCurrent);
  const full = pairs.length >= MAX_PAIRS;

  const update = (next) => {
    setPairs(next);
    setFailed(!storePairs(next));
  };

  let hint = '';
  if (failed) hint = 'The browser blocked saving: changes will be lost after a reload';
  else if (full && !alreadySaved) hint = 'Remove a saved pair to save a new one';

  return (
    <section className="saved" aria-label="Saved color pairs">
      <button
        type="button"
        className="saved__save"
        disabled={full || alreadySaved}
        onClick={() => update([...pairs, { color1, color2 }])}
      >
        {alreadySaved ? 'Saved' : 'Save'}
      </button>

      <ul className="saved__list">
        {pairs.map((pair, index) => (
          <li key={`${pair.color1}${pair.color2}`} className="saved__item">
            <button
              type="button"
              className="saved__apply"
              style={{
                background: `linear-gradient(135deg, ${pair.color1} 50%, ${pair.color2} 50%)`,
              }}
              title={`${pair.color1} and ${pair.color2}`}
              aria-label={`Apply pair ${index + 1}: ${pair.color1} and ${pair.color2}`}
              aria-pressed={isCurrent(pair)}
              onClick={() => onApply(pair)}
            />
            <button
              type="button"
              className="saved__remove"
              aria-label={`Remove pair ${index + 1}`}
              onClick={() => update(pairs.filter((item) => item !== pair))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      <span className="saved__count">
        {pairs.length} of {MAX_PAIRS}
      </span>

      <p className="saved__hint" role="status">
        {hint}
      </p>

      <CsvActions pairs={pairs} onUpload={update} />
    </section>
  );
}
