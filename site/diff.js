function diffCharacters(before, after) {
  const a = Array.from(before), b = Array.from(after);
  const chunks = [];
  function append(type, text) {
    if (!text) return;
    if (chunks.at(-1)?.type === type) chunks.at(-1).text += text;
    else chunks.push({type, text});
  }
  let first = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first++;
  let lastA = a.length, lastB = b.length;
  while (lastA > first && lastB > first && a[lastA - 1] === b[lastB - 1]) { lastA--; lastB--; }
  append('equal', a.slice(0, first).join(''));
  const x = a.slice(first, lastA), y = b.slice(first, lastB);
  if (!x.length) append('insert', y.join(''));
  else if (!y.length) append('delete', x.join(''));
  else if (x.length * y.length > 2000000) {
    append('delete', x.join('')); append('insert', y.join(''));
  } else {
    const rows = Array.from({length: x.length + 1}, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) rows[i][j] = x[i] === y[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { append('equal', x[i++]); j++; }
      else if (i < x.length && (j === y.length || rows[i + 1][j] >= rows[i][j + 1])) append('delete', x[i++]);
      else append('insert', y[j++]);
    }
  }
  append('equal', a.slice(lastA).join(''));
  return chunks;
}

function alignSequence(before, after) {
  function identity(value) {
    const text = value && typeof value === 'object' ? value.action || value.condition || JSON.stringify(value) : String(value);
    return text.toLocaleLowerCase('ru').replace(/\s+/g, ' ').trim();
  }
  function grams(text) {
    const result = new Map();
    const chars = Array.from(text);
    for (let index = 0; index + 1 < chars.length; index++) {
      const key = chars[index] + chars[index + 1]; result.set(key, (result.get(key) || 0) + 1);
    }
    return result;
  }
  const a = before.map(identity), b = after.map(identity), ga = a.map(grams), gb = b.map(grams);
  function similarity(i, j) {
    if (a[i] === b[j]) return 1;
    if (!a[i] || !b[j]) return 0;
    let common = 0;
    for (const [gram, count] of ga[i]) common += Math.min(count, gb[j].get(gram) || 0);
    return 2 * common / Math.max(1, a[i].length + b[j].length - 2);
  }
  const rows = Array.from({length: a.length + 1}, () => new Float64Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) rows[i][b.length] = rows[i + 1][b.length] - .15;
  for (let j = b.length - 1; j >= 0; j--) rows[a.length][j] = rows[a.length][j + 1] - .15;
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    const score = similarity(i, j);
    rows[i][j] = Math.max(rows[i + 1][j] - .15, rows[i][j + 1] - .15, score >= .45 ? rows[i + 1][j + 1] + score * 2 - .8 : -Infinity);
  }
  const pairs = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const score = i < a.length && j < b.length ? similarity(i, j) : 0;
    if (score >= .45 && Math.abs(rows[i][j] - (rows[i + 1][j + 1] + score * 2 - .8)) < 1e-8) pairs.push({before: i++, after: j++});
    else if (i < a.length && (j === b.length || rows[i + 1][j] >= rows[i][j + 1])) pairs.push({before: i++, after: null});
    else pairs.push({before: null, after: j++});
  }
  return pairs;
}
