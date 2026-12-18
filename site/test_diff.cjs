const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const diff = vm.runInNewContext(fs.readFileSync(__dirname + '/diff.js', 'utf8') + '\ndiffCharacters');
function check(before, after) {
  const chunks = diff(before, after);
  assert.equal(chunks.filter(x => x.type !== 'insert').map(x => x.text).join(''), before);
  assert.equal(chunks.filter(x => x.type !== 'delete').map(x => x.text).join(''), after);
  return chunks;
}
assert.ok(check('нет доступа', 'нет  доступа').some(x => x.type === 'insert' && x.text === ' '));
assert.ok(check('нет  доступа', 'нет доступа').some(x => x.type === 'delete' && x.text === ' '));
assert.ok(check('до\nпосле', 'до\n\nпосле').some(x => x.type === 'insert' && x.text === '\n'));
assert.ok(check('готово.', 'готово!').some(x => x.type === 'insert' && x.text === '!'));
assert.ok(check('🟢 заявка', '🔴 заявка').some(x => x.type === 'insert' && x.text === '🔴'));
check('', 'Новая строка'); check('Удалена строка', ''); check('Без изменений', 'Без изменений');
for (let index = 0; index < 60; index++) {
  const before = Array.from({length:index}, (_, i) => 'аб в\n'[i % 5]).join('');
  check(before, before.slice(0, index / 2) + ' ! ' + before.slice(index / 2 + 2));
}
console.log('Character diff: whitespace, newlines, punctuation, Unicode and reconstruction passed.');
const align = vm.runInNewContext(fs.readFileSync(__dirname + '/diff.js', 'utf8') + '\nalignSequence');
const oldList = ['Автор может отозвать заявку.', 'Отзыв освобождает резерв.', 'История сохраняется.'];
const newList = ['Только автор может отозвать заявку.', 'Причина не запрашивается.', 'Отзыв освобождает весь резерв.', 'История сохраняется.'];
const aligned = align(oldList, newList);
assert.equal(JSON.stringify(aligned.map(x => [x.before, x.after])), JSON.stringify([[0,0],[null,1],[1,2],[2,3]]));
console.log('Sequence alignment: inserted items do not shift unrelated comparisons.');
