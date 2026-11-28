import { useEffect, useRef, useState } from 'react';
import { MAX_FILE_BYTES, downloadCsv, parseCsv } from './csv.js';
import { MAX_PAIRS } from './storage.js';

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

function summary({ pairs, invalid, extra }) {
  const parts = [`Loaded ${count(pairs.length, 'pair')}`];
  if (invalid) parts.push(`skipped ${count(invalid, 'invalid row')}`);
  if (extra) parts.push(`dropped ${extra} over the limit of ${MAX_PAIRS}`);
  return parts.join(', ');
}

const samePair = (a, b) => a.color1 === b.color1 && a.color2 === b.color2;

export default function CsvActions({ pairs, onUpload }) {
  const [message, setMessage] = useState('');
  const inputRef = useRef(null);
  // the file is read asynchronously, so keep the latest list at hand
  const pairsRef = useRef(pairs);
  pairsRef.current = pairs;

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(''), 6000);
    return () => clearTimeout(timer);
  }, [message]);

  const upload = async (file) => {
    if (file.size > MAX_FILE_BYTES) {
      setMessage('The file is too large');
      return;
    }

    let result;
    try {
      result = parseCsv(await file.text());
    } catch {
      setMessage('Could not read the file');
      return;
    }
    if (!result?.pairs.length) {
      setMessage('No color pairs found. Expected columns: pair, color1, color2');
      return;
    }

    // ask before saved pairs get lost
    const losing = pairsRef.current.some(
      (saved) => !result.pairs.some((pair) => samePair(pair, saved)),
    );
    if (losing && !window.confirm('Replace your saved pairs with the pairs from the file?')) {
      return;
    }

    onUpload(result.pairs);
    setMessage(summary(result));
  };

  return (
    <div className="saved__files">
      <button type="button" className="saved__action" onClick={() => inputRef.current.click()}>
        Upload CSV
      </button>
      <button
        type="button"
        className="saved__action"
        disabled={pairs.length === 0}
        onClick={() => downloadCsv(pairs)}
      >
        Download CSV
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(event) => {
          const [file] = event.target.files;
          // reset, so choosing the same file again triggers a change
          event.target.value = '';
          if (file) upload(file);
        }}
      />
      <p className="saved__hint" role="status">
        {message}
      </p>
    </div>
  );
}
