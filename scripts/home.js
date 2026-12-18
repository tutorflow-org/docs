function createDocsHome(api) {
  const {element, urlFor} = api;
  const expanded = new Set();
  let personal = {bookmarks: [], recent: [], bookmarksOnly: false};
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem('docs-personal') || '{}');
      personal.bookmarks = Array.isArray(saved.bookmarks) ? [...new Set(saved.bookmarks.filter(value => typeof value === 'string'))] : [];
      personal.recent = Array.isArray(saved.recent) ? saved.recent.filter(value => typeof value?.id === 'string' && Number.isFinite(value.time)).slice(0, 100) : [];
      personal.bookmarksOnly = saved.bookmarksOnly === true;
    } catch { /* Personal navigation still works for this page session. */ }
  }
  function save() { try { localStorage.setItem('docs-personal', JSON.stringify(personal)); } catch { /* Storage is optional. */ } }
  restore();
  function bookmarkButton(doc, className = '') {
    const button = element('button', `icon-button bookmark-button ${className}`);
    button.type = 'button'; button.dataset.bookmarkId = doc.data.id;
    button.setAttribute('aria-pressed', String(personal.bookmarks.includes(doc.data.id)));
    button.setAttribute('aria-label', `Закладка: ${doc.data.id}`);
    button.title = personal.bookmarks.includes(doc.data.id) ? 'Убрать из закладок' : 'Добавить в закладки';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 20 20'); icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M4 2.5h12v15l-6-3.5L4 17.5z'); icon.append(path); button.append(icon);
    button.addEventListener('click', event => {
      event.stopPropagation();
      const saved = personal.bookmarks.includes(doc.data.id);
      personal.bookmarks = saved ? personal.bookmarks.filter(id => id !== doc.data.id) : [...personal.bookmarks, doc.data.id];
      save(); api.personalChanged();
      document.querySelectorAll('[data-bookmark-id]').forEach(control => {
        const marked = personal.bookmarks.includes(control.dataset.bookmarkId);
        control.setAttribute('aria-pressed', String(marked)); control.title = marked ? 'Убрать из закладок' : 'Добавить в закладки';
      });
    });
    return button;
  }
  function visit(doc) {
    personal.recent = [{id:doc.data.id, time:Date.now()}, ...personal.recent.filter(entry => entry.id !== doc.data.id)].slice(0, 100);
    save();
  }
  function docCard(doc) {
    const row = element('li', 'card-document');
    const link = api.reference(element('a'), doc);
    link.href = urlFor({doc: doc.key});
    link.append(element('span', 'collection-id', doc.data.id), element('span', 'collection-title', api.title(doc)));
    row.append(link, bookmarkButton(doc, 'card-bookmark'));
    return row;
  }
  function renderHome(container) {
    const docs = api.documents();
    const find = id => docs.find(doc => doc.data.id === id);
    const recent = personal.recent.map(entry => find(entry.id)).filter(Boolean);
    const bookmarks = personal.bookmarks.map(find).filter(Boolean);
    const drafts = docs.filter(doc => doc.data.status === 'черновик').sort(api.compare);
    const activity = api.activity();
    function section(key, title, records, empty, renderRow) {
      const block = element('section', 'home-section'); block.dataset.homeSection = key;
      const heading = element('div', 'home-heading'); heading.append(element('h2', '', title));
      if (records.length > 3) {
        const more = element('button', 'show-all', expanded.has(key) ? 'Свернуть' : `Показать все (${records.length})`);
        more.type = 'button'; more.setAttribute('aria-expanded', String(expanded.has(key)));
        more.addEventListener('click', () => {
          if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
          const scroll = window.scrollY; container.replaceChildren(); renderHome(container); window.scrollTo({top:scroll,behavior:'instant'});
        });
        heading.append(more);
      }
      block.append(heading);
      const list = element('ul', 'collection-list');
      for (const record of expanded.has(key) ? records : records.slice(0,3)) list.append(renderRow(record));
      block.append(records.length ? list : element('p', 'home-empty', empty));
      container.append(block);
      return block;
    }
    section('recent', 'Недавно просмотренные', recent, 'Открытые документы появятся здесь.', docCard);
    section('bookmarks', 'Закладки', bookmarks, 'Отметьте нужные документы флажком.', docCard);
    section('drafts', 'На согласовании', drafts, 'Черновиков пока нет.', docCard);
    const block = section('changed', 'Недавно изменённые', activity.files || [], 'Изменений спецификаций пока нет.', file => {
      const doc = docs.find(entry => entry.key === file.path);
      if (doc) return docCard(doc);
      const row = element('li', 'activity-file');
      row.append(element('span', 'activity-path', file.path), element('span', 'activity-file-status', {A:'Добавлен',M:'Изменён',D:'Удалён',R:'Переименован',C:'Скопирован'}[file.status] || 'Изменён'));
      if (file.previous_path) row.title = `${file.previous_path} → ${file.path}`;
      return row;
    });
    if (activity.commit) {
      const metadata = activity.commit;
      const fullDate = new Date(metadata.date).toLocaleString('ru-RU', {timeZone:'Asia/Krasnoyarsk'});
      const compactDate = new Date(metadata.date).toLocaleString('ru-RU', {timeZone:'Asia/Krasnoyarsk', day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
      const summary = element('div', 'activity-summary');
      summary.title = `${metadata.hash} · ${fullDate} · ${metadata.author} · ${metadata.subject}`;
      const hash = element('span', 'activity-commit', metadata.hash.slice(0,7));
      hash.title = metadata.hash;
      const date = element('time', 'activity-date', compactDate); date.dateTime = metadata.date; date.title = fullDate;
      const author = element('span', 'activity-author', metadata.author); author.title = metadata.author;
      const subject = element('span', 'activity-subject', metadata.subject); subject.title = metadata.subject;
      summary.append(hash, date, author, subject);
      block.querySelector('.home-heading').insertBefore(summary, block.querySelector('.show-all'));
    }
  }
  window.addEventListener('storage', event => { if (event.key === 'docs-personal') {
    restore(); api.personalChanged();
    document.querySelectorAll('[data-bookmark-id]').forEach(control => control.setAttribute('aria-pressed', String(personal.bookmarks.includes(control.dataset.bookmarkId))));
  } });
  const filter = document.getElementById('bookmarks-button');
  filter.addEventListener('click', () => { personal.bookmarksOnly = !personal.bookmarksOnly; save(); api.personalChanged(); });
  function updateFilter() {
    filter.setAttribute('aria-pressed', String(personal.bookmarksOnly));
    filter.title = personal.bookmarksOnly ? 'Все документы' : 'Закладки';
  }
  return {bookmarkButton, visit, docCard, renderHome, updateFilter, isBookmarked: doc => personal.bookmarks.includes(doc.data.id), bookmarksOnly: () => personal.bookmarksOnly};
}
