function createDocumentFeatures(api) {
  const {element, urlFor, header, body, toc} = api;
  const preview = element('div', 'document-preview');
  preview.id = 'document-preview';
  preview.setAttribute('role', 'region');
  preview.setAttribute('aria-label', 'Предпросмотр документа');
  preview.hidden = true;
  document.body.append(preview);
  let previewTimer, leaveTimer, previewAnchor;
  let viewDocumentKey = null, historyOn = false, selectedRevision = null, historyRequest = 0;
  const historyToolbar = element('div', 'history-popover');
  historyToolbar.hidden = true;
  historyToolbar.setAttribute('role', 'region');
  historyToolbar.setAttribute('aria-label', 'История изменений');
  document.body.append(historyToolbar);
  let fullMode = false, fullView = null, historyAnchor = null;
  let historyShowTimer, historyHideTimer, loadedHistoryKey = null;
  let currentAttribution = {};
  function hideHistory() {
    clearTimeout(historyShowTimer); clearTimeout(historyHideTimer);
    historyToolbar.hidden = true;
    historyAnchor?.removeAttribute('aria-describedby'); historyAnchor = null;
  }
  historyToolbar.id = 'commit-history-preview';
  function showHistory(button, doc) {
    clearTimeout(historyShowTimer); clearTimeout(historyHideTimer);
    historyShowTimer = setTimeout(() => {
      if (!button.isConnected) return;
      historyAnchor = button; button.setAttribute('aria-describedby', historyToolbar.id);
      historyToolbar.hidden = false;
      const bounds = button.getBoundingClientRect();
      historyToolbar.style.left = `${Math.max(12, Math.min(innerWidth - 360, bounds.right - 348))}px`;
      historyToolbar.style.top = `${Math.min(bounds.bottom + 10, innerHeight - 200)}px`;
      if (loadedHistoryKey !== doc.key) loadHistory(doc);
    }, 350);
  }
  function historyAnchorEvents(control) {
    control.addEventListener('pointerenter', () => showHistory(control, api.current()));
    control.addEventListener('pointerleave', event => {
      clearTimeout(historyShowTimer);
      if (!historyToolbar.contains(event.relatedTarget) && document.activeElement !== control) historyHideTimer = setTimeout(hideHistory, 180);
    });
    control.addEventListener('focusin', () => showHistory(control, api.current()));
    control.addEventListener('focusout', event => { if (!historyToolbar.contains(event.relatedTarget)) hideHistory(); });
  }
  historyToolbar.addEventListener('pointerenter', () => clearTimeout(historyHideTimer));
  historyToolbar.addEventListener('pointerleave', hideHistory);
  window.addEventListener('scroll', hideHistory, {passive: true});
  window.addEventListener('resize', hideHistory);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') hideHistory(); });
  const sectionViews = new Set();
  const diagramFields = new Set(['steps', 'alternatives', 'failures']);
  let previewSerial = 0, diagramSerial = 0;
  const diagramObservers = [];
  function clearDiagrams() { for (const observer of diagramObservers.splice(0)) observer.disconnect(); }

  function hidePreview() {
    clearTimeout(previewTimer);
    clearTimeout(leaveTimer);
    previewSerial += 1;
    preview.hidden = true;
    previewAnchor?.removeAttribute('aria-describedby');
    previewAnchor = null;
  }
  function reference(link, doc) {
    link.dataset.previewDocument = doc.key;
    return link;
  }
  function showPreview(link) {
    const doc = api.documents().find(item => item.key === link.dataset.previewDocument);
    if (!doc || !link.isConnected) return;
    preview.replaceChildren();
    const heading = element('a', 'preview-heading');
    heading.href = urlFor({doc: doc.key});
    heading.append(element('span', 'document-id', doc.data.id), element('strong', '', api.title(doc)));
    preview.append(heading);
    const meta = element('div', 'preview-meta');
    for (const [label, value, className] of [['Статус:', doc.data.status, 'status' + (doc.data.status === 'согласовано' ? ' approved' : '')], ['Область:', doc.data.area, 'area-chip']]) {
      if (!value) continue;
      const item = element('span', 'metadata-item');
      item.append(element('span', 'metadata-label', label), element('span', className, value));
      item.lastElementChild.title = value;
      meta.append(item);
    }
    preview.append(meta);
    const excerpt = doc.kind === 'br' ? doc.data.requirements?.[0] : doc.data.goal;
    if (excerpt) preview.append(element('p', '', excerpt));
    preview.hidden = false;
    previewAnchor = link;
    link.setAttribute('aria-describedby', preview.id);
    const bounds = link.getBoundingClientRect();
    const width = preview.getBoundingClientRect().width;
    preview.style.left = `${Math.max(12, Math.min(innerWidth - width - 12, bounds.left))}px`;
    const height = preview.getBoundingClientRect().height;
    const top = bounds.bottom + 10 + height <= innerHeight - 12 ? bounds.bottom + 10 : bounds.top - height - 10;
    preview.style.top = `${Math.max(12, top)}px`;
  }
  function schedulePreview(link) {
    hidePreview();
    const serial = previewSerial;
    previewTimer = setTimeout(() => { if (serial === previewSerial) showPreview(link); }, 650);
  }
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    const link = event.target.closest('a[data-preview-document]');
    if (link && !link.contains(event.relatedTarget)) schedulePreview(link);
  });
  document.addEventListener('pointerout', event => {
    const link = event.target.closest('a[data-preview-document]');
    if (link && !link.contains(event.relatedTarget) && document.activeElement !== link) {
      clearTimeout(previewTimer);
      leaveTimer = setTimeout(hidePreview, 180);
    }
  });
  document.addEventListener('focusin', event => {
    const link = event.target.closest('a[data-preview-document]');
    if (link) schedulePreview(link);
  });
  document.addEventListener('focusout', event => {
    if (event.target.closest('a[data-preview-document]') && !preview.contains(event.relatedTarget)) hidePreview();
  });
  preview.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
  preview.addEventListener('pointerleave', hidePreview);
  document.addEventListener('click', hidePreview);
  window.addEventListener('scroll', () => {
    const focused = document.activeElement?.closest('a[data-preview-document]');
    hidePreview();
    if (focused?.isConnected) {
      const bounds = focused.getBoundingClientRect();
      if (bounds.top >= 0 && bounds.bottom <= innerHeight) schedulePreview(focused);
    }
  }, {passive: true});
  window.addEventListener('resize', hidePreview);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') hidePreview(); });

  function sourceLink(doc, path, text, className = '') {
    const link = element('a', className, text ?? 'Не заполнено');
    link.href = urlFor({doc: doc.key, section: path.split('.')[0], match: path});
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const field = link.closest('.field-section[data-field]')?.dataset.field || path.split('.')[0];
      const changed = fullMode || sectionViews.has(field);
      fullMode = false;
      sectionViews.delete(field);
      if (changed) applyPresentation(api.current());
    });
    return link;
  }
  function connectFlow(container, edges) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'flow-connectors');
    svg.setAttribute('aria-hidden', 'true');
    const id = `flow-tip-${++diagramSerial}`;
    const defs = document.createElementNS(ns, 'defs');
    const marker = document.createElementNS(ns, 'marker');
    for (const [key, value] of Object.entries({id, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '7', markerHeight: '7', orient: 'auto'})) marker.setAttribute(key, value);
    const tip = document.createElementNS(ns, 'path');
    tip.setAttribute('d', 'M1 1 7 4 1 7');
    marker.append(tip); defs.append(marker); svg.append(defs);
    container.prepend(svg);
    function draw() {
      if (!container.isConnected) return;
      svg.querySelectorAll(':scope>path').forEach(path => path.remove());
      const base = container.getBoundingClientRect();
      if (!base.width || !base.height) return;
      const gap = 7 * base.width / (container.offsetWidth || base.width);
      svg.setAttribute('viewBox', `0 0 ${base.width} ${base.height}`);
      for (const [from, to, direction] of edges) {
        const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
        const side = direction === true && b.left > a.right;
        const lateral = direction === 'left' || direction === 'right';
        let x1 = (lateral ? (direction === 'left' ? a.left : a.right) : side ? a.right : a.left + a.width / 2) - base.left;
        let y1 = (side || lateral ? a.top + a.height / 2 : a.bottom) - base.top;
        let x2 = (lateral ? (direction === 'left' ? b.right : b.left) : side ? b.left : b.left + b.width / 2) - base.left;
        let y2 = (side || lateral ? b.top + b.height / 2 : b.top) - base.top;
        if (lateral) { x1 += direction === 'left' ? -gap : gap; x2 += direction === 'left' ? gap : -gap; }
        else if (side) { x1 += gap; x2 -= gap; }
        else { y1 += gap; y2 -= gap; }
        const tolerance = .75 * base.width / (container.offsetWidth || base.width);
        if (Math.abs(x1 - x2) < tolerance) x2 = x1;
        if (Math.abs(y1 - y2) < tolerance) y2 = y1;
        const middle = (y1 + y2) / 2;
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', lateral && y1 === y2 ? `M${x1} ${y1}H${x2}` : !lateral && !side && x1 === x2 ? `M${x1} ${y1}V${y2}` : lateral ? `M${x1} ${y1}H${(x1+x2)/2}V${y2}H${x2}` : side ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}V${middle}H${x2}V${y2}`);
        path.setAttribute('marker-end', `url(#${id})`);
        svg.append(path);
      }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(container);
    container.querySelectorAll('.flow-node').forEach(node => observer.observe(node));
    diagramObservers.push(observer);
    requestAnimationFrame(draw);
    return draw;
  }
  function flowNode(doc, path, label, value, extra = '') {
    const node = sourceLink(doc, path, '', `flow-node ${extra}`);
    const content = element('span', 'node-content');
    if (label) content.append(element('span', 'flow-label', label));
    for (const [index, item] of (Array.isArray(value) ? value : [value]).entries()) {
      const text = element('span', 'flow-text', item ?? 'Не заполнено');
      text.dataset.searchPath = Array.isArray(value) ? `${path}.${index}` : path;
      content.append(text);
    }
    node.append(content);
    if (extra.includes('flow-condition')) {
      const ns = 'http://www.w3.org/2000/svg';
      const shape = document.createElementNS(ns, 'svg');
      shape.setAttribute('class', 'decision-outline');
      shape.setAttribute('viewBox', '0 0 100 100');
      shape.setAttribute('preserveAspectRatio', 'none');
      shape.setAttribute('aria-hidden', 'true');
      const outline = document.createElementNS(ns, 'polygon');
      outline.setAttribute('points', '50,0.5 99.5,50 50,99.5 0.5,50');
      shape.append(outline); node.prepend(shape);
      const observer = new ResizeObserver(() => {
        const group = node.closest('.flow-branches');
        const contents = group ? [...group.querySelectorAll('.flow-condition>.node-content')] : [content];
        const height = Math.max(...contents.map(item => Math.ceil((item.offsetHeight + 14) / .42)));
        contents.forEach(item => { item.parentElement.style.minHeight = `${height}px`; });
      });
      observer.observe(content); diagramObservers.push(observer);
    }
    return node;
  }
  function transition(doc, path, text, track = false) {
    const spacer = element('div', 'flow-transition');
    if (text) {
      const label = sourceLink(doc, path, text, 'flow-edge-label');
      if (track) label.dataset.searchPath = path;
      spacer.append(label);
    }
    return spacer;
  }
  function drawSectionDiagram(container, doc, field) {
    container.classList.add('section-diagram');
    if (field === 'steps') {
      const flow = element('div', 'scenario-flow');
      const edges = [];
      let previous = null;
      if (doc.data.trigger) {
        previous = flowNode(doc, 'trigger', '', 'Начало', 'flow-boundary flow-start');
        previous.title = doc.data.trigger;
        delete previous.querySelector('.flow-text').dataset.searchPath;
        flow.append(previous);
      }
      for (const [index, step] of (doc.data.steps || []).entries()) {
        flow.append(transition(doc, `steps.${index}.action`, step.action, true));
        const response = flowNode(doc, `steps.${index}.response`, 'Система', step.response);
        flow.append(response);
        if (previous) edges.push([previous, response, false]);
        previous = response;
      }
      if (doc.data.success?.length) {
        flow.append(transition(doc, 'success', 'Результат'));
        const success = flowNode(doc, 'success', 'Завершение', doc.data.success, 'flow-boundary flow-success');
        flow.append(success);
        if (previous) edges.push([previous, success, false]);
      }
      container.append(flow); connectFlow(flow, edges);
      return;
    }
    const branches = element('div', 'flow-branches');
    for (const [index, branch] of (doc.data[field] || []).entries()) branches.append(createBranch(doc, field, branch, index).group);
    container.append(branches);
  }
  function branchLocation(doc, value) {
    const match = /^steps\.(\d+)(?:\.(action|response))?$/.exec(String(value));
    if (!match || !doc.data.steps?.[Number(match[1])]) return String(value);
    return `Шаг ${Number(match[1]) + 1} · ${match[2] === 'action' ? 'действие участника' : 'ответ системы'}`;
  }
  function createBranch(doc, field, branch, index) {
    const path = `${field}.${index}`;
    const group = element('div', `flow-branch ${field === 'failures' ? 'flow-failure' : ''}`);
    if (branch.at) group.append(sourceLink(doc, `${path}.at`, branchLocation(doc, branch.at), 'flow-branch-at'));
    const chain = element('div', 'branch-chain');
    const condition = flowNode(doc, `${path}.condition`, 'Условие', branch.condition, 'flow-condition');
    chain.append(condition, transition(doc, `${path}.condition`, 'Да'));
    const edges = [];
    if (field === 'alternatives') {
      const behavior = flowNode(doc, `${path}.behavior`, 'Система и участник', branch.behavior);
      const outcome = flowNode(doc, `${path}.outcome`, 'Завершение ветки', branch.outcome, 'flow-boundary');
      chain.append(behavior, transition(doc, `${path}.outcome`, ''), outcome);
      edges.push([condition, behavior, false], [behavior, outcome, false]);
    } else {
      const key = field === 'exceptions' ? 'requirement' : 'response';
      const response = flowNode(doc, `${path}.${key}`, field === 'exceptions' ? 'Требование' : 'Отказ', branch[key], field === 'failures' ? 'flow-boundary' : '');
      chain.append(response); edges.push([condition, response, false]);
    }
    group.append(chain); connectFlow(chain, edges);
    return {group, condition};
  }
  function canvas(content, full = false) {
    return createDiagramCanvas(element, content, {full, observe: observer => diagramObservers.push(observer)});
  }
  function renderSectionDiagram(container, doc, field) {
    const world = element('div', 'diagram-content section-diagram');
    world.style.width = '760px';
    container.append(canvas(world));
    drawSectionDiagram(world, doc, field);
  }
  function clearVisuals() {
    fullView?.remove(); fullView = null;
    body.hidden = false;
    document.body.classList.remove('full-scenario-mode');
  }
  function renderFullScenario(doc) {
    clearVisuals();
    if (!fullMode || doc.kind !== 'uc') return;
    body.hidden = true;
    document.body.classList.add('full-scenario-mode');
    document.querySelector('.contents').hidden = true;
    let graphDoc = doc;
    if (historyOn && selectedRevision) graphDoc = {...doc, data: mergeDiffValue(selectedRevision.data, doc.data, true, true)};
    const world = element('div', 'diagram-content full-flow-graph');
    for (const [label, lane] of [['Альтернативы', 'left'], ['Основной сценарий', 'main'], ['Отказы', 'right']]) {
      const heading = element('div', `full-lane-title full-lane-${lane}`, label); world.append(heading);
    }
    const main = element('div', 'full-main-flow'); world.append(main);
    drawSectionDiagram(main, graphDoc, 'steps');
    const sideGroups = {left: [], right: []}, edges = [];
    for (const [field, side] of [['alternatives', 'left'], ['failures', 'right']]) {
      for (const [index, branch] of (graphDoc.data[field] || []).entries()) {
        const entry = createBranch(graphDoc, field, branch, index);
        entry.group.classList.add('full-side-branch', `full-side-${side}`);
        world.append(entry.group);
        const ref = /^steps\.(\d+)(?:\.(action|response))?$/.exec(String(branch.at));
        const path = ref ? `steps.${ref[1]}.${ref[2] || 'response'}` : null;
        const source = path ? [...main.querySelectorAll('[data-search-path]')].find(node => node.dataset.searchPath === path) : null;
        entry.source = source?.closest('.flow-node') || source;
        if (entry.source) edges.push([entry.source, entry.condition, side]);
        sideGroups[side].push(entry);
      }
    }
    if (historyOn && selectedRevision) {
      for (const field of ['steps', 'alternatives', 'failures', 'success']) highlightUnified(world, selectedRevision.data[field], doc.data[field], field, field in selectedRevision.data, field in doc.data);
      world.classList.add('diff-unified');
    }
    fullView = element('div', 'full-scenario-view');
    fullView.append(canvas(world, true)); header.after(fullView);
    let drawEdges = () => {};
    function layout() {
      if (!world.isConnected) return;
      const base = world.getBoundingClientRect();
      const scale = base.width / world.offsetWidth || 1;
      let height = main.offsetHeight + 80;
      for (const side of ['left', 'right']) {
        let bottom = 40;
        for (const entry of sideGroups[side]) {
          const source = entry.source?.getBoundingClientRect();
          const conditionTop = (entry.condition.getBoundingClientRect().top - entry.group.getBoundingClientRect().top) / scale;
          const desired = source ? (source.top - base.top + source.height / 2) / scale - conditionTop - entry.condition.offsetHeight / 2 : main.offsetHeight + 80;
          const top = Math.max(40, desired, bottom);
          entry.group.style.top = `${top}px`;
          bottom = top + entry.group.offsetHeight + 48; height = Math.max(height, bottom);
        }
      }
      world.style.height = `${height}px`;
      requestAnimationFrame(drawEdges);
    }
    const observer = new ResizeObserver(layout);
    observer.observe(main);
    for (const entries of Object.values(sideGroups)) entries.forEach(entry => observer.observe(entry.group));
    diagramObservers.push(observer);
    drawEdges = connectFlow(world, edges); requestAnimationFrame(layout);
  }

  function renderConnections(doc) {
    const ownRecords = api.records(doc).filter(record => record.field !== 'id');
    const outgoing = new Set(ownRecords.flatMap(record => referencedIds(record.value)));
    const connected = api.documents().filter(other => other.key !== doc.key && (outgoing.has(other.data.id) || api.records(other).some(record => record.field !== 'id' && referencedIds(record.value).includes(doc.data.id))));
    const unresolved = [...outgoing].filter(id => id !== doc.data.id && !api.documents().some(other => other.data.id === id));
    const explicitFields = ['related_rules', 'business_rules'].filter(key => key in doc.data);
    if (!connected.length && !unresolved.length && !explicitFields.length) return;
    const section = element('section', 'field-section connections');
    section.id = 'field-connections';
    for (const key of [...explicitFields, 'backlinks']) {
      const alias = element('span', 'section-alias');
      alias.id = `field-${key}`;
      section.append(alias);
    }
    const heading = element('div', 'field-heading');
    heading.append(element('h2', '', 'Связанные документы'), element('span', 'backlink-count', String(connected.length + unresolved.length)));
    section.append(heading);
    const list = element('ul', 'connection-list');
    for (const other of connected.sort((a, b) => a.data.id.localeCompare(b.data.id, 'ru', {numeric: true}))) {
      const row = element('li');
      const link = reference(element('a', 'connection-link'), other);
      link.href = urlFor({doc: other.key});
      const identifier = element('span', 'reference-link');
      api.highlight(identifier, other.data.id, api.terms());
      link.append(identifier);
      link.setAttribute('aria-label', other.data.id);
      row.append(link);
      for (const record of ownRecords.filter(record => explicitFields.includes(record.field) && record.value === other.data.id)) {
        const alias = element('span', 'reference-source');
        alias.setAttribute('aria-hidden', 'true');
        alias.dataset.searchPath = record.path;
        api.highlight(alias, other.data.id, api.terms());
        row.append(alias);
      }
      list.append(row);
    }
    for (const id of unresolved) {
      const row = element('li', 'unresolved-reference', `${id} · документ не найден`);
      list.append(row);
    }
    if (list.childElementCount) section.append(list);
    else section.append(element('p', '', explicitFields.some(key => doc.data[key] === null) ? 'Не заполнено' : 'Нет'));
    body.append(section);
    const link = element('a', 'toc-link', 'Связанные документы');
    link.href = urlFor({doc: doc.key, section: 'connections'});
    link.dataset.section = 'connections';
    toc.append(link);
  }
  function referencedIds(text) {
    return String(text).match(/(?<![\w-])(?:BR|UC)-(?:EXAMPLE-)?\d+(?![\w-])/g) || [];
  }
  function appendReferences(container, value, terms) {
    const text = String(value);
    const regex = /(?<![\w-])(?:BR|UC)-(?:EXAMPLE-)?\d+(?![\w-])/g;
    let position = 0;
    for (const match of text.matchAll(regex)) {
      api.highlight(container, text.slice(position, match.index), terms);
      const doc = api.documents().find(item => item.data.id === match[0]);
      if (doc && doc.key !== api.current()?.key) {
        const link = reference(element('a', 'inline-reference'), doc);
        link.href = urlFor({doc: doc.key});
        api.highlight(link, match[0], terms);
        container.append(link);
      } else api.highlight(container, match[0], terms);
      position = match.index + match[0].length;
    }
    api.highlight(container, text.slice(position), terms);
  }

  function flattened(value, path = '', result = new Map()) {
    if (Array.isArray(value) && value.length) value.forEach((entry, index) => flattened(entry, path ? `${path}.${index}` : String(index), result));
    else if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
      for (const [key, nested] of Object.entries(value)) flattened(nested, path ? `${path}.${key}` : key, result);
    } else result.set(path, value);
    return result;
  }
  function displayValue(value, exists) {
    if (!exists) return 'Поле отсутствует';
    if (value === null) return 'Не заполнено';
    if (Array.isArray(value)) return 'Нет';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }
  function characterDiff(before, after, left, right) {
    for (const chunk of diffCharacters(before, after)) {
      if (chunk.type === 'equal') { left.append(document.createTextNode(chunk.text)); right.append(document.createTextNode(chunk.text)); }
      else if (chunk.type === 'delete') left.append(element('del', '', chunk.text));
      else right.append(element('ins', '', chunk.text));
    }
  }
  function pathNodes(container, path) {
    return [container, ...container.querySelectorAll('[data-search-path]')].filter(node => node.dataset.searchPath === path);
  }
  function mergeDiffValue(before, after, hasBefore, hasAfter) {
    if (!hasAfter) return structuredClone(before);
    if (Array.isArray(before) && Array.isArray(after)) {
      return Array.from({length: Math.max(before.length, after.length)}, (_, index) => mergeDiffValue(before[index], after[index], index < before.length, index < after.length));
    }
    if (hasBefore && before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
      const merged = {};
      for (const key of new Set([...Object.keys(after), ...Object.keys(before)])) merged[key] = mergeDiffValue(before[key], after[key], key in before, key in after);
      return merged;
    }
    return structuredClone(after);
  }
  function lineCommit(line, metadata, sourceNode) {
    const pending = !metadata || /^0+$/.test(metadata.hash || '');
    const date = pending ? '' : new Date(metadata.date).toLocaleString('ru-RU', {timeZone: 'Asia/Krasnoyarsk', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'});
    const note = element('span', 'line-commit', pending ? 'Не закоммичено' : `${metadata.author} · ${date}`);
    note.title = pending ? 'Изменения рабочей копии' : `${metadata.subject} · ${metadata.hash.slice(0,7)}`;
    if (!sourceNode.closest('a')) {
      note.setAttribute('role', 'button'); note.tabIndex = 0;
      const open = event => { event.preventDefault(); event.stopPropagation(); showHistory(note, api.current()); };
      note.addEventListener('click', open);
      note.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') open(event); });
    }
    historyAnchorEvents(note);
    line.append(note);
  }
  function highlightUnified(container, beforeValue, afterValue, field, hasBefore, hasAfter, paths = {}) {
    const before = hasBefore ? flattened(beforeValue, field) : new Map();
    const after = hasAfter ? flattened(afterValue, field) : new Map();
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      if (JSON.stringify(before.get(path)) === JSON.stringify(after.get(path)) && before.has(path) === after.has(path)) continue;
      const nodes = pathNodes(container, path);
      const oldText = path.endsWith('.at') && before.has(path) ? branchLocation({...api.current(), data: selectedRevision.data}, before.get(path)) : displayValue(before.get(path), before.has(path));
      const newText = path.endsWith('.at') && after.has(path) ? branchLocation(api.current(), after.get(path)) : displayValue(after.get(path), after.has(path));
      if (!nodes.length && before.has(path) && !after.has(path)) {
        const line = element('div', 'diff-line diff-before');
        line.append(element('del', '', oldText)); container.prepend(line);
      }
      for (const node of nodes) {
        const pair = element('span', 'diff-line-pair');
        const left = element('span', 'diff-line diff-before');
        const right = element('span', 'diff-line diff-after');
        if (before.has(path) && after.has(path)) characterDiff(oldText, newText, left, right);
        else if (before.has(path)) left.append(element('del', '', oldText));
        else right.append(element('ins', '', newText));
        const suffix = path.slice(field.length);
        if (before.has(path)) {
          lineCommit(left, selectedRevision?.attribution?.[(paths.beforePath || field) + suffix], node);
          pair.append(left);
        }
        if (after.has(path)) {
          lineCommit(right, currentAttribution[(paths.afterPath || field) + suffix], node);
          pair.append(right);
        }
        node.replaceChildren(pair);
        if (!after.has(path)) node.dataset.searchPath = `before:${path}`;
      }
    }
  }
  function renderVersionValue(container, doc, field, exists, diagrams) {
    if (!exists) { container.append(element('p', 'missing-field', 'Поле отсутствует')); return; }
    const value = doc.data[field];
    if (diagrams && Array.isArray(value) && value.length) renderSectionDiagram(container, doc, field);
    else {
      const property = api.schemas()[doc.kind].properties[field];
      if (property) api.renderValue(container, value, property, field);
      else container.append(element('p', '', displayValue(value, true)));
      if (!container.querySelector('[data-search-path]') && container.firstElementChild) container.firstElementChild.dataset.searchPath = field;
    }
  }
  function alignedArrayComparison(container, doc, field, before, after) {
    const schema = api.schemas()[doc.kind].properties[field];
    let list;
    for (const pair of alignSequence(before, after)) {
      const hasAfter = pair.after !== null, hasBefore = pair.before !== null;
      const index = hasAfter ? pair.after : `removed-${pair.before}`;
      const value = hasAfter ? after[pair.after] : before[pair.before];
      const temp = element('div'); api.renderValue(temp, [value], schema, field);
      const sourceList = temp.firstElementChild, row = sourceList.firstElementChild;
      if (!list) { list = sourceList.cloneNode(false); container.append(list); }
      for (const node of row.querySelectorAll('[data-search-path]')) node.dataset.searchPath = node.dataset.searchPath.replace(`${field}.0`, `${field}.${index}`);
      if (row.dataset.searchPath) row.dataset.searchPath = `${field}.${index}`;
      list.append(row);
      highlightUnified(row, hasBefore ? before[pair.before] : undefined, hasAfter ? after[pair.after] : undefined, `${field}.${index}`, hasBefore, hasAfter, {beforePath: `${field}.${pair.before}`, afterPath: `${field}.${pair.after}`});
    }
  }
  function fieldComparison(doc, field, diagrams) {
    const old = selectedRevision.data;
    const comparison = element('div', 'inline-field-diff diff-unified');
    if (!diagrams && Array.isArray(old[field]) && Array.isArray(doc.data[field])) {
      alignedArrayComparison(comparison, doc, field, old[field], doc.data[field]);
      return comparison;
    }
    const merged = {...doc.data};
    for (const key of new Set([field, ...(diagrams && field === 'steps' ? ['trigger', 'success'] : [])])) merged[key] = mergeDiffValue(old[key], doc.data[key], key in old, key in doc.data);
    renderVersionValue(comparison, {...doc, data: merged}, field, field in old || field in doc.data, diagrams);
    highlightUnified(comparison, old[field], doc.data[field], field, field in old, field in doc.data);
    if (diagrams && field === 'steps') {
      for (const context of ['trigger', 'success']) highlightUnified(comparison, old[context], doc.data[context], context, context in old, context in doc.data);
    }
    return comparison;
  }
  function applyPresentation(doc) {
    clearVisuals();
    clearDiagrams();
    body.querySelectorAll('.section-diagram,.inline-field-diff,.removed-field').forEach(node => node.remove());
    header.querySelectorAll('.metadata-inline-diff').forEach(node => node.remove());
    body.querySelectorAll('.field-content').forEach(node => { node.hidden = false; });
    if (historyOn && selectedRevision) {
      for (const field of Object.keys(selectedRevision.data)) {
        if (field in doc.data || ['id', 'title', 'status', 'area', 'related_rules', 'business_rules'].includes(field)) continue;
        const section = element('section', 'field-section removed-field');
        section.id = `field-${field}`; section.dataset.field = field;
        const heading = element('div', 'field-heading');
        heading.append(element('h2', '', api.schemas()[doc.kind].properties[field]?.title || field));
        section.append(heading, element('div', 'field-content'));
        body.insertBefore(section, body.querySelector('.connections'));
      }
    }
    for (const section of body.querySelectorAll('.field-section[data-field]')) {
      const field = section.dataset.field;
      const diagram = sectionViews.has(field) && diagramFields.has(field);
      const changed = historyOn && selectedRevision && (JSON.stringify(selectedRevision.data[field]) !== JSON.stringify(doc.data[field]) || (diagram && field === 'steps' && ['trigger', 'success'].some(key => JSON.stringify(selectedRevision.data[key]) !== JSON.stringify(doc.data[key]))));
      if (changed) {
        section.querySelector('.field-content').hidden = true;
        section.append(fieldComparison(doc, field, diagram));
      } else if (diagram && doc.data[field]?.length) {
        section.querySelector('.field-content').hidden = true;
        const view = element('div', 'section-diagram');
        section.append(view); renderSectionDiagram(view, doc, field);
      }
    }
    if (historyOn && selectedRevision) {
      for (const field of ['id', 'title', 'status', 'area']) {
        if (JSON.stringify(selectedRevision.data[field]) === JSON.stringify(doc.data[field])) continue;
        const group = element('div', 'metadata-inline-diff');
        group.append(element('h3', '', api.schemas()[doc.kind].properties[field].title), fieldComparison(doc, field, false));
        header.append(group);
      }
      const connections = body.querySelector('.connections');
      for (const field of ['related_rules', 'business_rules']) {
        if (!connections || JSON.stringify(selectedRevision.data[field]) === JSON.stringify(doc.data[field])) continue;
        connections.append(fieldComparison(doc, field, false));
      }
    }
    header.querySelector('[data-mode=history]')?.setAttribute('aria-pressed', String(historyOn));
    header.querySelector('[data-mode=full]')?.setAttribute('aria-pressed', String(fullMode));
    for (const button of body.querySelectorAll('.section-view-button')) button.setAttribute('aria-pressed', String(sectionViews.has(button.dataset.field)));
    document.querySelector('.contents').hidden = !toc.childElementCount;
    renderFullScenario(doc);
    requestAnimationFrame(api.layout);
  }
  function iconButton(title, kind) {
    const button = element('button', 'icon-button view-button');
    button.type = 'button'; button.title = title; button.setAttribute('aria-label', title);
    button.setAttribute('aria-pressed', 'false');
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 20 20'); icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', kind === 'diagram' ? 'M7 2.5h6v4H7zM2 13.5h6v4H2zM12 13.5h6v4h-6zM10 6.5V10M5 13.5V10h10v3.5' : 'M6 5.5v9M14 5.5v3a3 3 0 0 1-3 3H6M8 3.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 16.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM16 3.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z');
    icon.append(path); button.append(icon);
    return button;
  }
  async function loadHistory(doc) {
    const request = ++historyRequest;
    historyToolbar.replaceChildren(element('span', 'history-status', 'История…'));
    try {
      let revisions;
      if (api.live()) {
        const response = await fetch('/__history?' + new URLSearchParams({doc: doc.key}), {cache: 'no-store'});
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Не удалось прочитать историю');
        revisions = payload.revisions;
        currentAttribution = payload.attribution || {};
      } else { revisions = api.histories()[doc.key] || []; currentAttribution = api.attributions()[doc.key] || {}; }
      if (request !== historyRequest || api.current()?.key !== doc.key) return;
      loadedHistoryKey = doc.key;
      const initial = revisions.find(revision => revision.hash === selectedRevision?.hash) || revisions.find(revision => JSON.stringify(revision.data) !== JSON.stringify(api.current().data)) || revisions[0] || null;
      selectedRevision = initial;
      historyToolbar.replaceChildren();
      if (!revisions.length) historyToolbar.append(element('span', 'history-status', 'Истории пока нет'));
      else {
        const choices = element('div', 'commit-choices');
        const current = element('button', 'commit-choice current-version'); current.type = 'button';
        current.setAttribute('aria-pressed', String(!historyOn));
        current.append(element('span', 'current-version-title', 'Текущая версия'), element('span', 'commit-subject', 'Закрыть сравнение'));
        current.addEventListener('click', () => {
          historyOn = false; selectedRevision = null;
          choices.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button === current)));
          hideHistory(); applyPresentation(api.current());
        });
        choices.append(current);
        for (const revision of revisions) {
          const button = element('button', 'commit-choice'); button.type = 'button';
          button.setAttribute('aria-pressed', String(historyOn && revision.hash === selectedRevision?.hash));
          const metadata = element('span', 'commit-metadata');
          metadata.append(element('span', 'commit-date', new Date(revision.date).toLocaleString('ru-RU', {timeZone: 'Asia/Krasnoyarsk'})), element('span', 'commit-author', revision.author || 'Автор не указан'));
          const subject = element('span', 'commit-subject', revision.subject); subject.title = revision.subject;
          button.append(metadata, subject, element('span', 'commit-hash', revision.hash.slice(0, 7)));
          button.addEventListener('click', () => {
            selectedRevision = revision; historyOn = true;
            choices.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
            hideHistory(); applyPresentation(api.current());
          });
          choices.append(button);
        }
        historyToolbar.append(choices);
      }
      if (historyOn) applyPresentation(api.current());
    } catch (error) {
      if (request === historyRequest) historyToolbar.replaceChildren(element('span', 'history-status', error.message));
    }
  }
  function render(doc) {
    hidePreview(); hideHistory(); clearDiagrams();
    const same = viewDocumentKey === doc.key;
    if (!same) { sectionViews.clear(); fullMode = false; historyOn = false; selectedRevision = null; loadedHistoryKey = null; currentAttribution = {}; historyRequest++; }
    viewDocumentKey = doc.key;
    renderConnections(doc);
    const fields = [...diagramFields].filter(field => Array.isArray(doc.data[field]) && doc.data[field].length);
    for (const field of fields) {
      const heading = body.querySelector(`#field-${field}>.field-heading`);
      if (!heading) continue;
      const button = iconButton(`Схема: ${api.schemas()[doc.kind].properties[field].title}`, 'diagram');
      button.classList.add('section-view-button'); button.dataset.field = field;
      button.addEventListener('click', () => {
        if (sectionViews.has(field)) sectionViews.delete(field); else sectionViews.add(field);
        applyPresentation(api.current());
      });
      heading.append(button);
    }
    const controls = element('div', 'document-views');
    if (doc.kind === 'uc' && doc.data.steps?.length) {
      const full = iconButton('Сценарий целиком', 'diagram'); full.dataset.mode = 'full';
      full.addEventListener('click', () => { fullMode = !fullMode; window.scrollTo({top: 0, behavior: 'instant'}); applyPresentation(api.current()); });
      controls.append(full);
    }
    const history = iconButton('Изменения', 'history'); history.dataset.mode = 'history';
    historyAnchorEvents(history);
    history.addEventListener('click', () => {
      hideHistory();
      historyOn = !historyOn;
      if (historyOn) loadHistory(api.current()); else { historyRequest++; selectedRevision = null; loadedHistoryKey = null; }
      applyPresentation(api.current());
    });
    controls.append(history);
    (header.querySelector('.document-title-row') || header).append(controls);
    applyPresentation(doc);
    if (historyOn) loadHistory(doc);
  }
  return {render, reference, appendReferences, hidePreview, clearVisuals, hideHistory};
}
