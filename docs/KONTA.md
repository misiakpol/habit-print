# Uruchomienie kont

Dopóki `js/config.js` jest pusty, sekcja „Moje karty” jest ukryta.

## 1. Supabase

1. Załóż projekt na https://supabase.com/dashboard. Wybierz region w UE.
2. **SQL Editor → New query**: wklej całość `supabase/schema.sql` i kliknij **Run**.
3. [URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration):
   - Site URL: `https://habit.misiauke.pl/`
   - Redirect URLs: `https://habit.misiauke.pl/` oraz `http://localhost:8123/` do testów

## 2. Google

1. W Supabase otwórz [Authentication → Providers → Google](https://supabase.com/dashboard/project/_/auth/providers?provider=Google) i skopiuj adres Callback URL.
2. W [Google Auth Platform](https://console.cloud.google.com/auth/clients/create) utwórz klienta typu **Web application**:
   - Authorized JavaScript origins: `https://habit.misiauke.pl`
   - Authorized redirect URIs: skopiowany Callback URL
   - Zakresy: tylko `openid`, `userinfo.email`, `userinfo.profile`
3. Client ID i Client Secret wklej w Supabase, włącz Google i zapisz. Secret nie może trafić do repo.
4. W sekcji [Audience](https://console.cloud.google.com/auth/audience) ustaw, kto może się logować. W trybie testowym tylko dodane osoby.

## 3. Aplikacja

Wpisz w `js/config.js` adres projektu i klucz `sb_publishable_...` (Settings → API Keys).
Nie używaj klucza `sb_secret_...` ani `service_role`.

## Jak to działa

- Karta zapisuje się sama około sekundy po zmianie.
- Kolumna `rev` wykrywa zmiany z innego urządzenia. Aplikacja nie nadpisuje wtedy nowszej wersji.
- Bez sieci zmiany czekają w przeglądarce.
- Dostępu do danych pilnuje Row Level Security w bazie.
