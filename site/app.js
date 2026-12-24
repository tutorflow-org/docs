(() => {
  'use strict';
  let {schemas, documents, live, histories = {}, attributions = {}, activity = {commit:null,files:[]}} = JSON.parse(document.getElementById('document-data').textContent);
  const navigation = document.getElementById('navigation');
  const header = document.getElementById('document-header');
  const body = document.getElementById('document-body');
  const toc = document.getElementById('toc');
  const sidebar = document.getElementById('sidebar');
  const searchButton = document.getElementById('search-button');
  const searchDialog = document.getElementById('search-dialog');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const clearSearch = document.getElementById('clear-search');
  const searchSummary = document.getElementById('search-summary');
  const sortButton = document.getElementById('sort-button');
  const sortMenu = document.getElementById('sort-menu');
  const refreshButton = document.getElementById('refresh-button');
  const updateStatus = document.getElementById('update-status');
  const resizer = document.getElementById('sidebar-resizer');
  const metadataKeys = new Set(['id', 'title', 'status', 'area']);
  const collator = new Intl.Collator('ru', {numeric: true, sensitivity: 'base'});
  const expandedGroups = new Map();
  const typeNames = {br: 'business-rules', uc: 'use-cases'};
  let currentDocument = null;
  let sortKey = 'id';
  let normalWidth = 250;
  let framePending = false;
  let etag = null;
  let refreshing = false;
  let updatedAt = Date.now();
  let refreshError = null;
  let renderedQuery = '';
  let activeTerms = [];

  const features = createDocumentFeatures({layout: positionPageControls, renderValue, urlFor, header, body, toc, documents: () => documents, schemas: () => schemas, current: () => currentDocument, title: documentTitle, records: textRecords, highlight: appendHighlighted, live: () => live, histories: () => histories, attributions: () => attributions, terms: () => activeTerms});

  const home = createDocsHome({urlFor, documents: () => documents, activity: () => activity, compare: compareDocuments, title: documentTitle, reference: features.reference, personalChanged() {
    renderNavigation();
    const params = new URLSearchParams(location.hash.slice(1));
    if (!currentDocument && (params.get('folder') || '') === '') route(true);
  }});

  function urlFor(params) {
    const route = new URLSearchParams(params);
    if (route.has('doc')) route.set('doc', docsPath(route.get('doc')));
    return '#' + route.toString();
  }

  function navigationDepth() {
    return history.state?.docsNavigationDepth ?? 0;
  }

  function pushRoute(url) {
    history.replaceState({...history.state, docsScrollY: window.scrollY}, '', location.href);
    history.pushState({docsNavigationDepth: navigationDepth() + 1}, '', url);
  }

  function documentTitle(doc) {
    return doc.data.title ?? doc.data.id;
  }

  function compareDocuments(a, b) {
    const av = sortKey === 'title' ? documentTitle(a) : a.data[sortKey] ?? '';
    const bv = sortKey === 'title' ? documentTitle(b) : b.data[sortKey] ?? '';
    return collator.compare(av, bv) || collator.compare(a.data.id, b.data.id);
  }

  function group(label, key, count) {
    const details = element('details');
    details.open = expandedGroups.get(key) ?? true;
    const summary = element('summary');
    const chevron = svgElement('svg', {viewBox: '0 0 16 16', class: 'nav-chevron', 'aria-hidden': 'true'}, svgElement('path', {d: 'M6 3.5 10 8 6 12.5'}));
    summary.append(chevron, element('span', 'nav-group-label', label));
    summary.title = label;
    summary.append(element('span', 'nav-count', String(count)));
    details.append(summary);
    details.addEventListener('toggle', () => {
      if (details.isConnected) expandedGroups.set(key, details.open);
    });
    const children = element('div', 'nav-children');
    details.append(children);
    return {details, children};
  }

  function appendDocument(container, doc) {
    const link = element('a', 'document-link');
    link.href = urlFor({doc: doc.key});
    link.title = `${doc.data.id} — ${documentTitle(doc)}`;
    if (currentDocument?.key === doc.key) link.setAttribute('aria-current', 'page');
    link.append(element('span', 'link-id', doc.data.id));
    if ('title' in doc.data) link.append(element('span', 'link-title', doc.data.title ?? 'Не заполнено'));
    const row = element('div', 'nav-document');
    row.append(link, home.bookmarkButton(doc, 'nav-bookmark'));
    container.append(row);
  }

  function renderNavigation() {
    navigation.replaceChildren();
    home.updateFilter();
    if (home.bookmarksOnly()) {
      const saved = documents.filter(home.isBookmarked).sort(compareDocuments);
      if (!saved.length) navigation.append(element('p', 'nav-empty', 'Нет закладок'));
      saved.forEach(doc => appendDocument(navigation, doc));
      return;
    }
    const root = {folders: new Map(), docs: []};
    if (!documents.length) { navigation.append(element('p', 'nav-empty', 'Пока нет спецификаций.')); return; }
    for (const doc of documents) {
      let node = root;
      for (const folder of docsPath(doc.key).split('/').slice(0, -1)) {
        if (!node.folders.has(folder)) node.folders.set(folder, {folders: new Map(), docs: []});
        node = node.folders.get(folder);
      }
      node.docs.push(doc);
    }
    function count(node) { return node.docs.length + [...node.folders.values()].reduce((sum, child) => sum + count(child), 0); }
    function render(node, parent, prefix) {
      for (const [name, child] of node.folders) {
        const path = prefix ? `${prefix}/${name}` : name;
        const folder = group(name, path, count(child));
        parent.append(folder.details);
        render(child, folder.children, path);
      }
      const entries = [...node.docs].sort(compareDocuments);
      if (['area', 'status'].includes(sortKey)) {
        const groups = new Map();
        for (const doc of entries) {
          const label = doc.data[sortKey] ?? (sortKey === 'area' ? 'Без области' : 'Без статуса');
          if (!groups.has(label)) groups.set(label, []);
          groups.get(label).push(doc);
        }
        for (const [label, docs] of groups) {
          const inner = group(label, `${prefix}-${sortKey}-${label}`, docs.length);
          parent.append(inner.details);
          docs.forEach(doc => appendDocument(inner.children, doc));
        }
      } else entries.forEach(doc => appendDocument(parent, doc));
    }
    render(root, navigation, '');
  }

  function renderValue(container, value, schema, path) {
    if (value === null) {
      container.append(element('p', '', 'Не заполнено'));
      return;
    }
    if (Array.isArray(value)) {
      if (!value.length) {
        container.append(element('p', '', 'Нет'));
        return;
      }
      const structured = schema.items.type === 'object';
      const references = path === 'related_rules' || path === 'business_rules';
      const ordered = structured || path === 'requirements';
      const list = element(ordered ? 'ol' : 'ul', structured ? 'structured-list' : references ? 'reference-list' : 'text-list');
      for (const [index, item] of value.entries()) {
        const row = element('li');
        if (structured) {
          const fields = element('dl', 'record-fields');
          for (const [key, nestedValue] of Object.entries(item)) {
            const property = schema.items.properties[key];
            const field = element('div', 'record-field');
            const label = element('dt', '', property.title);
            const description = element('dd');
            renderValue(description, nestedValue, property, `${path}.${index}.${key}`);
            field.append(label, description);
            fields.append(field);
          }
          row.append(fields);
        } else {
          row.dataset.searchPath = `${path}.${index}`;
          const referenced = references && documents.find(doc => doc.data.id === item);
          if (referenced) {
            const link = element('a', 'reference-link');
            link.href = urlFor({doc: referenced.key});
            features.reference(link, referenced);
            appendHighlighted(link, String(item), activeTerms);
            row.append(link);
          } else {
            features.appendReferences(row, String(item), activeTerms);
          }
        }
        list.append(row);
      }
      container.append(list);
      return;
    }
    const paragraph = element('p');
    paragraph.dataset.searchPath = path;
    const stepRef = path.endsWith('.at') && /^steps\.(\d+)(?:\.(action|response))?$/.exec(String(value));
    if (stepRef && currentDocument?.data.steps?.[Number(stepRef[1])]) {
      const link = element('a', 'inline-reference', `Шаг ${Number(stepRef[1]) + 1} · ${stepRef[2] === 'action' ? 'действие участника' : 'ответ системы'}`);
      link.href = urlFor({doc: currentDocument.key, section: 'steps', match: String(value)}); paragraph.append(link);
    } else features.appendReferences(paragraph, String(value), activeTerms);
    container.append(paragraph);
  }

  function breadcrumb(parts) {
    const nav = element('nav', 'breadcrumb');
    nav.setAttribute('aria-label', 'Путь документа');
    for (const [index, part] of parts.entries()) {
      if (index) nav.append(element('span', 'divider', '/'));
      const link = element('a', '', part.label);
      link.href = urlFor(part.params);
      if (part.current) link.setAttribute('aria-current', 'page');
      nav.append(link);
    }
    return nav;
  }

  function pathParts(path, isFile = false) {
    const parts = [{label: 'Главная', params: {folder: ''}}];
    const segments = (isFile ? docsPath(path) : path).split('/').filter(Boolean);
    segments.forEach((label, index) => {
      const value = segments.slice(0, index + 1).join('/');
      parts.push({label, params: isFile && index === segments.length - 1 ? {doc: path} : {folder: value}});
    });
    parts.at(-1).current = true;
    return parts;
  }

  function clearContent() {
    features.hidePreview();
    features.hideHistory();
    features.clearVisuals();
    header.replaceChildren();
    body.replaceChildren();
    toc.replaceChildren();
  }

  function renderDocument(doc) {
    const visited = currentDocument?.key !== doc.key;
    currentDocument = doc;
    if (visited) home.visit(doc);
    const schema = schemas[doc.kind];
    document.title = 'Docs';
    clearContent();
    header.append(breadcrumb(pathParts(doc.key, true)));
    const identifier = element('div', 'document-id');
    identifier.id = 'field-id';
    appendHighlighted(identifier, doc.data.id, activeTerms);
    header.append(identifier);
    if ('title' in doc.data) {
      const title = element('h1');
      title.id = 'field-title';
      appendHighlighted(title, doc.data.title ?? 'Не заполнено', activeTerms);
      const titleRow = element('div', 'document-title-row');
      titleRow.append(title, home.bookmarkButton(doc, 'active-bookmark'));
      header.append(titleRow);
    }
    const metadata = element('div', 'metadata');
    if ('status' in doc.data) {
      const statusClass = doc.data.status === 'согласовано' ? 'approved' : '';
      const status = element('span', `status ${statusClass}`);
      status.id = 'field-status';
      appendHighlighted(status, doc.data.status ?? 'Не заполнено', activeTerms);
      const item = element('span', 'metadata-item');
      item.append(element('span', 'metadata-label', 'Статус:'), status);
      metadata.append(item);
    }
    if ('area' in doc.data) {
      const area = element('span', 'metadata-area');
      area.append(element('span', 'metadata-label', 'Область:'));
      const areaValue = element('span', 'area-chip');
      areaValue.id = 'field-area';
      appendHighlighted(areaValue, doc.data.area ?? 'Не заполнено', activeTerms);
      area.append(areaValue);
      metadata.append(area);
    }
    if (metadata.childElementCount) header.append(metadata);
    for (const [key, value] of Object.entries(doc.data)) {
      if (metadataKeys.has(key) || ['related_rules', 'business_rules'].includes(key)) continue;
      const property = schema.properties[key];
      const section = element('section', 'field-section');
      section.id = `field-${key}`;
      section.dataset.field = key;
      const heading = element('div', 'field-heading');
      heading.append(element('h2', '', property.title));
      section.append(heading);
      const content = element('div', 'field-content');
      renderValue(content, value, property, key);
      section.append(content);
      body.append(section);
      const link = element('a', 'toc-link', property.title);
      link.href = urlFor({doc: doc.key, section: key, ...(renderedQuery ? {q: renderedQuery} : {})});
      link.dataset.section = key;
      toc.append(link);
    }
    features.render(doc);
    renderNavigation();
    markCurrentSection();
  }

  function renderCollection(folder = '') {
    currentDocument = null;
    clearContent();
    document.querySelector('.contents').hidden = true;
    const title = folder.split('/').at(-1) || 'Главная';
    document.title = 'Docs';
    if (folder) header.append(breadcrumb(pathParts(folder)));
    header.append(element('h1', '', title));
    if (!folder) { home.renderHome(body); renderNavigation(); return; }
    const items = documents.filter(doc => !folder || docsPath(doc.key).startsWith(folder + '/')).sort(compareDocuments);
    const list = element('ul', 'collection-list');
    for (const doc of items) list.append(home.docCard(doc));
    body.append(items.length ? list : element('p', 'empty-state', 'Документов пока нет'));
    renderNavigation();
  }

  function markCurrentSection() {
    const sections = [...body.querySelectorAll('.field-section')];
    if (!sections.length) return;
    let active = sections[0].id.slice(6);
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= 125) active = section.id.slice(6);
    }
    if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3) active = sections.at(-1).id.slice(6);
    for (const link of toc.querySelectorAll('a')) {
      if (link.dataset.section === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  function route(forceRender = false) {
    const back = document.querySelector('.back-button');
    if (back) {
      back.disabled = navigationDepth() === 0;
      back.hidden = back.disabled;
    }
    const params = new URLSearchParams(location.hash.slice(1));
    const query = params.get('q') || '';
    const queryChanged = query !== renderedQuery;
    renderedQuery = query;
    activeTerms = searchTerms(query);
    if (!params.size) { renderCollection(''); return; }
    if (params.has('folder') || params.has('collection') || params.has('kind')) {
      let folder = params.get('folder') ?? (params.get('collection') === 'examples' ? 'examples' : typeNames[params.get('kind')] || '');
      if (folder && !documents.some(doc => docsPath(doc.key).startsWith(folder + '/'))) {
        const relative = docsPath(folder);
        if (relative !== folder) {
          folder = relative;
          history.replaceState(history.state, '', urlFor({folder}));
        }
      }
      renderCollection(folder);
      if (!forceRender) window.scrollTo({top: history.state?.docsScrollY ?? 0, behavior: 'instant'});
      return;
    }
    const requested = params.get('doc');
    const doc = documents.find(entry => docsPath(entry.key) === requested) || documents.find(entry => entry.key === requested) || documents[0];
    if (doc && requested && requested !== docsPath(doc.key)) {
      params.set('doc', docsPath(doc.key));
      history.replaceState(history.state, '', '#' + params.toString());
    }
    if (!doc) {
      renderCollection('');
      return;
    }
    const changed = currentDocument?.key !== doc.key;
    if (changed || forceRender || queryChanged) renderDocument(doc);
    if (forceRender) return;
    const section = params.get('section');
    const match = params.get('match');
    const matchedNode = match ? [...body.querySelectorAll('[data-search-path]')].find(node => node.dataset.searchPath === match && node.getClientRects().length) : null;
    const sectionNode = section ? document.getElementById(`field-${section}`) : null;
    const target = match ? (matchedNode || sectionNode)?.querySelector('mark') || matchedNode || sectionNode : sectionNode;
    if (target) {
      document.querySelectorAll('mark.source-highlight').forEach(mark => mark.replaceWith(...mark.childNodes));
      if (match) {
        const text = target.querySelector?.('.diff-after') || target;
        const mark = element('mark', 'source-highlight');
        mark.append(...[...text.childNodes].filter(node => !node.classList?.contains('line-commit'))); text.prepend(mark);
        target.setAttribute('tabindex', '-1'); target.focus({preventScroll: true});
        setTimeout(() => { if (mark.isConnected) mark.replaceWith(...mark.childNodes); }, 5500);
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({behavior: changed || reduced ? 'instant' : 'smooth', block: match ? 'center' : 'start'});
    } else {
      window.scrollTo({top: history.state?.docsScrollY ?? 0, behavior: 'instant'});
    }
  }

  function foldText(text) {
    return String(text).normalize('NFC').toLocaleLowerCase('ru').replaceAll('ё', 'е');
  }

  function searchTerms(query) {
    return [...new Set(foldText(query).trim().split(/\s+/).filter(Boolean))];
  }

  function matchRanges(text, terms) {
    const original = String(text).normalize('NFC');
    const folded = foldText(original);
    const positions = [];
    if (folded.length !== original.length) {
      let offset = 0;
      for (const character of original) {
        const normalized = foldText(character);
        for (let index = 0; index < normalized.length; index += 1) {
          positions.push([offset, offset + character.length]);
        }
        offset += character.length;
      }
    }
    const ranges = [];
    for (const term of terms) {
      let start = folded.indexOf(term);
      while (start !== -1) {
        const end = start + term.length;
        ranges.push(positions.length ? [positions[start][0], positions[end - 1][1]] : [start, end]);
        start = folded.indexOf(term, start + term.length);
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const range of ranges) {
      const previous = merged.at(-1);
      if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
      else merged.push([...range]);
    }
    return merged;
  }

  function appendHighlighted(container, value, terms) {
    const text = String(value).normalize('NFC');
    let position = 0;
    for (const [start, end] of matchRanges(text, terms)) {
      container.append(document.createTextNode(text.slice(position, start)));
      container.append(element('mark', '', text.slice(start, end)));
      position = end;
    }
    container.append(document.createTextNode(text.slice(position)));
  }

  function textRecords(doc) {
    const records = [];
    function collect(value, field, label, property, path) {
      if (value === null) return;
      if (Array.isArray(value)) {
        for (const [index, item] of value.entries()) collect(item, field, label, property.items, `${path}.${index}`);
      } else if (typeof value === 'object') {
        for (const [key, nested] of Object.entries(value)) {
          const nestedProperty = property.properties[key];
          collect(nested, field, `${label} · ${nestedProperty.title}`, nestedProperty, `${path}.${key}`);
        }
      } else {
        records.push({field, label, path, value: String(value)});
      }
    }
    for (const [key, value] of Object.entries(doc.data)) {
      const property = schemas[doc.kind].properties[key];
      collect(value, key, property.title, property, key);
    }
    return records;
  }

  function openSearch() {
    closeSortMenu();
    searchInput.value = '';
    renderSearchResults();
    searchDialog.showModal();
    searchInput.focus();
  }

  function selectSearchResult(doc, record) {
    const params = {doc: doc.key, section: record.field, match: record.path, q: searchInput.value.trim()};
    pushRoute(urlFor(params));
    searchDialog.close();
    route();
    document.getElementById('content').focus({preventScroll: true});
  }

  function renderSearchResults() {
    const query = searchInput.value.trim();
    const terms = searchTerms(query);
    searchResults.replaceChildren();
    clearSearch.hidden = searchInput.value.length === 0;
    if (!terms.length) {
      searchSummary.textContent = 'Введите текст для поиска';
      return;
    }
    const results = [];
    for (const doc of documents) {
      const records = textRecords(doc);
      const fullText = foldText(records.map(record => record.value).join(' '));
      if (!terms.every(term => fullText.includes(term))) continue;
      const matches = records.filter(record => matchRanges(record.value, terms).length);
      const title = foldText(documentTitle(doc));
      const id = foldText(doc.data.id);
      const score = (title.includes(foldText(query)) ? 100 : 0)
        + (id.includes(foldText(query)) ? 120 : 0)
        + terms.filter(term => title.includes(term)).length * 10;
      results.push({doc, matches, score});
    }
    results.sort((a, b) => b.score - a.score || collator.compare(a.doc.data.id, b.doc.data.id));
    searchSummary.textContent = results.length ? `Документов — ${results.length}` : 'Совпадений нет';
    for (const {doc, matches} of results) {
      const bodyMatches = matches.filter(record => !metadataKeys.has(record.field));
      const record = (bodyMatches.length ? bodyMatches : matches)[0];
      const count = matches.reduce((total, item) => total + matchRanges(item.value, terms).length, 0);
      const card = element('button', 'search-result');
      card.type = 'button';
      card.dataset.document = doc.key;
      const top = element('span', 'search-result-top');
      const identifier = element('span', 'search-result-id');
      appendHighlighted(identifier, doc.data.id, terms);
      top.append(identifier, element('span', 'search-result-count', `Совпадений — ${count}`));
      card.append(top);
      const title = element('span', 'search-result-title');
      appendHighlighted(title, documentTitle(doc), terms);
      card.append(title);
      const metadata = element('span', 'search-result-meta');
      if (doc.data.status) {
        const status = element('span', 'metadata-item');
        status.append(element('span', 'metadata-label', 'Статус:'), element('span', doc.data.status === 'согласовано' ? 'search-status approved' : 'search-status', doc.data.status));
        metadata.append(status);
      }
      if (doc.data.area) {
        const area = element('span', 'metadata-item');
        area.append(element('span', 'metadata-label', 'Область:'), element('span', 'area-chip', doc.data.area));
        metadata.append(area);
      }
      if (metadata.childElementCount) card.append(metadata);
      const preview = element('span', 'search-snippet');
      preview.append(element('span', 'search-field', record.label));
      const text = record.value.normalize('NFC');
      const firstMatch = matchRanges(text, terms)[0];
      const start = Math.max(0, firstMatch[0] - 65);
      const end = Math.min(text.length, Math.max(start + 230, firstMatch[1] + 35));
      if (start) preview.append(document.createTextNode('…'));
      appendHighlighted(preview, text.slice(start, end), terms);
      if (end < text.length) preview.append(document.createTextNode('…'));
      card.append(preview);
      card.addEventListener('click', () => selectSearchResult(doc, record));
      searchResults.append(card);
    }
  }

  function saveNavigationPreferences() {
    try {
      localStorage.setItem('docs-navigation', JSON.stringify({sortKey, normalWidth}));
    } catch { /* Хранилище браузера необязательно для работы страницы. */ }
  }

  function updateWidth(width) {
    normalWidth = Math.max(220, Math.min(440, width));
    document.documentElement.style.setProperty('--sidebar-width', `${normalWidth}px`);
    resizer.setAttribute('aria-valuenow', String(normalWidth));
    positionPageControls();
  }

  function positionPageControls() {
    const bounds = document.getElementById('content').getBoundingClientRect();
    const narrow = window.matchMedia('(max-width:600px)').matches;
    const leftEdge = narrow ? 12 : sidebar.getBoundingClientRect().right + 2;
    const textLeft = bounds.left + (narrow ? 22 : 32);
    const textRight = bounds.right - (narrow ? 22 : 32);
    const back = document.querySelector('.back-button');
    const up = document.getElementById('scroll-top');
    if (narrow) back.style.top = `${bounds.top + window.scrollY + 22}px`;
    else back.style.removeProperty('top');
    back.style.left = `${Math.max(leftEdge, textLeft - (narrow ? 48 : 56))}px`;
    up.style.left = `${Math.min(window.innerWidth - 48, textRight + 20)}px`;
    up.hidden = window.scrollY < 480;
  }

  function closeSortMenu(returnFocus = false) {
    sortMenu.hidden = true;
    sortButton.setAttribute('aria-expanded', 'false');
    if (returnFocus) sortButton.focus();
  }

  function updateTimestamp() {
    if (refreshError) {
      updateStatus.textContent = 'Ошибка обновления';
      updateStatus.title = refreshError;
      refreshButton.title = refreshError;
      return;
    }
    const seconds = Math.max(0, Math.floor((Date.now() - updatedAt) / 1000));
    const age = seconds < 2 ? 'только что' : seconds < 60 ? `${seconds} с назад` : `${Math.floor(seconds / 60)} мин назад`;
    updateStatus.textContent = `Обновлено ${age}`;
    updateStatus.removeAttribute('title');
    refreshButton.title = 'Обновить документы';
  }

  async function refreshDocuments(force = false) {
    if (refreshing) return;
    if (!live) {
      if (force) location.reload();
      return;
    }
    refreshing = true;
    refreshButton.classList.add('busy');
    refreshButton.disabled = true;
    try {
      const response = await fetch('/__documents', {
        headers: etag && !force ? {'If-None-Match': etag} : {}, cache: 'no-cache',
      });
      if (response.status !== 304) {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Ошибка чтения YAML');
        const scroll = window.scrollY;
        const activityChanged = JSON.stringify(activity) !== JSON.stringify(payload.activity);
        activity = payload.activity || {commit:null,files:[]};
        const changed = JSON.stringify(documents) !== JSON.stringify(payload.documents) || JSON.stringify(schemas) !== JSON.stringify(payload.schemas);
        schemas = payload.schemas;
        documents = payload.documents;
        etag = response.headers.get('ETag');
        if (changed || (activityChanged && !currentDocument)) {
          route(true);
          if (searchDialog.open) renderSearchResults();
          window.scrollTo({top: scroll, behavior: 'instant'});
          markCurrentSection();
        }
        updatedAt = Date.now();
      } else if (force) {
        updatedAt = Date.now();
      }
      refreshError = null;
    } catch (error) {
      refreshError = error.message;
    } finally {
      refreshing = false;
      refreshButton.classList.remove('busy');
      refreshButton.disabled = false;
      updateTimestamp();
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem('docs-navigation') || '{}');
    if (['id', 'title', 'status', 'area'].includes(saved.sortKey)) sortKey = saved.sortKey;
    if (Number.isFinite(saved.normalWidth)) updateWidth(saved.normalWidth);
  } catch { /* Используются исходные настройки. */ }
  for (const button of sortMenu.querySelectorAll('button')) button.setAttribute('aria-checked', String(button.dataset.sort === sortKey));

  document.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link && link.hash && link.origin === location.origin && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      if (link.classList.contains('skip-link')) return;
      event.preventDefault();
      if (location.hash !== link.hash) pushRoute(link.hash);
      route();
    }
    if (!event.target.closest('.sort-control')) closeSortMenu();
  });
  document.getElementById('collapse-all-button').addEventListener('click', () => {
    for (const folder of navigation.querySelectorAll('details[open]')) folder.open = false;
  });
  sortButton.addEventListener('click', () => {
    const open = sortMenu.hidden;
    sortMenu.hidden = !open;
    sortButton.setAttribute('aria-expanded', String(open));
    if (open) sortMenu.querySelector('[aria-checked=true]').focus();
  });
  sortMenu.addEventListener('click', event => {
    const button = event.target.closest('[data-sort]');
    if (!button) return;
    sortKey = button.dataset.sort;
    for (const entry of sortMenu.querySelectorAll('button')) entry.setAttribute('aria-checked', String(entry === button));
    renderNavigation();
    if (!currentDocument) route(true);
    saveNavigationPreferences();
    closeSortMenu(true);
  });
  sortMenu.addEventListener('keydown', event => {
    const buttons = [...sortMenu.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      buttons[(index + delta + buttons.length) % buttons.length].focus();
    }
  });
  resizer.addEventListener('pointerdown', event => {
    document.body.classList.add('resizing');
    resizer.setPointerCapture(event.pointerId);
  });
  resizer.addEventListener('pointermove', event => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    updateWidth(event.clientX - sidebar.getBoundingClientRect().left);
  });
  function finishResize() {
    document.body.classList.remove('resizing');
    saveNavigationPreferences();
  }
  resizer.addEventListener('pointerup', finishResize);
  resizer.addEventListener('pointercancel', finishResize);
  resizer.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') updateWidth(220);
    else if (event.key === 'End') updateWidth(440);
    else updateWidth(normalWidth + (event.key === 'ArrowRight' ? 16 : -16));
    saveNavigationPreferences();
  });
  document.getElementById('back-button').addEventListener('click', () => history.back());
  document.getElementById('scroll-top').addEventListener('click', () => window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'}));
  window.addEventListener('resize', positionPageControls);
  refreshButton.addEventListener('click', () => refreshDocuments(true));
  window.addEventListener('hashchange', () => route());
  window.addEventListener('popstate', () => route());
  window.addEventListener('scroll', () => {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => { markCurrentSection(); positionPageControls(); framePending = false; });
  }, {passive: true});
  searchButton.addEventListener('click', () => {
    if (searchDialog.open) searchDialog.close();
    else openSearch();
  });
  document.getElementById('close-search').addEventListener('click', () => searchDialog.close());
  searchDialog.addEventListener('close', () => {
    searchInput.value = '';
    renderSearchResults();
  });
  clearSearch.addEventListener('click', () => {
    searchInput.value = '';
    renderSearchResults();
    searchInput.focus();
  });
  searchDialog.addEventListener('click', event => {
    const bounds = searchDialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) searchDialog.close();
  });
  searchInput.addEventListener('input', renderSearchResults);
  searchDialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      searchDialog.close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const buttons = [...searchResults.querySelectorAll('button')];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = index === -1 ? (delta > 0 ? 0 : buttons.length - 1) : (index + delta + buttons.length) % buttons.length;
    buttons[next].focus();
  });
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') searchResults.querySelector('button')?.click();
  });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (searchDialog.open) searchDialog.close();
      else openSearch();
    }
    if (event.key === 'Escape' && !event.defaultPrevented && !sortMenu.hidden) closeSortMenu(true);
  });
  route();
  positionPageControls();
  updateTimestamp();
  window.setInterval(updateTimestamp, 1000);
  if (live && ['http:', 'https:'].includes(location.protocol)) {
    refreshDocuments();
    window.setInterval(() => refreshDocuments(), 2000);
  }
})();
