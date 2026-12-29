// Układ strony A4 w milimetrach. Wynik to lista prostych kształtów,
// z której powstaje zarówno podgląd (SVG), jak i PDF.
(function () {
  'use strict';
  const M = window.HP.model;

  const FONT = '"Segoe UI", Arial, Helvetica, sans-serif';
  const COLORS = {
    ink: '#1c1c1c', muted: '#6b6b6b', head: '#e3e7eb',
    rows: ['#ffffff', '#f3f5f7'], off: ['#fbdcdc', '#f6cdcd'], // jaśniejszy i ciemniejszy wiersz
    border: '#4a5159', week: '#7b838b', column: '#a2a9b0', row: '#dde1e4', box: '#8d959d', mark: '#a3abb3',
  };
  const RADIUS = 3;
  const MARGIN = 8;

  const ctx = document.createElement('canvas').getContext('2d');
  /** Szerokość tekstu w mm dla rozmiaru pisma w mm. */
  function measure(text, size, bold) {
    ctx.font = `${bold ? 700 : 400} 100px ${FONT}`;
    return (ctx.measureText(text).width * size) / 100;
  }

  function truncate(text, size, bold, width) {
    if (measure(text, size, bold) <= width) return text;
    let t = text;
    while (t && measure(t + '…', size, bold) > width) t = t.slice(0, -1);
    return t + '…';
  }

  /** Dzieli nagłówek na maks. 2 wiersze; null, gdy się nie mieści. */
  function wrapHeader(name, size, width) {
    const lines = [''];
    for (const word of name.split(/\s+/).filter(Boolean)) {
      const last = lines[lines.length - 1];
      const next = last ? last + ' ' + word : word;
      if (measure(next, size, true) <= width) lines[lines.length - 1] = next;
      else if (!last) return null;
      else lines.push(word);
    }
    return lines.length <= 2 && lines.every((l) => measure(l, size, true) <= width) ? lines : null;
  }

  function fitHeader(name, width) {
    for (let size = 3.7; size >= 2.5; size -= 0.2) {
      const lines = wrapHeader(name, size, width);
      if (lines) return { size, lines };
    }
    return null;
  }

  function build(state, days) {
    const [W, H] = state.orientation === 'landscape' ? [297, 210] : [210, 297];
    const shapes = [];
    const cells = [];
    const rect = (x, y, w, h, fill) => shapes.push({ t: 'rect', x, y, w, h, fill });
    const line = (x1, y1, x2, y2, w, color) => shapes.push({ t: 'line', x1, y1, x2, y2, w, color });
    // y to środek tekstu w pionie; zapisujemy linię bazową
    const text = (x, y, str, size, o) => {
      if (!str) return;
      const opt = Object.assign({ align: 'left', bold: false, color: COLORS.ink, vertical: false }, o);
      const shift = size * 0.35;
      shapes.push(Object.assign({ t: 'text', text: str, size, x: opt.vertical ? x + shift : x, y: opt.vertical ? y : y + shift },
        { align: opt.align, bold: opt.bold, color: opt.color, vertical: opt.vertical }));
    };

    // Kolumny
    const dateW = 23;
    const extra = (c) => (state.boxes ? c.boxes - 1 : 0); // dodatkowe kratki na dzień
    const weight = (c) => (c.type === 'training' ? 2.1 : 1) + 0.3 * extra(c);
    const total = state.categories.reduce((s, c) => s + weight(c), 0);
    const unit = total ? Math.min((W - 2 * MARGIN - dateW) / total, 32) : 0;
    const tableW = dateW + unit * total;
    const x0 = (W - tableW) / 2;

    // Nagłówki: poziomo, a przy wąskich kolumnach pionowo
    const heads = state.categories.map((c) => fitHeader(c.name, unit * weight(c) - 1.6));
    const vertical = heads.some((h) => !h);
    const headH = vertical ? 26 : 10;

    const titleH = 10;
    const footH = 6;
    const top = MARGIN + titleH;
    const sumH = state.summary ? 8 : 0;
    const tokenH = state.categories.some((c) => c.tokens) ? 10 : 0;
    const rowH = Math.min((H - top - MARGIN - footH - headH - sumH - tokenH) / days.length, 9);
    const daysEnd = top + headH + rowH * days.length;
    const sumTop = daysEnd + tokenH;
    const bottom = sumTop + sumH;
    const size = Math.min(3.5, rowH * 0.62);

    const { title, period: periodText } = M.titleInfo(state);
    if (title) {
      const pw = measure(periodText, 3.8, false);
      text(x0 + tableW, MARGIN + 4, periodText, 3.8, { align: 'right', color: COLORS.muted });
      text(x0, MARGIN + 4, truncate(title, 5.4, true, Math.max(tableW - pw - 5, 20)), 5.4, { bold: true });
    } else {
      text(x0, MARGIN + 4, periodText, 5.4, { bold: true });
    }

    // Kwadrat do odhaczenia lub zamalowania; białe tło także w ciemniejszych wierszach
    const tickBoxes = (x, y, w, { boxes: count, marks }) => {
      if (!state.boxes) return;
      const units = count + (count - 1) * 0.3; // odstęp to 0,3 kwadratu
      const a = Math.min(rowH * 0.64, (w * (count > 1 ? 0.88 : 0.7)) / units, 5);
      for (let i = 0; i < count; i++) {
        const bx = x + (w - a * units) / 2 + i * a * 1.3;
        shapes.push({ t: 'outline', x: bx, y: y + (rowH - a) / 2, w: a, h: a, r: a * 0.18, lw: 0.2, color: COLORS.box, fill: '#ffffff' });
        const mark = marks[i].trim();
        if (mark) {
          const ms = Math.min(a * 0.62, (a * 0.62 * a * 0.8) / measure(mark, a * 0.62, false));
          text(bx + a / 2, y + rowH / 2, mark, ms, { align: 'center', color: COLORS.mark });
        }
      }
    };

    // Tła, przycięte do zaokrąglonego konturu
    const outline = { x: x0, y: top, w: tableW, h: bottom - top, r: RADIUS };
    shapes.push(Object.assign({ t: 'clip' }, outline));
    days.forEach((iso, r) => rect(x0, top + headH + r * rowH, tableW, rowH, COLORS.rows[r % 2]));
    rect(x0, top, tableW, headH, COLORS.head);
    if (tokenH) {
      rect(x0, daysEnd, tableW, tokenH, COLORS.rows[1]);
      text(x0 + 2, daysEnd + tokenH / 2, 'Żetony', 3.4, { bold: true });
    }
    if (state.summary) {
      rect(x0, sumTop, tableW, sumH, COLORS.head);
      text(x0 + 2, sumTop + sumH / 2, 'Razem', 3.4, { bold: true });
    }
    text(x0 + 2, top + headH / 2, 'Data', 3.4, { bold: true });

    const lines = [x0, x0 + dateW];
    const dividers = [];
    let x = x0 + dateW;
    state.categories.forEach((cat, i) => {
      const w = unit * weight(cat);
      if (vertical) {
        text(x + w / 2, top + headH - 1.5, truncate(cat.name, 3.2, true, headH - 3), 3.2, { bold: true, vertical: true });
      } else {
        const { lines: ls, size: hs } = heads[i];
        ls.forEach((l, k) => text(x + w / 2, top + headH / 2 + (k - (ls.length - 1) / 2) * hs * 1.2, l, hs, { bold: true, align: 'center' }));
      }
      // Trening: nazwa po lewej, kwadrat po prawej
      const boxW = cat.type === 'training' ? Math.min(w * (0.36 + 0.08 * extra(cat)), 14 + 5 * extra(cat)) : 0;
      days.forEach((iso, r) => {
        const y = top + headH + r * rowH;
        const active = M.isActive(cat, iso);
        if (!active) rect(x, y, w, rowH, COLORS.off[r % 2]);
        else if (boxW) {
          const labelW = w - boxW - 2;
          const label = M.labelFor(cat, iso).trim();
          let s = size;
          while (s > 2 && measure(label, s, false) > labelW) s -= 0.1;
          text(x + 1, y + rowH / 2, truncate(label, s, false, labelW), s);
          // Bez kwadratów miejsce na odhaczenie oddziela kreska
          if (!state.boxes) dividers.push([x + w - boxW, y]);
          tickBoxes(x + w - boxW, y, boxW, cat);
        } else tickBoxes(x, y, w, cat);
        cells.push({ x, y, w, h: rowH, iso, cat: cat.id, active });
      });
      // Żetony: kółka do zamalowania, gdy wykorzystasz np. cheat day
      if (cat.tokens) {
        const name = cat.tokenName.trim();
        const ns = Math.max(2, Math.min(2.8, (2.8 * (w - 1.2)) / Math.max(measure(name, 2.8, false), 0.1)));
        text(x + w / 2, daysEnd + 2.6, truncate(name, ns, false, w - 1), ns, { align: 'center', color: COLORS.muted });
        const units = cat.tokens + (cat.tokens - 1) * 0.3;
        const a = Math.min(4, ((w - 1.2) / units));
        for (let k = 0; k < cat.tokens; k++) {
          shapes.push({ t: 'outline', x: x + (w - a * units) / 2 + k * a * 1.3, y: daysEnd + (name ? 6.8 : tokenH / 2) - a / 2, w: a, h: a, r: a / 2, lw: 0.2, color: COLORS.box, fill: '#ffffff' });
        }
      }
      // Podsumowanie: miejsce na wynik i liczba wszystkich kratek (lub dni, gdy kratki są wyłączone)
      const goal = days.filter((iso) => M.isActive(cat, iso)).length * (state.boxes ? cat.boxes : 1);
      if (state.summary && goal) {
        const group = Math.min(w - 1.4, 17);
        const gx = x + (w - group) / 2;
        const str = `/ ${goal}`;
        const gs = Math.min(3.3, (3.3 * group * 0.5) / measure(str, 3.3, true));
        line(gx, sumTop + sumH * 0.72, gx + group * 0.46, sumTop + sumH * 0.72, 0.2, COLORS.box);
        text(gx + group, sumTop + sumH / 2, str, gs, { bold: true, align: 'right' });
      }
      x += w;
      lines.push(x);
    });

    days.forEach((iso, r) => {
      const y = top + headH + r * rowH;
      const d = M.parseIso(iso);
      const dow = M.weekday(iso);
      const color = dow >= 5 ? COLORS.muted : COLORS.ink;
      const month = d.toLocaleDateString('pl-PL', { month: 'short' }).replace('.', '');
      text(x0 + 2, y + rowH / 2, `${d.getDate()} ${month}`, size, { bold: true, color });
      text(x0 + dateW - 2, y + rowH / 2, M.DAY_NAMES[dow], size, { align: 'right', color: COLORS.muted });
      cells.push({ x: x0, y, w: dateW, h: rowH, iso, cat: null, active: true });
      // Mocniejsza linia na początku tygodnia
      const strong = r === 0 || dow === 0;
      line(x0, y, x0 + tableW, y, strong ? 0.35 : 0.12, strong ? COLORS.week : COLORS.row);
    });
    dividers.forEach(([dx, y]) => line(dx, y, dx, y + rowH, 0.15, COLORS.column));
    if (tokenH) line(x0, daysEnd, x0 + tableW, daysEnd, 0.35, COLORS.week);
    if (state.summary) line(x0, sumTop, x0 + tableW, sumTop, 0.35, COLORS.week);
    // Podział kolumn; pierwsza i ostatnia krawędź należą do konturu
    lines.slice(1, -1).forEach((lx) => line(lx, top, lx, bottom, 0.35, COLORS.column));
    shapes.push({ t: 'unclip' });
    shapes.push(Object.assign({ t: 'outline', lw: 0.45, color: COLORS.border }, outline));

    // Legenda
    rect(x0, bottom + 2.2, 3.4, 3, COLORS.off[0]);
    text(x0 + 4.6, bottom + 3.7, 'dzień wolny', 2.8, { color: COLORS.muted });

    return { W, H, shapes, cells };
  }

  const NS = 'http://www.w3.org/2000/svg';
  function el(name, attrs) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function toSvg(page) {
    const svg = el('svg', { viewBox: `0 0 ${page.W} ${page.H}`, 'font-family': FONT });
    svg.append(el('rect', { x: 0, y: 0, width: page.W, height: page.H, fill: '#fff' }));
    let into = svg;
    for (const s of page.shapes) {
      const round = { x: s.x, y: s.y, width: s.w, height: s.h, rx: s.r };
      if (s.t === 'clip') {
        const clip = el('clipPath', { id: 'table-clip' });
        clip.append(el('rect', round));
        into = el('g', { 'clip-path': 'url(#table-clip)' });
        svg.append(clip, into);
      } else if (s.t === 'unclip') into = svg;
      else if (s.t === 'outline') into.append(el('rect', Object.assign(round, { fill: s.fill || 'none', stroke: s.color, 'stroke-width': s.lw })));
      else if (s.t === 'rect') into.append(el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: s.fill }));
      else if (s.t === 'line') into.append(el('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, stroke: s.color, 'stroke-width': s.w, 'stroke-linecap': 'square' }));
      else {
        const t = el('text', { x: s.x, y: s.y, 'font-size': s.size, fill: s.color, 'font-weight': s.bold ? 700 : 400, 'text-anchor': { left: 'start', center: 'middle', right: 'end' }[s.align] });
        if (s.vertical) t.setAttribute('transform', `rotate(-90 ${s.x} ${s.y})`);
        t.textContent = s.text;
        into.append(t);
      }
    }
    return svg;
  }

  window.HP.layout = { build, toSvg, measure, el, FONT };
})();
