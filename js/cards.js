// Karty na koncie: wybór, automatyczny zapis i synchronizacja między urządzeniami.
(function () {
  'use strict';
  const { cloud: C, app: A } = window.HP;
  if (!C.enabled) return;

  const KEY = 'habit-print-card';
  const $ = (id) => document.getElementById(id);

  // Otwarta karta: { user, id, name, rev, dirty }. null = lista tylko w tej przeglądarce.
  let meta = null;
  try { meta = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* brak zapisu */ }
  let cards = [];
  let lastJson = A.json();
  let conflict = false;
  let busy = false;
  let saving = null;
  let timer;

  function setMeta(next) {
    meta = next;
    if (meta) localStorage.setItem(KEY, JSON.stringify(meta));
    else localStorage.removeItem(KEY);
  }
  const say = (text) => { $('card-status').textContent = text; };

  function render() {
    const user = C.user();
    $('account').hidden = false;
    $('signed-out').hidden = !!user;
    $('signed-in').hidden = !user;
    if (!user) return;
    $('user-email').textContent = user.email;
    const option = (value, text) => { const o = new Option(text, value); return o; };
    $('card-select').replaceChildren(
      ...(meta ? [] : [option('', 'Lista niezapisana na koncie')]),
      ...cards.map((c) => option(c.id, c.name)),
    );
    $('card-select').value = meta ? meta.id : '';
    $('card-name-field').hidden = !meta;
    if (meta && document.activeElement !== $('card-name')) $('card-name').value = meta.name;
    $('card-copy').textContent = meta ? 'Duplikuj' : 'Zapisz na koncie';
    $('card-delete').hidden = !meta;
    $('card-reload').hidden = !conflict;
    $('card-tools').disabled = busy;
  }

  function fail(e) {
    console.error(e);
    if (!C.user()) say('Sesja wygasła. Zaloguj się ponownie. Zmiany są zachowane w tej przeglądarce.');
    else if (/card_limit/.test(e.message)) say('Masz już 50 kart. Usuń którąś, aby dodać nową.');
    else say('Brak połączenia z kontem. Zmiany są zachowane w tej przeglądarce.');
    render();
  }

  // --- Zapis ---

  function markDirty() {
    setMeta(Object.assign(meta, { dirty: true }));
    if (!C.user() || conflict) return;
    say('Zapisywanie…');
    clearTimeout(timer);
    timer = setTimeout(flush, 800);
  }

  window.HP.onChange = () => {
    const json = A.json();
    if (json === lastJson) return;
    lastJson = json;
    if (meta) markDirty();
  };

  async function push() {
    const target = meta;
    const json = A.json();
    const name = target.name;
    try {
      const row = await C.update(target.id, target.rev, { name: name.trim() || 'Bez nazwy', data: JSON.parse(json) });
      if (!row) {
        conflict = true;
        say('Ta karta została zmieniona lub usunięta na innym urządzeniu. Wczytaj nowszą wersję albo zapisz swoją przyciskiem „Duplikuj”.');
        render();
        return false;
      }
      setMeta(Object.assign(target, { rev: row.rev, dirty: A.json() !== json || target.name !== name }));
      cards = cards.map((c) => (c.id === row.id ? row : c));
      if (meta.dirty) markDirty();
      else say('Zapisano na koncie.');
      render();
      return true;
    } catch (e) {
      fail(e);
      clearTimeout(timer);
      if (C.user()) timer = setTimeout(flush, 15000);
      return false;
    }
  }

  /** Zapisuje oczekujące zmiany. false = nie udało się lub jest konflikt. */
  async function flush() {
    clearTimeout(timer);
    while (saving) await saving;
    if (!meta || !meta.dirty) return true;
    if (conflict || !C.user()) return false;
    saving = push().finally(() => { saving = null; });
    return saving;
  }

  // --- Karty ---

  function attach(row) {
    conflict = false;
    lastJson = A.json();
    setMeta({ user: C.user().id, id: row.id, name: row.name, rev: row.rev, dirty: false });
  }

  function show(row) {
    setMeta(null); // zmiana treści poniżej nie może trafić do poprzedniej karty
    if (!A.apply(row.data)) return say('Nie udało się odczytać tej karty.');
    attach(row);
    say('Zapisano na koncie.');
  }

  async function open(id) {
    const row = await C.get(id);
    if (row) return show(row);
    conflict = false;
    setMeta(null);
    cards = cards.filter((c) => c.id !== id);
    say('Tej karty nie ma już na koncie. Jej treść została w edytorze i możesz ją zapisać ponownie.');
  }

  async function create(name) {
    const row = await C.insert({ name: name.slice(0, 80), data: JSON.parse(A.json()) });
    cards.push(row);
    attach(row);
    say('Zapisano na koncie.');
  }

  /** Czy można opuścić bieżącą listę bez utraty zmian. */
  async function canLeave() {
    if (meta ? await flush() : A.isDefault()) return true;
    return confirm('Bieżąca lista ma zmiany, których nie ma na koncie. Porzucić je?');
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    render();
    try { await action(); } catch (e) { fail(e); }
    busy = false;
    render();
  }

  async function sync() {
    cards = await C.list();
    if (!meta) return;
    const latest = cards.find((c) => c.id === meta.id);
    if (meta.dirty) await flush();
    else if (!latest || latest.rev !== meta.rev) await open(meta.id);
  }

  async function start() {
    const user = C.user();
    if (!user) return;
    if (meta && meta.user !== user.id) setMeta(null);
    await sync();
    if (!meta && !cards.length) await create('Moja karta');
    else if (!meta && A.isDefault()) await open(cards[0].id);
    else if (!meta && !$('card-status').textContent) say('Wybierz kartę albo zapisz bieżącą listę na koncie.');
  }

  // --- Zdarzenia ---

  $('sign-in').addEventListener('click', () => run(C.signIn));
  $('sign-out').addEventListener('click', () => run(async () => {
    if (!await canLeave()) return;
    await C.signOut();
    setMeta(null);
    cards = [];
    conflict = false;
    say('');
    A.reset(); // na wspólnym komputerze nie zostaje treść karty
  }));
  $('account-delete').addEventListener('click', () => run(async () => {
    if (!confirm('Usunąć konto i wszystkie zapisane karty? Tego nie można cofnąć.')) return;
    await C.deleteAccount();
    setMeta(null);
    cards = [];
    conflict = false;
    say('Konto i karty zostały usunięte.');
  }));
  $('card-select').addEventListener('change', (e) => {
    const id = e.target.value;
    run(async () => { if (id && await canLeave()) await open(id); });
  });
  $('card-new').addEventListener('click', () => run(async () => {
    if (!await canLeave()) return;
    setMeta(null);
    A.reset();
    await create('Nowa karta');
  }));
  $('card-copy').addEventListener('click', () => run(async () => {
    if (meta && !conflict) await flush();
    await create(meta ? `${meta.name} (kopia)` : 'Moja karta');
  }));
  $('card-delete').addEventListener('click', () => run(async () => {
    if (!confirm(`Usunąć kartę „${meta.name}”? Tego nie można cofnąć.`)) return;
    const { id } = meta;
    clearTimeout(timer);
    while (saving) await saving;
    await C.remove(id);
    setMeta(null);
    conflict = false;
    cards = cards.filter((c) => c.id !== id);
    if (cards.length) await open(cards[0].id);
    else say('Usunięto kartę. Jej treść została w edytorze.');
  }));
  $('card-reload').addEventListener('click', () => run(() => open(meta.id)));
  $('card-name').addEventListener('input', (e) => { if (meta) { meta.name = e.target.value; markDirty(); } });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else if (C.user() && !conflict) run(sync);
  });
  window.addEventListener('online', flush);

  run(async () => {
    try {
      await C.finishSignIn();
    } catch (e) {
      console.error(e);
      $('sign-in-error').textContent = 'Logowanie się nie udało. Spróbuj ponownie.';
    }
    await start();
  });
})();
