export const CSV_FILE_NAME = 'relax-color-pairs.csv';

// values are validated hex codes, so no escaping is needed
export function pairsToCsv(pairs) {
  const rows = pairs.map((pair, index) => [index + 1, pair.color1, pair.color2]);
  return [['pair', 'color1', 'color2'], ...rows].map((row) => row.join(',')).join('\r\n') + '\r\n';
}

export function downloadCsv(pairs) {
  const url = URL.createObjectURL(
    new Blob([pairsToCsv(pairs)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = CSV_FILE_NAME;
  link.click();
  // give the browser time to start the download before releasing the URL
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
