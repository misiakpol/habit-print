// Interfejs: edytor po lewej, podgląd na żywo po prawej.
(function () {
  'use strict';
  const { model: M, layout: L, pdf: P } = window.HP;
  const KEY = 'habit-print';
  const $ = (id) => document.getElementById(id);

  function load() {
    try {
      const saved = localStorage.getItem(KEY);
      return (saved && M.restore(saved)) || M.defaultState(new Date());
    } catch (e) {
      return M.defaultState(new Date());
    }
  }
  const state = load();
  let page = null;
  let brush = null; // { cat: id, name }: trening przypisywany klikaniem w podglądzie

  function save() {
    if (window.HP.onChange) window.HP.onChange();
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      $('save-note').textContent = 'Zmiany zapisują się w tej przeglądarce.';
    } catch (e) {
      $('save-note').textContent = 'Przeglądarka blokuje zapis. Ustawienia znikną po zamknięciu strony.';
    }
  }

  function h(tag, props, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== 'list') e[k] = v;
      else e.setAttribute(k, v);
    }
    e.append(...children.filter((c) => c != null));
    return e;
  }

  // --- Podgląd ---

  /** Miesiąc przycisku „Obecny/Następny miesiąc”, liczony od dzisiaj. */
  const presetMonth = (button) => M.monthFrom(new Date(), Number(button.dataset.month));

  function renderPreview() {
    save();
    const { days, error } = M.periodDays(state.period);
    const box = $('paper');
    $('period-error').textContent = error || '';
    $('download').disabled = $('open').disabled = !!error;
    document.querySelectorAll('[data-step]').forEach((b) => { b.disabled = !!error; });
    document.querySelectorAll('[data-month]').forEach((b) => {
      b.setAttribute('aria-pressed', String(state.period.mode === 'month' && state.period.month === presetMonth(b)));
    });
    const count = M.countExceptions(state.categories, days);
    $('clear').hidden = !count;
    $('clear').textContent = `Usuń ręczne zmiany (dni: ${count})`;
    if (error) {
      page = null;
      box.replaceChildren(h('p', { className: 'paper-error' }, error));
      return;
    }
    page = L.build(state, days);
    const svg = L.toSvg(page);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Podgląd wydruku');
    for (const c of page.cells) {
      const hit = L.el('rect', { x: c.x, y: c.y, width: c.w, height: c.h, class: 'hit', 'data-iso': c.iso, 'data-cat': c.cat || '' });
      const tip = L.el('title', {});
      const cat = state.categories.find((k) => k.id === c.cat);
      tip.textContent = !cat ? 'Kliknij: cały dzień wolny lub powrót do planu'
        : cat.type === 'training' ? 'Kliknij: zmień trening tego dnia'
          : c.active ? 'Kliknij: ustaw dzień wolny' : 'Kliknij: przywróć dzień';
      hit.append(tip);
      svg.append(hit);
    }
    box.replaceChildren(svg);
    markBrush();
  }

  // --- Przypisywanie treningu do dni ---

  function markBrush() {
    const cat = brush && state.categories.find((c) => c.id === brush.cat);
    $('hint').textContent = cat
      ? `Klikaj dni z treningiem ${brush.name}. Ponowne kliknięcie ustawia dzień wolny.`
      : 'Kliknij kratkę, aby zmienić jeden dzień, lub datę, aby wyłączyć cały dzień.';
    $('brush-done').hidden = !cat;
    document.querySelectorAll('.hit').forEach((e) => {
      const target = !!cat && e.dataset.cat === cat.id;
      e.classList.toggle('target', target);
      e.classList.toggle('picked', target && M.hasTraining(cat, e.dataset.iso, brush.name));
    });
  }

  function setBrush(next) {
    brush = next;
    renderCategories();
    markBrush();
  }
  $('brush-done').addEventListener('click', () => setBrush(null));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && brush) setBrush(null); });

  function brushRow(cat) {
    const names = M.trainingNames(cat);
    const on = brush && brush.cat === cat.id ? brush.name : null;
    if (on && !names.includes(on)) names.push(on);
    const input = h('input', {
      type: 'text', placeholder: 'Inny trening', maxLength: 40, 'aria-label': 'Inny trening', 'data-k': `new-${cat.id}`,
      onkeydown: (e) => { if (e.key === 'Enter') start(); },
    });
    const start = () => { const name = input.value.trim(); if (name) setBrush({ cat: cat.id, name }); };
    return h('div', { className: 'brush' },
      h('p', { className: 'note' }, 'Wybierz trening, a potem zaznacz jego dni w podglądzie:'),
      h('div', { className: 'chips' },
        ...names.map((name) => h('button', {
          type: 'button', 'aria-pressed': String(name === on), 'data-k': `b-${name}-${cat.id}`,
          onclick: () => setBrush(name === on ? null : { cat: cat.id, name }),
        }, name)),
        input, h('button', { type: 'button', onclick: start }, 'Wybierz')));
  }

  $('paper').addEventListener('click', (e) => {
    const hit = e.target.closest('.hit');
    if (!hit) return;
    const { iso, cat: id } = hit.dataset;
    const cat = state.categories.find((c) => c.id === id);
    if (!cat) M.toggleDay(state.categories, iso);
    else if (brush && brush.cat === id) {
      M.toggleTraining(cat, iso, brush.name);
      renderCategories();
    }
    else if (cat.type === 'training') return openPopover(cat, iso, hit.getBoundingClientRect());
    else M.setActive(cat, iso, !M.isActive(cat, iso));
    renderPreview();
  });

  // --- Okienko treningu ---

  function openPopover(cat, iso, at) {
    const pop = $('popover');
    const date = M.parseIso(iso).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
    const input = h('input', {
      type: 'text', value: M.labelFor(cat, iso), placeholder: 'np. UPPER', maxLength: 40, 'aria-label': 'Trening',
      oninput: () => { M.setActive(cat, iso, true); M.setLabel(cat, iso, input.value); renderPreview(); },
      onkeydown: (e) => { if (e.key === 'Enter') pop.hidePopover(); },
    });
    const names = M.trainingNames(cat);
    const pick = (name) => { M.setActive(cat, iso, true); M.setLabel(cat, iso, name); renderPreview(); pop.hidePopover(); };
    const active = M.isActive(cat, iso);
    pop.replaceChildren(
      h('strong', {}, date), input,
      h('div', { className: 'chips' }, ...names.map((s) => h('button', { type: 'button', onclick: () => pick(s) }, s))),
      h('button', {
        type: 'button', className: 'off-button',
        onclick: () => { M.setActive(cat, iso, !active); renderPreview(); pop.hidePopover(); },
      }, active ? 'Ustaw dzień wolny' : 'Przywróć dzień'),
    );
    pop.showPopover();
    pop.style.left = Math.max(8, Math.min(at.left, innerWidth - pop.offsetWidth - 8)) + 'px';
    const below = at.bottom + 6;
    pop.style.top = (below + pop.offsetHeight > innerHeight ? Math.max(8, at.top - pop.offsetHeight - 6) : below) + 'px';
    input.focus();
    input.select();
  }

  // --- Edytor ---

  function renderPeriod() {
    const p = state.period;
    document.querySelectorAll('[name=mode]').forEach((r) => { r.checked = r.value === p.mode; });
    document.querySelectorAll('[name=orientation]').forEach((r) => { r.checked = r.value === state.orientation; });
    $('month-fields').hidden = p.mode !== 'month';
    $('range-fields').hidden = p.mode !== 'range';
    $('month').value = p.month;
    $('from').value = p.from;
    $('to').value = p.to;
    $('title').value = state.title;
    $('boxes').checked = state.boxes;
    $('summary').checked = state.summary;
    document.querySelectorAll('[data-step]').forEach((b) => {
      const back = b.dataset.step === '-1';
      b.title = p.mode === 'month' ? (back ? 'Miesiąc wcześniej' : 'Miesiąc później') : (back ? 'Poprzedni okres' : 'Następny okres');
      b.setAttribute('aria-label', b.title);
    });
  }

  // Zwinięte kategorie to ustawienie tego urządzenia, nie karty
  const FOLD = 'habit-print-collapsed';
  let collapsed = new Set();
  try { collapsed = new Set(JSON.parse(localStorage.getItem(FOLD)) || []); } catch (e) { /* brak zapisu */ }

  function setCollapsed(ids, on) {
    ids.forEach((id) => (on ? collapsed.add(id) : collapsed.delete(id)));
    try { localStorage.setItem(FOLD, JSON.stringify([...collapsed])); } catch (e) { /* tylko do zamknięcia strony */ }
    renderCategories();
  }
  const allIds = () => state.categories.map((c) => c.id);
  $('fold-all').addEventListener('click', () => setCollapsed(allIds(), true));
  $('unfold-all').addEventListener('click', () => setCollapsed(allIds(), false));

  function categoryCard(cat, i) {
    const last = state.categories.length - 1;
    const label = () => cat.name || 'kategoria';
    const weekend = h('input', {
      type: 'checkbox', checked: cat.days[5] && cat.days[6], indeterminate: cat.days[5] !== cat.days[6],
      onchange: (e) => { cat.days[5] = cat.days[6] = e.target.checked; update(); }, 'data-k': `we-${cat.id}`,
    });
    const move = (to) => { state.categories.splice(to, 0, state.categories.splice(i, 1)[0]); update(); };
    const open = !collapsed.has(cat.id);
    const card = h('li', { className: 'card' },
      h('div', { className: 'card-head' },
        h('button', {
          type: 'button', className: 'icon', 'aria-expanded': String(open), title: open ? 'Zwiń' : 'Rozwiń', 'aria-label': `Szczegóły: ${label()}`,
          'data-k': `fold-${cat.id}`, onclick: () => setCollapsed([cat.id], open),
        }, open ? '▾' : '▸'),
        h('input', {
          type: 'text', className: 'name', value: cat.name, placeholder: 'Nazwa kategorii', maxLength: 40, 'aria-label': 'Nazwa kategorii',
          'data-k': `name-${cat.id}`, oninput: (e) => { cat.name = e.target.value; renderPreview(); },
        }),
        h('button', { type: 'button', className: 'icon', disabled: i === 0, title: 'W lewo', 'aria-label': `Przesuń w lewo: ${label()}`, 'data-k': `up-${cat.id}`, onclick: () => move(i - 1) }, '↑'),
        h('button', { type: 'button', className: 'icon', disabled: i === last, title: 'W prawo', 'aria-label': `Przesuń w prawo: ${label()}`, 'data-k': `down-${cat.id}`, onclick: () => move(i + 1) }, '↓'),
        h('button', { type: 'button', className: 'icon', title: 'Usuń', 'aria-label': `Usuń: ${label()}`, onclick: () => remove(i) }, '✕')));
    if (!open) return card;
    card.append(h('div', { className: 'card-days' },
      h('div', { className: 'days', role: 'group', 'aria-label': 'Dni tygodnia' }, ...M.DAY_NAMES.map((d, k) => h('button', {
        type: 'button', className: 'day', 'aria-pressed': String(cat.days[k]), 'data-k': `d${k}-${cat.id}`,
        onclick: () => { cat.days[k] = !cat.days[k]; update(); },
      }, d))),
      h('label', { className: 'weekend' }, weekend, 'Weekendy')));
    const options = h('div', { className: 'card-options' }, h('label', {}, 'Typ', h('select', {
      'data-k': `type-${cat.id}`,
      onchange: (e) => { cat.type = e.target.value; if (brush && brush.cat === cat.id) brush = null; update(); },
    }, h('option', { value: 'check', selected: cat.type === 'check' }, 'Odhaczanie'),
    h('option', { value: 'training', selected: cat.type === 'training' }, 'Trening'))));
    if (state.boxes) {
      options.append(h('label', {}, 'Kratki na dzień', h('select', {
        'data-k': `n-${cat.id}`, onchange: (e) => { cat.boxes = Number(e.target.value); update(); },
      }, ...Array.from({ length: M.MAX_BOXES }, (_, k) => h('option', { value: k + 1, selected: cat.boxes === k + 1 }, String(k + 1))))));
      if (cat.boxes > 1) {
        options.append(h('div', { className: 'marks', role: 'group', 'aria-label': 'Podpisy kratek' }, 'Podpisy, np. R i W',
          ...Array.from({ length: cat.boxes }, (_, k) => h('input', {
            type: 'text', value: cat.marks[k], maxLength: 2, 'aria-label': `Podpis kratki ${k + 1}`, 'data-k': `m${k}-${cat.id}`,
            oninput: (e) => { cat.marks[k] = e.target.value; renderPreview(); },
          }))));
      }
    }
    options.append(h('label', {}, 'Żetony na okres', h('select', {
      'data-k': `t-${cat.id}`, title: 'Np. 2 cheat daye w miesiącu: kółka do zamalowania na dole kartki',
      onchange: (e) => { cat.tokens = Number(e.target.value); update(); },
    }, ...Array.from({ length: M.MAX_TOKENS + 1 }, (_, k) => h('option', { value: k, selected: cat.tokens === k }, k ? String(k) : 'brak')))));
    if (cat.tokens) {
      options.append(h('label', {}, 'Nazwa żetonu', h('input', {
        type: 'text', className: 'token-name', value: cat.tokenName, placeholder: 'np. Cheat', maxLength: 14, 'data-k': `tn-${cat.id}`,
        oninput: (e) => { cat.tokenName = e.target.value; renderPreview(); },
      })));
    }
    card.append(options);
    if (cat.type === 'training') {
      card.append(h('div', { className: 'plan' }, ...M.DAY_NAMES.map((d, k) => h('label', {}, d, h('input', {
        type: 'text', value: cat.plan[k], disabled: !cat.days[k], maxLength: 40, 'data-k': `p${k}-${cat.id}`,
        oninput: (e) => { cat.plan[k] = e.target.value; card.querySelector('.brush').replaceWith(brushRow(cat)); renderPreview(); },
      })))), brushRow(cat));
    }
    return card;
  }

  function renderCategories() {
    const key = document.activeElement && document.activeElement.dataset.k;
    $('categories').replaceChildren(...state.categories.map(categoryCard));
    $('fold-all').disabled = state.categories.every((c) => collapsed.has(c.id));
    $('unfold-all').disabled = !state.categories.some((c) => collapsed.has(c.id));
    $('add').disabled = state.categories.length >= M.MAX_CATEGORIES;
    if (key) {
      const again = document.querySelector(`[data-k="${CSS.escape(key)}"]`);
      if (again) again.focus();
    }
  }

  function update() {
    renderCategories();
    renderPreview();
  }

  let undoTimer;
  function remove(i) {
    const [cat] = state.categories.splice(i, 1);
    if (brush && brush.cat === cat.id) brush = null;
    update();
    clearTimeout(undoTimer);
    const toast = $('toast');
    toast.replaceChildren(`Usunięto: ${cat.name || 'kategoria bez nazwy'}`, h('button', {
      type: 'button', onclick: () => { state.categories.splice(i, 0, cat); toast.hidden = true; update(); },
    }, 'Cofnij'));
    toast.hidden = false;
    undoTimer = setTimeout(() => { toast.hidden = true; }, 8000);
  }

  $('add').addEventListener('click', () => {
    const cat = M.newCategory();
    state.categories.push(cat);
    update();
    const input = document.querySelector(`[data-k="name-${cat.id}"]`);
    input.scrollIntoView({ block: 'nearest' });
    input.focus();
  });

  document.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', () => {
    // Zakres startuje od dat wybranego miesiąca
    if (r.value === 'range' && state.period.month) Object.assign(state.period, M.monthRange(state.period.month));
    state.period.mode = r.value;
    renderPeriod();
    renderPreview();
  }));
  document.querySelectorAll('[name=orientation]').forEach((r) => r.addEventListener('change', () => {
    state.orientation = r.value;
    renderPreview();
  }));
  for (const f of ['month', 'from', 'to']) {
    $(f).addEventListener('input', (e) => { state.period[f] = e.target.value; renderPreview(); });
  }
  $('boxes').addEventListener('change', (e) => { state.boxes = e.target.checked; update(); });
  $('summary').addEventListener('change', (e) => { state.summary = e.target.checked; renderPreview(); });
  document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    state.period = M.shiftPeriod(state.period, Number(b.dataset.step));
    renderPeriod();
    renderPreview();
  }));
  document.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
    Object.assign(state.period, { mode: 'month', month: presetMonth(b) });
    renderPeriod();
    renderPreview();
  }));
  $('title').addEventListener('input', (e) => { state.title = e.target.value; renderPreview(); });
  document.querySelectorAll('[data-insert]').forEach((b) => b.addEventListener('click', () => {
    const input = $('title');
    const before = input.value.slice(0, input.selectionStart);
    const text = (/\S$/.test(before) ? ' ' : '') + b.dataset.insert;
    if (input.value.length + text.length > input.maxLength) return;
    input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
    input.focus();
    input.dispatchEvent(new Event('input'));
  }));
  $('clear').addEventListener('click', () => {
    M.clearExceptions(state.categories, M.periodDays(state.period).days);
    renderPreview();
  });

  // --- PDF ---

  async function makePdf() {
    const name = Object.values(M.titleInfo(state)).filter(Boolean).join(' - ');
    return { blob: await P.build(page, name), name: name.replace(/[\\/:*?"<>|]/g, '') + '.pdf' };
  }
  async function withPdf(use) {
    $('pdf-error').textContent = '';
    try {
      const { blob, name } = await makePdf();
      const url = URL.createObjectURL(blob);
      use(url, name);
      setTimeout(() => URL.revokeObjectURL(url), 600000);
    } catch (e) {
      console.error(e);
      $('pdf-error').textContent = 'Nie udało się utworzyć PDF. Użyj aktualnej wersji Edge, Chrome lub Firefox.';
    }
  }
  $('download').addEventListener('click', () => withPdf((url, name) => h('a', { href: url, download: name }).click()));
  $('open').addEventListener('click', () => withPdf((url) => {
    if (!window.open(url, '_blank')) $('pdf-error').textContent = 'Przeglądarka zablokowała nową kartę. Użyj „Pobierz PDF”.';
  }));

  /** Podmienia całą listę, np. na kartę z konta. */
  function replaceState(next) {
    brush = null;
    Object.assign(state, next);
    renderPeriod();
    update();
  }
  const withoutIds = (s) => JSON.stringify(s, (k, v) => (k === 'id' ? undefined : v));
  window.HP.app = {
    /** Czy lista jest nietkniętą listą startową. */
    isDefault: () => withoutIds(state) === withoutIds(M.defaultState(new Date())),
    json: () => JSON.stringify(state),
    apply: (data) => {
      const next = M.restore(JSON.stringify(data));
      if (next) replaceState(next);
      return !!next;
    },
    reset: () => replaceState(M.defaultState(new Date())),
  };

  renderPeriod();
  update();
})();
