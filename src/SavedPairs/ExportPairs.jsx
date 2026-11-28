import { useEffect, useState } from 'react';
import { downloadCsv, pairsToCsv } from './csv.js';

export default function ExportPairs({ pairs }) {
  const [message, setMessage] = useState('');
  const empty = pairs.length === 0;

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(''), 3000);
    return () => clearTimeout(timer);
  }, [message]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pairsToCsv(pairs));
      setMessage('Copied to clipboard');
    } catch {
      setMessage('Could not copy. Use Download CSV instead');
    }
  };

  return (
    <div className="saved__export">
      <button type="button" className="saved__action" disabled={empty} onClick={copy}>
        Copy CSV
      </button>
      <button
        type="button"
        className="saved__action"
        disabled={empty}
        onClick={() => downloadCsv(pairs)}
      >
        Download CSV
      </button>
      <p className="saved__hint" role="status">
        {message}
      </p>
    </div>
  );
}
