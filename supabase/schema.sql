-- Karty użytkowników. Wklej całość w Supabase: SQL Editor → New query → Run.
-- Każdy użytkownik widzi i zmienia wyłącznie swoje karty (Row Level Security).

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  data jsonb not null check (octet_length(data::text) <= 100000),
  rev integer not null default 1, -- rośnie przy każdym zapisie, wykrywa zmiany z innego urządzenia
  updated_at timestamptz not null default now()
);

create index cards_user_id_idx on public.cards (user_id);

alter table public.cards enable row level security;

revoke all on public.cards from anon, authenticated;
grant select, delete on public.cards to authenticated;
grant insert (name, data) on public.cards to authenticated;
grant update (name, data) on public.cards to authenticated;

create policy "Odczyt swoich kart" on public.cards
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Dodawanie swoich kart" on public.cards
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Zmiana swoich kart" on public.cards
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Usuwanie swoich kart" on public.cards
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Numer wersji i data ustawiane po stronie bazy
create function public.cards_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rev := old.rev + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger cards_before_update before update on public.cards
  for each row execute function public.cards_before_update();

-- Najwyżej 50 kart na użytkownika
create function public.cards_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.cards where user_id = new.user_id) >= 50 then
    raise exception 'card_limit';
  end if;
  return new;
end;
$$;
create trigger cards_limit before insert on public.cards
  for each row execute function public.cards_limit();

-- Usunięcie własnego konta razem z kartami
create function public.delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
