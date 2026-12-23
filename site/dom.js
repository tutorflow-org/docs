// Небольшие общие функции DOM; без HTML-строк и внешних зависимостей.
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(tag, attributes = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function createIconButton(label, path, className = '') {
  const button = element('button', `icon-button ${className}`.trim());
  button.type = 'button'; button.title = label; button.setAttribute('aria-label', label);
  button.append(svgElement('svg', {viewBox: '0 0 20 20', 'aria-hidden': 'true'}, svgElement('path', {d: path})));
  return button;
}

function docsPath(path) {
  return path === 'docs' ? '' : path.replace(/^docs\//, '');
}

function commitCaption(metadata) {
  const date = new Date(metadata.date).toLocaleDateString('ru-RU', {timeZone: 'Asia/Krasnoyarsk'});
  return `${date} · ${metadata.author || 'Автор не указан'}`;
}

function commitTooltip(metadata) {
  const date = new Date(metadata.date).toLocaleString('ru-RU', {timeZone: 'Asia/Krasnoyarsk'});
  return [metadata.hash, date, metadata.author || 'Автор не указан', metadata.subject, metadata.description].filter(Boolean).join('\n');
}
