# habit-print

Generator miesięcznej listy do fizycznego odhaczania. Tworzy PDF A4 na jednej stronie.

## Uruchomienie

Otwórz `index.html` w Edge, Chrome lub Firefox. Bez instalacji i internetu.
Ustawienia zapisują się w przeglądarce (localStorage), więc nie przechodzą między przeglądarkami, chyba że zapiszesz kartę na koncie.

## Jak działa

- **Okres:** cały miesiąc albo zakres dat (do 45 dni). Przyciski wybierają obecny lub następny miesiąc, a strzałki przesuwają okres.
- **Kategorie:** „Odhaczanie” (kwadrat do odhaczenia) albo „Trening” (nazwa treningu i kwadrat obok).
- **Dni wolne:** dni tygodnia i przełącznik weekendów dla każdej kategorii. Na wydruku mają jasnoczerwone tło.
- **Treningi:** plan tygodnia, a do tego wybór treningu i zaznaczanie jego dni w podglądzie.
- **Kratki do odhaczania:** można je wyłączyć pod tytułem, wtedy pola są puste.
- **Kilka kratek na dzień:** od 1 do 4 w każdej kategorii, np. leki rano i wieczorem.
- **Podpisy kratek:** do 2 znaków, np. R i W, gdy kratek jest więcej niż jedna.
- **Żetony:** limit na okres, np. 2 cheat daye. Kółka do zamalowania na dole kartki.
- **Podsumowanie:** miejsce na wynik i liczba kratek pod każdą kategorią.
- **Zmienne w tytule:** np. `{MMMM YYYY}`, a dla ostatniego dnia okresu `{do:DD.MM}`.
- **Pojedyncze dni:** kliknij kratkę w podglądzie. Kliknięcie daty wyłącza cały dzień.

## Kod

- `js/model.js`: dane i reguły
- `js/layout.js`: układ strony w mm, wspólny dla podglądu i PDF
- `js/pdf.js`: zapis PDF bez bibliotek
- `js/app.js`: interfejs
- `js/cloud.js`, `js/cards.js`: konta i karty (Supabase), konfiguracja w `docs/KONTA.md`
- `tests.html`: testy, uruchamiane przez otwarcie w przeglądarce
