// Dane i reguły: okres, kategorie, dni wolne. Bez dostępu do DOM.
(function () {
  'use strict';

  const DAY_NAMES = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];
  const MAX_DAYS = 45;
  const MAX_CATEGORIES = 20;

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

  function periodTitle(period) {
    const { from, to } = period.mode === 'month' ? monthRange(period.month) : period;
    if (period.mode === 'month') {
      const s = parseIso(from).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
      return s[0].toUpperCase() + s.slice(1);
    }
    const f = (iso) => parseIso(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
    return `${f(from)} – ${f(to)}`;
  }

  const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /** days: 7 wartości pn..nd; plan: 7 nazw treningu; exceptions: {iso: bool}; labels: {iso: tekst} */
  function newCategory(over) {
    return Object.assign({
      id: newId(), name: '', type: 'check',
      days: Array(7).fill(true), plan: Array(7).fill(''),
      exceptions: {}, labels: {},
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
    const d = new Date(now.getFullYear(), now.getMonth() + (now.getDate() >= 20 ? 1 : 0), 1);
    return toIso(d).slice(0, 7);
  }

  function defaultState(now) {
    const only = (...on) => DAY_NAMES.map((_, i) => on.includes(i));
    const month = defaultMonth(now);
    return {
      version: 1, title: '', orientation: 'portrait', boxes: true,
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
      s.boxes = s.boxes !== false; // starsze zapisy nie mają tego pola
      return s;
    } catch (e) {
      return null;
    }
  }

  window.HP = window.HP || {};
  window.HP.model = {
    DAY_NAMES, MAX_DAYS, MAX_CATEGORIES, parseIso, weekday, monthRange, periodDays, periodTitle,
    newCategory, isActive, labelFor, setActive, setLabel, hasTraining, toggleTraining, trainingNames, toggleDay, clearExceptions, countExceptions,
    defaultMonth, defaultState, restore,
  };
})();
