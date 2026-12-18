function createDiagramCanvas(element, content, options = {}) {
  const root = element('div', `diagram-canvas${options.full ? ' full-canvas' : ''}`);
  const viewport = element('div', 'diagram-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'group'); viewport.setAttribute('aria-label', 'Схема: перемещение и масштаб');
  const stage = element('div', 'diagram-stage');
  stage.append(content); viewport.append(stage);
  const toolbar = element('div', 'canvas-toolbar');
  let scale = 1, x = 0, y = 0, fitting = 'width', moved = false, pointer = null;
  const percent = element('button', 'canvas-percent', '100%');
  percent.type = 'button'; percent.title = 'Масштаб 100%'; percent.setAttribute('aria-label', 'Масштаб 100%');
  function update() {
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    percent.textContent = `${Math.round(scale * 100)}%`;
  }
  function center() { x = (viewport.clientWidth - content.offsetWidth * scale) / 2; y = (viewport.clientHeight - content.offsetHeight * scale) / 2; update(); }
  function fit(mode = 'all') {
    if (!root.isConnected || !content.offsetWidth || !content.offsetHeight) return;
    fitting = mode;
    const w = Math.max(1, viewport.clientWidth - 40) / content.offsetWidth;
    const h = Math.max(1, viewport.clientHeight - 40) / content.offsetHeight;
    scale = Math.max(.05, Math.min(2, mode === 'width' ? w : mode === 'height' ? h : Math.min(w, h)));
    x = (viewport.clientWidth - content.offsetWidth * scale) / 2;
    y = mode === 'width' ? 20 : (viewport.clientHeight - content.offsetHeight * scale) / 2;
    update();
  }
  function zoom(factor, px = viewport.clientWidth / 2, py = viewport.clientHeight / 2) {
    fitting = null;
    const next = Math.max(.05, Math.min(4, scale * factor));
    const relativeX = (px - x) / scale, relativeY = (py - y) / scale;
    x = px - relativeX * next; y = py - relativeY * next; scale = next; update();
  }
  const shapes = {
    minus: 'M4 10h12', plus: 'M4 10h12M10 4v12',
    all: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4',
    width: 'M2 5v10M18 5v10M4 10h12M7 7l-3 3 3 3M13 7l3 3-3 3',
    height: 'M5 2h10M5 18h10M10 4v12M7 7l3-3 3 3M7 13l3 3 3-3',
    center: 'M10 2v3M10 15v3M2 10h3M15 10h3M10 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8'
  };
  function button(label, icon, action) {
    const control = element('button', 'icon-button'); control.type = 'button'; control.title = label; control.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', shapes[icon]); svg.append(path); control.append(svg);
    control.addEventListener('click', action); toolbar.append(control);
  }
  button('Уменьшить', 'minus', () => zoom(1 / 1.2));
  toolbar.append(percent); percent.addEventListener('click', () => { scale = 1; fitting = null; center(); });
  button('Увеличить', 'plus', () => zoom(1.2));
  button('Вписать целиком', 'all', () => fit('all'));
  button('Вписать по ширине', 'width', () => fit('width'));
  button('Вписать по высоте', 'height', () => fit('height'));
  button('Центрировать', 'center', () => { fitting = null; center(); });
  viewport.addEventListener('wheel', event => {
    event.preventDefault(); const rect = viewport.getBoundingClientRect(); zoom(Math.exp(-event.deltaY * .002), event.clientX - rect.left, event.clientY - rect.top);
  }, {passive: false});
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    pointer = {id:event.pointerId, startX:event.clientX, startY:event.clientY, x, y}; moved = false;
  });
  viewport.addEventListener('pointermove', event => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const dx = event.clientX - pointer.startX, dy = event.clientY - pointer.startY;
    if (Math.hypot(dx,dy) > 4) {
      moved = true; fitting = null; viewport.setPointerCapture(event.pointerId); viewport.classList.add('panning');
      x = pointer.x + dx; y = pointer.y + dy; update();
    }
  });
  function end(event) {
    if (pointer?.id !== event.pointerId) return;
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    pointer = null; viewport.classList.remove('panning');
  }
  viewport.addEventListener('pointerup', end); viewport.addEventListener('pointercancel', end);
  viewport.addEventListener('click', event => { if (moved) { event.preventDefault(); event.stopPropagation(); moved = false; } }, true);
  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport) return;
    const delta = 40;
    if (event.key === '+' || event.key === '=') zoom(1.2);
    else if (event.key === '-') zoom(1 / 1.2);
    else if (event.key === 'Home') fit('all');
    else if (event.key === 'ArrowLeft') { fitting = null; x += delta; update(); }
    else if (event.key === 'ArrowRight') { fitting = null; x -= delta; update(); }
    else if (event.key === 'ArrowUp') { fitting = null; y += delta; update(); }
    else if (event.key === 'ArrowDown') { fitting = null; y -= delta; update(); }
    else return;
    event.preventDefault();
  });
  root.append(viewport, toolbar);
  const observer = new ResizeObserver(() => { if (fitting) fit(fitting); });
  observer.observe(viewport); observer.observe(content); options.observe?.(observer);
  requestAnimationFrame(() => fit('width'));
  return root;
}
