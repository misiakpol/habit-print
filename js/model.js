// Dane i reguły: okres, kategorie, dni wolne. Bez dostępu do DOM.
(function () {
  'use strict';

  const DAY_NAMES = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];
  const MAX_DAYS = 45;
  const MAX_CATEGORIES = 20;
  const MAX_TOKENS = 6; // żetonów na okres, np. 2 cheat daye
  const MAX_BOXES = 4; // kratek na dzień w jednej kategorii

  const pad = (n) => String(n).padStart(2, '0');
  const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  /** 0 = poniedziałek ... 6 = niedziela */
  const weekday = (iso) => (parseIso(iso).getDay() + 6) % 7;

  function monthRange(month) {
    const [y, m] = month.split('-').map(Number);
    return { from: toIso(new Date(y, m - 1, 1)), to: toIso(new Date(y, m, 0)) };
  }

  /** Zwraca { days: [iso], error: string|null }. */
  function periodDays(period) {
    if (period.mode === 'month' && !period.month) return { days: [], error: 'Wybierz miesiąc.' };
    const { from, to } = period.mode === 'month' ? monthRange(period.month) : period;
    if (!from || !to) return { days: [], error: 'Podaj datę początku i końca.' };
    if (from > to) return { days: [], error: 'Data końca jest wcześniejsza niż data początku.' };
    const days = [];
    const d = parseIso(from);
    while (toIso(d) <= to) {
      if (days.length === MAX_DAYS) {
        return { days: [], error: `Na jednej stronie mieści się najwyżej ${MAX_DAYS} dni. Skróć zakres.` };
      }
      days.push(toIso(d));
      d.setDate(d.getDate() + 1);
    }
    return { days, error: null };
  }

  /** Miesiąc odległy o tyle miesięcy od podanej daty, np. 2027-01. */
  const monthFrom = (date, offset) => toIso(new Date(date.getFullYear(), date.getMonth() + offset, 1)).slice(0, 7);

  /** Sąsiedni miesiąc albo zakres tej samej długości: step 1 = następny, -1 = poprzedni. */
  function shiftPeriod(period, step) {
    if (period.mode === 'month') {
      return Object.assign({}, period, { month: monthFrom(parseIso(period.month + '-01'), step) });
    }
    const shift = (iso, days) => { const d = parseIso(iso); d.setDate(d.getDate() + days); return toIso(d); };
    const length = step * periodDays(period).days.length;
    return Object.assign({}, period, { from: shift(period.from, length), to: shift(period.to, length) });
  }

  function periodTitle(period) {
    const { from, to } = period.mode === 'month' ? monthRange(period.month) : period;
    if (period.mode === 'month') {
      const s = parseIso(from).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
      return s[0].toUpperCase() + s.slice(1);
    }
    const f = (iso) => parseIso(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
    return `${f(from)} – ${f(to)}`;
  }

  function isoWeek(d) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7)); // czwartek tygodnia
    const first = new Date(t.getFullYear(), 0, 4);
    return 1 + Math.round(((t - first) / 86400000 - 3 + ((first.getDay() + 6) % 7)) / 7);
  }

  const TOKEN = /YYYY|YY|MMMM|MMM|MM|M|DD|D|WW|W|Q/g;

  /** Data według wzoru; null, gdy wzór zawiera coś poza zmiennymi i znakami rozdzielającymi. */
  function formatDate(iso, pattern) {
    const p = pattern.toUpperCase().replace(/R/g, 'Y'); // RRRR działa jak YYYY
    if (!p.match(TOKEN) || /\p{L}/u.test(p.replace(TOKEN, ''))) return null;
    const d = parseIso(iso);
    const local = (o) => d.toLocaleDateString('pl-PL', o);
    const capital = (s) => s[0].toUpperCase() + s.slice(1);
    // „17 grudnia”, ale samodzielnie „Grudzień”
    const month = /D[^\p{L}\d]*MMMM/u.test(p)
      ? local({ day: 'numeric', month: 'long' }).replace(/^\d+\s*/, '')
      : capital(local({ month: 'long' }));
    const values = {
      YYYY: () => String(d.getFullYear()), YY: () => pad(d.getFullYear() % 100),
      MMMM: () => month, MMM: () => local({ month: 'short' }).replace('.', ''),
      MM: () => pad(d.getMonth() + 1), M: () => String(d.getMonth() + 1),
      DD: () => pad(d.getDate()), D: () => String(d.getDate()),
      WW: () => pad(isoWeek(d)), W: () => String(isoWeek(d)),
      Q: () => String(Math.floor(d.getMonth() / 3) + 1),
    };
    return p.replace(TOKEN, (t) => values[t]());
  }

  /** Tytuł z wstawionymi datami. {wzór} liczy od pierwszego dnia, {do:wzór} od ostatniego. */
  function titleInfo(state) {
    const period = state.period.mode === 'month' ? monthRange(state.period.month) : state.period;
    let hasMonth = false;
    const title = state.title.replace(/\{(do:)?([^{}]+)\}/gi, (all, end, pattern) => {
      const text = formatDate(end ? period.to : period.from, pattern);
      if (text === null) return all;
      if (/M/i.test(pattern)) hasMonth = true;
      return text;
    }).trim();
    // Gdy tytuł sam podaje miesiąc, nie powtarzamy okresu obok
    return { title, period: title && hasMonth ? '' : periodTitle(state.period) };
  }

  const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /** days: 7 wartości pn..nd; plan: 7 nazw treningu; exceptions: {iso: bool}; labels: {iso: tekst} */
  function newCategory(over) {
    return Object.assign({
      id: newId(), name: '', type: 'check',
      days: Array(7).fill(true), plan: Array(7).fill(''),
      exceptions: {}, labels: {}, boxes: 1, marks: Array(MAX_BOXES).fill(''), // podpisy kratek, np. R i W
      tokens: 0, tokenName: '',
    }, over);
  }

  const isActive = (cat, iso) => (iso in cat.exceptions ? cat.exceptions[iso] : cat.days[weekday(iso)]);
  const labelFor = (cat, iso) => (iso in cat.labels ? cat.labels[iso] : cat.plan[weekday(iso)]);

  /** Wyjątek zapisujemy tylko wtedy, gdy różni się od planu tygodnia. */
  function setActive(cat, iso, active) {
    if (active === cat.days[weekday(iso)]) delete cat.exceptions[iso];
    else cat.exceptions[iso] = active;
  }

  function setLabel(cat, iso, text) {
    if (text === cat.plan[weekday(iso)]) delete cat.labels[iso];
    else cat.labels[iso] = text;
  }

  const hasTraining = (cat, iso, name) => isActive(cat, iso) && labelFor(cat, iso).trim() === name;

  /** Zaznacza dzień jako dany trening, a ponownie kliknięty odznacza (dzień wolny). */
  function toggleTraining(cat, iso, name) {
    if (hasTraining(cat, iso, name)) {
      setActive(cat, iso, false);
      delete cat.labels[iso];
    } else {
      setActive(cat, iso, true);
      setLabel(cat, iso, name);
    }
  }

  /** Nazwy użyte w planie tygodnia i w pojedynczych dniach. */
  const trainingNames = (cat) =>
    [...new Set([...cat.plan, ...Object.values(cat.labels)].map((s) => s.trim()).filter(Boolean))];

  /** Klik w datę: cały dzień wolny, a gdy już jest wolny, powrót do planu tygodnia. */
  function toggleDay(categories, iso) {
    if (categories.some((c) => isActive(c, iso))) categories.forEach((c) => setActive(c, iso, false));
    else categories.forEach((c) => { delete c.exceptions[iso]; });
  }

  function clearExceptions(categories, days) {
    categories.forEach((c) => days.forEach((iso) => { delete c.exceptions[iso]; delete c.labels[iso]; }));
  }

  const countExceptions = (categories, days) =>
    days.filter((iso) => categories.some((c) => iso in c.exceptions || iso in c.labels)).length;

  /** Pod koniec miesiąca (od 20.) domyślnie proponujemy następny. */
  function defaultMonth(now) {
    return monthFrom(now, now.getDate() >= 20 ? 1 : 0);
  }

  function defaultState(now) {
    const only = (...on) => DAY_NAMES.map((_, i) => on.includes(i));
    const month = defaultMonth(now);
    return {
      version: 1, title: '', orientation: 'portrait', boxes: true, summary: true,
      period: Object.assign({ mode: 'month', month }, monthRange(month)),
      categories: [
        newCategory({ name: 'Creatine' }),
        newCategory({ name: 'Training', type: 'training', days: only(0, 1, 3, 4), plan: ['UPPER', 'LOWER', '', 'PUSH', 'PULL', '', ''] }),
        newCategory({ name: 'ABS', days: only(0, 2, 4) }),
        newCategory({ name: '10k Pas' }),
        newCategory({ name: '2150 kcal' }),
        newCategory({ name: 'IF 13-21' }),
        newCategory({ name: 'Alcohol' }),
        newCategory({ name: 'PDC', days: only(3) }),
      ],
    };
  }

  /** Odczyt zapisu z przeglądarki; null, gdy zapis jest uszkodzony. */
  function restore(json) {
    try {
      const s = JSON.parse(json);
      const okCat = (c) => c && typeof c.id === 'string' && typeof c.name === 'string'
        && ['check', 'training'].includes(c.type)
        && Array.isArray(c.days) && c.days.length === 7
        && Array.isArray(c.plan) && c.plan.length === 7
        && c.exceptions && typeof c.exceptions === 'object'
        && c.labels && typeof c.labels === 'object';
      const ok = s && s.version === 1 && s.period && ['month', 'range'].includes(s.period.mode)
        && ['portrait', 'landscape'].includes(s.orientation)
        && Array.isArray(s.categories) && s.categories.every(okCat);
      if (!ok) return null;
      // Starsze zapisy nie mają tych pól
      s.boxes = s.boxes !== false;
      s.summary = s.summary !== false;
      s.categories.forEach((c) => {
        if (!(Number.isInteger(c.boxes) && c.boxes >= 1 && c.boxes <= MAX_BOXES)) c.boxes = 1;
        if (!(Number.isInteger(c.tokens) && c.tokens >= 0 && c.tokens <= MAX_TOKENS)) c.tokens = 0;
        c.tokenName = typeof c.tokenName === 'string' ? c.tokenName.slice(0, 14) : '';
        const marks = Array.isArray(c.marks) ? c.marks : [];
        c.marks = Array.from({ length: MAX_BOXES }, (_, i) => (typeof marks[i] === 'string' ? marks[i].slice(0, 2) : ''));
      });
      return s;
    } catch (e) {
      return null;
    }
  }

  window.HP = window.HP || {};
  window.HP.model = {
    DAY_NAMES, MAX_DAYS, MAX_CATEGORIES, MAX_BOXES, MAX_TOKENS, parseIso, weekday, monthRange, periodDays, monthFrom, shiftPeriod, periodTitle, titleInfo,
    newCategory, isActive, labelFor, setActive, setLabel, hasTraining, toggleTraining, trainingNames, toggleDay, clearExceptions, countExceptions,
    defaultMonth, defaultState, restore,
  };
})();
