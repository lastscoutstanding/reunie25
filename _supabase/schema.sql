-- Database for the reunion site (reunie25/). Run once in the Supabase SQL editor.
-- Safe to run again: it only creates what is missing and replaces functions/policies.
--
-- Security model:
--   * Every visitor uses the public (publishable/anon) key; what they can do is decided
--     here by row level security, not by the website.
--   * A participant can read, change and delete only their own row.
--   * Visitors see other participants only through publieke_deelnemers(), which returns
--     null for every field the person chose to hide. E-mail addresses never leave the database.
--   * Comité members (table beheerders) get extra rights via is_beheerder().
--   * A beheerder with rol 'hoofdbeheerder' can also add and remove ordinary beheerders
--     on the site. Hoofdbeheerders themselves are only set here, in the SQL editor.
-- This folder starts with "_", so GitHub Pages does not publish it.

-- ---------------------------------------------------------------- tables

create table if not exists public.deelnemers (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           text not null,
  voornaam        text not null check (char_length(voornaam) between 1 and 60),
  achternaam      text not null default '' check (char_length(achternaam) <= 80),
  bijnaam         text not null default '' check (char_length(bijnaam) <= 40),
  geboortejaar    int  not null check (geboortejaar between 1930 and 2030),
  -- [{ "speltak": "Welpen", "rol": "lid" | "leiding", "van": 2003, "tot": 2006 | null, "naam": "Kabouters" }]
  -- naam (optional) = what the speltak was called then, chosen under "Heette toen"; max 30.
  takken          jsonb not null default '[]' check (jsonb_typeof(takken) = 'array' and jsonb_array_length(takken) <= 30),
  toon_voornaam   boolean not null default true,
  toon_achternaam boolean not null default false,
  toon_bijnaam    boolean not null default true,
  toon_leeftijd   boolean not null default true,
  toon_takken     boolean not null default true,
  sinds           date not null default current_date,
  aangemaakt      timestamptz not null default now(),
  bijgewerkt      timestamptz not null default now()
);

-- Columns added after the first version (no-ops on a fresh install).
alter table public.deelnemers add column if not exists bijnaam text not null default '' check (char_length(bijnaam) <= 40);
alter table public.deelnemers add column if not exists toon_bijnaam boolean not null default true;
-- Date the comité saw the payment; null = not paid yet. Only comité members can change it.
alter table public.deelnemers add column if not exists betaald_op date;
-- The optional old name per speltak ("Heette toen") is at most 30 characters.
create or replace function public.takken_namen_ok(t jsonb)
returns boolean
language sql immutable set search_path = public
as $$ select not exists (select 1 from jsonb_array_elements(t) e
                         where jsonb_typeof(e) = 'object' and char_length(coalesce(e ->> 'naam', '')) > 30); $$;
alter table public.deelnemers drop constraint if exists takken_namen_kort;
alter table public.deelnemers add constraint takken_namen_kort check (public.takken_namen_ok(takken));

-- Coming to the reunion? ja / misschien / nee. Only the participant and the comité see it;
-- visitors only get the totals (aantal_erbij). erbij_sinds = date of the last change.
alter table public.deelnemers add column if not exists erbij text not null default 'ja'
  check (erbij in ('ja', 'misschien', 'nee'));
alter table public.deelnemers add column if not exists erbij_sinds date;
update public.deelnemers set erbij_sinds = sinds where erbij_sinds is null;
alter table public.deelnemers alter column erbij_sinds set default current_date;

-- "Bijzonder scoutverleden" on the form: the years of the World Jamborees someone attended (names
-- in jamborees.txt) and whether they are an Eagle Scout. Shown as badges, with the speltakken.
alter table public.deelnemers add column if not exists jamborees int[] not null default '{}'
  check (cardinality(jamborees) <= 20 and 1920 <= all (jamborees) and 2100 >= all (jamborees));
alter table public.deelnemers add column if not exists eagle boolean not null default false;

-- The badge someone picks on the form, "<drawing>:<colour>" (lists EIGEN and KLEUREN in reunie.js),
-- or null. Only the form is checked, so a new drawing needs no change here; the site ignores
-- what it does not know.
alter table public.deelnemers add column if not exists eigen_insigne text
  check (eigen_insigne ~ '^[a-z]{2,12}:[a-z]{2,12}$');

-- E-mail addresses of comité members. No policies: not readable through the API at all.
create table if not exists public.beheerders (
  email text primary key
);
alter table public.beheerders add column if not exists rol text not null default 'beheerder'
  check (rol in ('beheerder', 'hoofdbeheerder'));
alter table public.beheerders add column if not exists toegevoegd_door text;  -- null = via the SQL editor
alter table public.beheerders add column if not exists toegevoegd_op date not null default current_date;
-- Daily update by mail (December 2026, see "dagmail" at the end): switched on per member;
-- dagmail_laatst = up to when the last mail (or a run with nothing new) went.
alter table public.beheerders add column if not exists dagmail boolean not null default false;
alter table public.beheerders add column if not exists dagmail_laatst timestamptz;

-- Addresses the comité removed and blocked: they cannot register again. No policies.
create table if not exists public.geblokkeerd (
  email text primary key,          -- lower case
  reden text,                      -- only for the comité
  door  text,                      -- who blocked it
  op    date not null default current_date
);

-- Registrations the comité parked for a while (something to check). While parked, someone is
-- not on the site, not counted, and cannot read or share anything at the Kampvuur, but stays
-- logged in and can still change their own registration. Releasing = deleting the row.
-- No policies: the reason is only for the comité (via geparkeerden()).
create table if not exists public.geparkeerd (
  deelnemer uuid primary key references public.deelnemers (id) on delete cascade,
  reden     text check (char_length(reden) <= 200),
  door      text,                    -- who parked it
  op        date not null default current_date
);

-- Stories (Herinneringen). Visible to participants once the comité placed them.
-- status: nieuw (waiting), geplaatst, afgewezen (with toelichting), gemeld (hidden after a report).
create table if not exists public.verhalen (
  id          uuid primary key default gen_random_uuid(),
  auteur      uuid not null references auth.users (id) on delete cascade,
  titel       text not null check (char_length(titel) between 1 and 80),
  tekst       text not null check (char_length(tekst) between 1 and 3000),
  speltak     text check (char_length(speltak) <= 40),
  jaar        int check (jaar between 1990 and 2030),
  toon_naam   boolean not null default true,
  status      text not null default 'nieuw' check (status in ('nieuw', 'geplaatst', 'afgewezen', 'gemeld')),
  toelichting text check (char_length(toelichting) <= 500),   -- comité to author, on afwijzen
  melding     text check (char_length(melding) <= 500),       -- reason given by whoever reported it
  gemeld_door text,
  gemeld_op   date,
  aangemaakt  timestamptz not null default now(),
  bijgewerkt  timestamptz not null default now()
);

alter table public.deelnemers enable row level security;
alter table public.beheerders enable row level security;
alter table public.geblokkeerd enable row level security;
alter table public.geparkeerd enable row level security;
alter table public.verhalen enable row level security;

-- Herinneringen (December 2026): a row in verhalen is a herinnering: text, photos (fotos.verhaal)
-- or both. Title and text may therefore be empty; the site makes sure there is text or a photo,
-- and a herinnering without text loses its row with its last photo (fotos_weg).
alter table public.verhalen alter column titel set default '';
alter table public.verhalen alter column tekst set default '';
alter table public.verhalen drop constraint if exists verhalen_titel_check;
alter table public.verhalen add constraint verhalen_titel_check check (char_length(titel) <= 80);
alter table public.verhalen drop constraint if exists verhalen_tekst_check;
alter table public.verhalen add constraint verhalen_tekst_check check (char_length(tekst) <= 3000);

-- ---------------------------------------------------------------- helpers

create or replace function public.is_beheerder()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from beheerders where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

-- Role of the logged-in user: 'beheerder', 'hoofdbeheerder' or null.
create or replace function public.mijn_rol()
returns text
language sql stable security definer set search_path = public
as $$
  select rol from beheerders where lower(email) = lower(auth.jwt() ->> 'email') limit 1;
$$;

create or replace function public.is_hoofdbeheerder()
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.mijn_rol() = 'hoofdbeheerder', false); $$;

-- Keep email in sync with the login and stamp updates; the client cannot change them.
create or replace function public.deelnemers_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  betaald date := new.betaald_op;
  keuze   text := new.erbij;
  jambo   int[] := new.jamborees;
  arend   boolean := new.eagle;
begin
  -- No login: SQL editor or table editor in the Supabase dashboard. Trusted, leave as is.
  if auth.uid() is null then return new; end if;
  -- Someone else's row: only zet_betaald(), zet_erbij() and wis_bijzonder() (comité)
  -- get here. Change nothing but betaald_op, erbij, jamborees and eagle.
  if tg_op = 'UPDATE' and old.id <> auth.uid() then
    new := old;
    new.betaald_op := betaald;
    new.erbij := keuze;
    new.jamborees := jambo;
    new.eagle := arend;
    if keuze is distinct from old.erbij then new.erbij_sinds := current_date; end if;
    new.bijgewerkt := now();
    return new;
  end if;
  new.email := auth.jwt() ->> 'email';
  new.bijgewerkt := now();
  if tg_op = 'UPDATE' then
    new.id := old.id; new.sinds := old.sinds; new.aangemaakt := old.aangemaakt;
    if not public.is_beheerder() then new.betaald_op := old.betaald_op; end if;
    new.erbij_sinds := case when new.erbij is distinct from old.erbij then current_date else old.erbij_sinds end;
  else
    if exists (select 1 from geblokkeerd where email = lower(new.email)) then
      raise exception 'geblokkeerd' using errcode = '42501';
    end if;
    new.sinds := current_date; new.aangemaakt := now();
    new.betaald_op := null;
    new.erbij_sinds := current_date;
  end if;
  return new;
end;
$$;

drop trigger if exists deelnemers_stempel on public.deelnemers;
create trigger deelnemers_stempel before insert or update on public.deelnemers
  for each row execute function public.deelnemers_stempel();

-- Stories: the author can only write content; status and comité fields are set here.
-- Comité functions set reunie.comite = '1' for their own changes.
create or replace function public.verhalen_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.bijgewerkt := now();
  if auth.uid() is null or current_setting('reunie.comite', true) = '1' then return new; end if;
  if tg_op = 'INSERT' then
    new.auteur := auth.uid(); new.aangemaakt := now();
  else
    new.id := old.id; new.auteur := old.auteur; new.aangemaakt := old.aangemaakt;
    -- Speltak, year or showing your name: no new review (since December 2026).
    if new.titel is not distinct from old.titel and new.tekst is not distinct from old.tekst then
      new.status := old.status; new.toelichting := old.toelichting;
      new.melding := old.melding; new.gemeld_door := old.gemeld_door; new.gemeld_op := old.gemeld_op;
      return new;
    end if;
  end if;
  -- Every new story and every new title or text waits for the comité again.
  new.status := 'nieuw'; new.toelichting := null;
  new.melding := null; new.gemeld_door := null; new.gemeld_op := null;
  return new;
end;
$$;

drop trigger if exists verhalen_stempel on public.verhalen;
create trigger verhalen_stempel before insert or update on public.verhalen
  for each row execute function public.verhalen_stempel();

-- Display name of the logged-in user for comité notes: voornaam, else e-mail.
create or replace function public.mijn_naam()
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce((select nullif(trim(voornaam), '') from deelnemers where id = auth.uid()), auth.jwt() ->> 'email');
$$;

-- Registered for the reunion (and not parked), or on the comité: may read and share stories.
create or replace function public.mag_verhalen()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from deelnemers d where d.id = auth.uid()
                       and not exists (select 1 from geparkeerd g where g.deelnemer = d.id))
          or public.is_beheerder(); $$;

-- ---------------------------------------------------------------- row level security

drop policy if exists "eigen rij of comite lezen" on public.deelnemers;
create policy "eigen rij of comite lezen" on public.deelnemers
  for select to authenticated using (id = auth.uid() or public.is_beheerder());

drop policy if exists "eigen rij maken" on public.deelnemers;
create policy "eigen rij maken" on public.deelnemers
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "eigen rij wijzigen" on public.deelnemers;
create policy "eigen rij wijzigen" on public.deelnemers
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "eigen rij of comite verwijderen" on public.deelnemers;
create policy "eigen rij of comite verwijderen" on public.deelnemers
  for delete to authenticated using (id = auth.uid() or public.is_beheerder());

drop policy if exists "eigen verhalen lezen" on public.verhalen;
create policy "eigen verhalen lezen" on public.verhalen
  for select to authenticated using (auteur = auth.uid());

drop policy if exists "verhaal delen" on public.verhalen;
create policy "verhaal delen" on public.verhalen
  for insert to authenticated with check (auteur = auth.uid() and public.mag_verhalen());

drop policy if exists "eigen verhaal wijzigen" on public.verhalen;
create policy "eigen verhaal wijzigen" on public.verhalen
  for update to authenticated using (auteur = auth.uid()) with check (auteur = auth.uid());

drop policy if exists "eigen verhaal verwijderen" on public.verhalen;
create policy "eigen verhaal verwijderen" on public.verhalen
  for delete to authenticated using (auteur = auth.uid());

-- ---------------------------------------------------------------- public functions

-- Everyone who shows at least something, with hidden fields as null. Oldest first.
-- foto_toen / foto_nu: file path (without .jpg) of the profile photos, only for logged-in
-- participants and the comité (see "profile photos" below); null for visitors. comite: on the
-- comité (December 2026), also only for logged-in participants.
-- Dropped first because the returned columns changed; grants are set again below.
-- plpgsql, so it may refer to public.profielfotos, which is created further down.
drop function if exists public.publieke_deelnemers();
create function public.publieke_deelnemers()
returns table (voornaam text, achternaam text, bijnaam text, geboortejaar int, takken jsonb, foto_toen text, foto_nu text, comite boolean, insignes text[], jamborees int[], eagle boolean, eigen_insigne text)
language plpgsql stable security definer set search_path = public
as $$
declare
  kijk boolean := mag_verhalen();
begin
  return query
  select case when d.toon_voornaam then d.voornaam end,
         case when d.toon_achternaam and d.achternaam <> '' then d.achternaam end,
         case when d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end,
         case when d.toon_leeftijd then d.geboortejaar end,
         case when d.toon_takken and jsonb_array_length(d.takken) > 0 then d.takken end,
         case when kijk then (select p.pad from profielfotos p where p.auteur = d.id and p.soort = 'toen'
                                and p.status = 'zichtbaar' order by p.aangemaakt desc limit 1) end,
         case when kijk then (select p.pad from profielfotos p where p.auteur = d.id and p.soort = 'nu'
                                and p.status = 'zichtbaar' order by p.aangemaakt desc limit 1) end,
         -- On the comité (label and "✉️ Stuur het comité een bericht" on the card): only for participants.
         case when kijk then exists (select 1 from beheerders b where lower(b.email) = lower(d.email)) end,
         -- Badges for taking part (insigne_stand(), at the end of this file): only for participants,
         -- and only on a card that shows a name. The badges for years come from takken, on the page.
         case when kijk and (d.toon_voornaam or (d.toon_achternaam and d.achternaam <> '') or (d.toon_bijnaam and d.bijnaam <> ''))
              then insignes_van(d.id) end,
         case when d.toon_takken and cardinality(d.jamborees) > 0 then d.jamborees end,
         d.toon_takken and d.eagle,
         d.eigen_insigne
  from deelnemers d
  where (d.toon_voornaam or (d.toon_achternaam and d.achternaam <> '') or (d.toon_bijnaam and d.bijnaam <> '') or d.toon_leeftijd
     or (d.toon_takken and jsonb_array_length(d.takken) > 0))
    and not exists (select 1 from geparkeerd g where g.deelnemer = d.id)
  order by d.aangemaakt;
end;
$$;

create or replace function public.aantal_deelnemers()
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from deelnemers d where not exists (select 1 from geparkeerd g where g.deelnemer = d.id); $$;

-- How many said ja, misschien and nee, e.g. {"ja": 42, "misschien": 11, "nee": 6}.
-- Totals only: who chose what is for the participant and the comité.
create or replace function public.aantal_erbij()
returns jsonb
language sql stable security definer set search_path = public
as $$ select coalesce(jsonb_object_agg(erbij, n), '{}') from (select erbij, count(*)::int n from deelnemers d
                    where not exists (select 1 from geparkeerd g where g.deelnemer = d.id) group by erbij) t; $$;

-- Unsubscribe: removes the login itself; the deelnemers row goes with it (on delete cascade).
-- Since 6 December 2026 the first and last name stay on the Iedereen list (status nee, bron
-- 'uitgeschreven', one log line), so the comité does not invite them again. Nothing else; the
-- site says so before unsubscribing, and so does the privacy statement.
create or replace function public.verwijder_mij()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  d deelnemers;
  g uuid;
begin
  select * into d from deelnemers where id = auth.uid();
  if d.id is not null and trim(d.voornaam) <> '' then
    insert into gezochten (voornaam, achternaam, status, bron)
      values (left(trim(d.voornaam), 60), left(trim(d.achternaam), 80), 'nee', 'uitgeschreven') returning id into g;
    insert into gebeurtenissen (gezocht, wat) values (g, 'uitgeschreven');
  end if;
  -- A spelbeheerder's address goes too (the work in the Speurtocht stays).
  if d.id is not null then delete from spelbeheerders s where s.email = lower(d.email); end if;
  delete from auth.users where id = auth.uid();
end;
$$;

-- Comité: mark a registration as paid (today) or not paid. Returns the new date or null.
create or replace function public.zet_betaald(deelnemer uuid, betaald boolean)
returns date
language plpgsql security definer set search_path = public
as $$
declare
  datum date;
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  update deelnemers set betaald_op = case when betaald then coalesce(betaald_op, current_date) end
    where id = deelnemer returning betaald_op into datum;
  return datum;
end;
$$;

-- Comité: change whether someone comes (ja / misschien / nee). Returns the date of the change.
create or replace function public.zet_erbij(deelnemer uuid, keuze text)
returns date
language plpgsql security definer set search_path = public
as $$
declare
  datum date;
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  update deelnemers set erbij = keuze where id = deelnemer returning erbij_sinds into datum;
  return datum;
end;
$$;

-- Comité: remove the World Jamborees and Eagle Scout someone filled in (a joke). Never adds.
create or replace function public.wis_bijzonder(deelnemer uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  update deelnemers set jamborees = '{}', eagle = false where id = deelnemer;
end;
$$;

-- Comité: list of comité members, with the name if they registered for the reunion, and whether
-- they get the daily update by mail. (The column dagmail was added in December 2026, so the old
-- function is dropped first; its grants follow below.)
drop function if exists public.comite();
create function public.comite()
returns table (email text, rol text, toegevoegd_door text, toegevoegd_op date, naam text, dagmail boolean)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  return query
    select b.email, b.rol, b.toegevoegd_door, b.toegevoegd_op,
           (select nullif(trim(d.voornaam || ' ' || d.achternaam), '') from deelnemers d
             where lower(d.email) = lower(b.email) limit 1),
           b.dagmail
    from beheerders b
    order by b.rol desc, b.toegevoegd_op, b.email;
end;
$$;

-- Hoofdbeheerder: add an ordinary beheerder. Does nothing if the address is already in the list.
create or replace function public.comite_toevoegen(adres text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a text := lower(trim(adres));
begin
  if not is_hoofdbeheerder() then raise exception 'alleen voor hoofdbeheerders' using errcode = '42501'; end if;
  if a !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'ongeldig e-mailadres' using errcode = '22023'; end if;
  if exists (select 1 from beheerders where lower(email) = a) then return; end if;
  insert into beheerders (email, rol, toegevoegd_door)
    values (a, 'beheerder', coalesce((select nullif(trim(voornaam), '') from deelnemers where id = auth.uid()),
                                     auth.jwt() ->> 'email'));
end;
$$;

-- Hoofdbeheerder: remove an ordinary beheerder. Hoofdbeheerders can only be removed in the SQL editor.
create or replace function public.comite_weghalen(adres text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_hoofdbeheerder() then raise exception 'alleen voor hoofdbeheerders' using errcode = '42501'; end if;
  delete from beheerders where lower(email) = lower(trim(adres)) and rol = 'beheerder';
end;
$$;

-- Comité: remove a registration and its login, optionally blocking the address.
-- Not for yourself (that is uitschrijven) and comité addresses cannot be blocked.
create or replace function public.verwijder_deelnemer(deelnemer uuid, blokkeer boolean default false, waarom text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  adres text;
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  if deelnemer = auth.uid() then raise exception 'zelf' using errcode = '22023'; end if;
  select lower(email) into adres from deelnemers where id = deelnemer;
  if adres is null then return; end if;
  if blokkeer then
    if exists (select 1 from beheerders where lower(email) = adres) then raise exception 'comitelid' using errcode = '22023'; end if;
    insert into geblokkeerd (email, reden, door)
      values (adres, nullif(trim(waarom), ''),
              coalesce((select nullif(trim(voornaam), '') from deelnemers where id = auth.uid()), auth.jwt() ->> 'email'))
      on conflict (email) do update set reden = excluded.reden, door = excluded.door, op = current_date;
  end if;
  delete from spelbeheerders s where s.email = adres;   -- the work in the Speurtocht stays
  delete from auth.users where id = deelnemer;
end;
$$;

-- Comité: blocked addresses, newest first.
create or replace function public.geblokkeerde()
returns table (email text, reden text, door text, op date)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  return query select g.email, g.reden, g.door, g.op from geblokkeerd g order by g.op desc, g.email;
end;
$$;

-- Comité: unblock an address.
create or replace function public.deblokkeer(adres text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  delete from geblokkeerd where email = lower(trim(adres));
end;
$$;

-- Comité: park a registration (see table geparkeerd). Not yourself, not a comité address.
-- Parking again only updates the reason.
create or replace function public.parkeer(deelnemer uuid, waarom text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  adres text;
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  if deelnemer = auth.uid() then raise exception 'zelf_parkeren' using errcode = '22023'; end if;
  select lower(email) into adres from deelnemers where id = deelnemer;
  if adres is null then return; end if;
  if exists (select 1 from beheerders where lower(email) = adres) then raise exception 'comite_parkeren' using errcode = '22023'; end if;
  insert into geparkeerd (deelnemer, reden, door)
    values (deelnemer, nullif(trim(waarom), ''),
            coalesce((select nullif(trim(voornaam), '') from deelnemers where id = auth.uid()), auth.jwt() ->> 'email'))
    on conflict on constraint geparkeerd_pkey do update set reden = excluded.reden;
end;
$$;

-- Comité: release a parked registration; everything works again, no new login needed.
create or replace function public.geef_vrij(deelnemer uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  delete from geparkeerd g where g.deelnemer = geef_vrij.deelnemer;
end;
$$;

-- Comité: parked registrations with reason, who and since when.
create or replace function public.geparkeerden()
returns table (deelnemer uuid, reden text, door text, op date)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comité' using errcode = '42501'; end if;
  return query select g.deelnemer, g.reden, g.door, g.op from geparkeerd g;
end;
$$;

-- Registration form: a blocked address gets no code. Tells only whether an address is blocked.
create or replace function public.is_geblokkeerd_adres(adres text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from geblokkeerd where email = lower(trim(adres))); $$;

-- Number of placed herinneringen, for the teaser visitors see. plpgsql: fotos.verhaal is added further down.
create or replace function public.aantal_verhalen()
returns int
language plpgsql stable security definer set search_path = public
as $$
begin
  return (select count(*)::int from verhalen v where v.status = 'geplaatst'
            and (trim(v.tekst) <> '' or exists (select 1 from fotos f where f.verhaal = v.id and f.status = 'geplaatst')));
end;
$$;

-- Stories for participants: all placed ones plus your own (any status). The author's name
-- follows what they show on "Wie komen er?", and is left out when toon_naam is off.
create or replace function public.verhalen_lijst()
returns table (id uuid, titel text, tekst text, speltak text, jaar int, eigen boolean, status text,
               toelichting text, toon_naam boolean, voornaam text, bijnaam text, achternaam text, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  return query
    select v.id, v.titel, v.tekst, v.speltak, v.jaar, v.auteur = auth.uid(), v.status,
           case when v.auteur = auth.uid() then v.toelichting end, v.toon_naam,
           case when v.toon_naam and d.toon_voornaam then d.voornaam end,
           case when v.toon_naam and d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end,
           case when v.toon_naam and d.toon_achternaam and d.achternaam <> '' then d.achternaam end,
           v.aangemaakt
    from verhalen v left join deelnemers d on d.id = v.auteur
    where (v.status = 'geplaatst' or v.auteur = auth.uid())
      and trim(v.tekst) <> ''        -- old site: a herinnering with photos only is not a story
    order by v.aangemaakt desc;
end;
$$;

-- Participant: report a placed story. It is hidden at once and goes to the comité.
create or replace function public.meld_verhaal(verhaal uuid, reden text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  perform set_config('reunie.comite', '1', true);
  update verhalen set status = 'gemeld', melding = left(nullif(trim(reden), ''), 500),
                      gemeld_door = mijn_naam(), gemeld_op = current_date
    where id = verhaal and status = 'geplaatst';
end;
$$;

-- Comité: stories waiting (nieuw) or reported (gemeld), oldest first, with the full author name.
create or replace function public.te_beoordelen()
returns table (id uuid, titel text, tekst text, speltak text, jaar int, toon_naam boolean, status text,
               melding text, gemeld_door text, gemeld_op date, auteur_naam text, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select v.id, v.titel, v.tekst, v.speltak, v.jaar, v.toon_naam, v.status, v.melding, v.gemeld_door, v.gemeld_op,
           coalesce(nullif(trim(d.voornaam || ' ' || d.achternaam), ''), u.email::text), v.aangemaakt
    from verhalen v left join deelnemers d on d.id = v.auteur left join auth.users u on u.id = v.auteur
    where v.status in ('nieuw', 'gemeld')
    order by v.aangemaakt;
end;
$$;

-- Comité: actie = 'plaatsen', 'afwijzen' (with notitie for the author), 'aanpassen' (nieuwe_titel,
-- nieuwe_tekst) or 'verwijderen'. Parameter names differ from the columns on purpose.
-- A herinnering: placing also places its waiting photos; verwijderen returns the photo paths, so
-- the site can delete the files (since December 2026).
drop function if exists public.beoordeel_verhaal(uuid, text, text, text, text);
create or replace function public.beoordeel_verhaal(verhaal uuid, actie text, notitie text default null,
                                                    nieuwe_titel text default null, nieuwe_tekst text default null)
returns setof text
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  perform set_config('reunie.comite', '1', true);
  if actie = 'plaatsen' then
    update verhalen v set status = 'geplaatst', toelichting = null, melding = null, gemeld_door = null, gemeld_op = null
      where v.id = verhaal;
    update fotos f set status = 'geplaatst', bijgewerkt = now()
      where f.verhaal = beoordeel_verhaal.verhaal and f.status = 'nieuw';
  elsif actie = 'afwijzen' then
    update verhalen v set status = 'afgewezen', toelichting = left(nullif(trim(notitie), ''), 500)
      where v.id = verhaal;
  elsif actie = 'aanpassen' then
    update verhalen v set titel = nieuwe_titel, tekst = nieuwe_tekst where v.id = verhaal;
  elsif actie = 'verwijderen' then
    return query select f.pad from fotos f where f.verhaal = beoordeel_verhaal.verhaal
                 union all select r.beeld from reacties r where r.verhaal = beoordeel_verhaal.verhaal and r.beeld is not null;
    delete from verhalen v where v.id = verhaal;
  else
    raise exception 'onbekende actie' using errcode = '22023';
  end if;
end;
$$;

-- Login page: comité members may log in without a registration, so their login is created
-- on first use. Tells only whether an address is on the comité list.
create or replace function public.is_comite_adres(adres text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from beheerders where lower(email) = lower(trim(adres))); $$;

-- Supabase grants new functions to anon and authenticated by default: take that away
-- first, then grant only what each role needs.
revoke all on function public.publieke_deelnemers() from public, anon, authenticated;
revoke all on function public.aantal_deelnemers() from public, anon, authenticated;
revoke all on function public.verwijder_mij() from public, anon, authenticated;
revoke all on function public.is_beheerder() from public, anon, authenticated;
revoke all on function public.deelnemers_stempel() from public, anon, authenticated;
revoke all on function public.zet_betaald(uuid, boolean) from public, anon, authenticated;
revoke all on function public.zet_erbij(uuid, text) from public, anon, authenticated;
revoke all on function public.wis_bijzonder(uuid) from public, anon, authenticated;
revoke all on function public.aantal_erbij() from public, anon, authenticated;
revoke all on function public.mijn_rol() from public, anon, authenticated;
revoke all on function public.is_hoofdbeheerder() from public, anon, authenticated;
revoke all on function public.comite() from public, anon, authenticated;
revoke all on function public.comite_toevoegen(text) from public, anon, authenticated;
revoke all on function public.comite_weghalen(text) from public, anon, authenticated;
revoke all on function public.is_comite_adres(text) from public, anon, authenticated;
revoke all on function public.verwijder_deelnemer(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.geblokkeerde() from public, anon, authenticated;
revoke all on function public.deblokkeer(text) from public, anon, authenticated;
revoke all on function public.is_geblokkeerd_adres(text) from public, anon, authenticated;
revoke all on function public.parkeer(uuid, text) from public, anon, authenticated;
revoke all on function public.geef_vrij(uuid) from public, anon, authenticated;
revoke all on function public.geparkeerden() from public, anon, authenticated;
revoke all on function public.verhalen_stempel() from public, anon, authenticated;
revoke all on function public.mijn_naam() from public, anon, authenticated;
revoke all on function public.mag_verhalen() from public, anon, authenticated;
revoke all on function public.aantal_verhalen() from public, anon, authenticated;
revoke all on function public.verhalen_lijst() from public, anon, authenticated;
revoke all on function public.meld_verhaal(uuid, text) from public, anon, authenticated;
revoke all on function public.te_beoordelen() from public, anon, authenticated;
revoke all on function public.beoordeel_verhaal(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.publieke_deelnemers() to anon, authenticated;
grant execute on function public.aantal_deelnemers() to anon, authenticated;
grant execute on function public.verwijder_mij() to authenticated;
grant execute on function public.is_beheerder() to authenticated;
grant execute on function public.zet_betaald(uuid, boolean) to authenticated;
grant execute on function public.zet_erbij(uuid, text) to authenticated;
grant execute on function public.wis_bijzonder(uuid) to authenticated;
grant execute on function public.aantal_erbij() to anon, authenticated;
grant execute on function public.mijn_rol() to authenticated;
grant execute on function public.is_hoofdbeheerder() to authenticated;
grant execute on function public.comite() to authenticated;
grant execute on function public.comite_toevoegen(text) to authenticated;
grant execute on function public.comite_weghalen(text) to authenticated;
grant execute on function public.is_comite_adres(text) to anon, authenticated;
grant execute on function public.verwijder_deelnemer(uuid, boolean, text) to authenticated;
grant execute on function public.geblokkeerde() to authenticated;
grant execute on function public.deblokkeer(text) to authenticated;
grant execute on function public.is_geblokkeerd_adres(text) to anon, authenticated;
grant execute on function public.parkeer(uuid, text) to authenticated;
grant execute on function public.geef_vrij(uuid) to authenticated;
grant execute on function public.geparkeerden() to authenticated;
grant execute on function public.mag_verhalen() to authenticated;
grant execute on function public.aantal_verhalen() to anon, authenticated;
grant execute on function public.verhalen_lijst() to authenticated;
grant execute on function public.meld_verhaal(uuid, text) to authenticated;
grant execute on function public.te_beoordelen() to authenticated;
grant execute on function public.beoordeel_verhaal(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- photos (Herinneringen > Foto's)
-- Files live in the private Storage bucket "fotos": <auteur>/<id>.jpg (max 1600 px) and
-- <auteur>/<id>-klein.jpg (400 px), both made in the browser. A row in public.fotos says who
-- shared it and whether it is placed. Same flow as the stories; max 30 photos per person.
-- Files are removed by the site through the Storage API (SQL cannot delete them).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('fotos', 'fotos', false, 1048576, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

create table if not exists public.fotos (
  id          uuid primary key default gen_random_uuid(),
  auteur      uuid not null references auth.users (id) on delete cascade,
  pad         text not null unique,       -- '<auteur>/<id>' without extension
  groep       uuid,                       -- photos sent in one go
  titel       text not null default '' check (char_length(titel) <= 80),
  speltak     text check (char_length(speltak) <= 40),
  jaar        int check (jaar between 1990 and 2030),
  toon_naam   boolean not null default true,
  breedte     int, hoogte int,
  status      text not null default 'nieuw' check (status in ('nieuw', 'geplaatst', 'gemeld', 'afgewezen')),
  melding     text check (char_length(melding) <= 500),
  gemeld_door text,
  gemeld_op   date,
  aangemaakt  timestamptz not null default now()
);
alter table public.fotos enable row level security;

-- Rejected photos (status 'afgewezen'): the comité wrote a toelichting, the big file is gone and
-- only the thumbnail stays, so the uploader sees which photo it was. "Oké, weghalen" removes it.
alter table public.fotos add column if not exists toelichting text check (char_length(toelichting) <= 500);
alter table public.fotos drop constraint if exists fotos_status_check;
alter table public.fotos add constraint fotos_status_check check (status in ('nieuw', 'geplaatst', 'gemeld', 'afgewezen'));

-- Group photos for the Speurtocht: speur = 'voorgesteld' (the uploader proposes it), 'dossier' (a
-- dossier was made of it) or 'nee' (not chosen); groot = there is also a sharper <pad>-groot.jpg
-- (max 3000 px) for zooming in.
alter table public.fotos add column if not exists speur text check (speur in ('voorgesteld', 'dossier', 'nee'));
alter table public.fotos add column if not exists groot boolean not null default false;

-- When a photo last needed the comité (upload or report), for the "new since you looked" badges.
alter table public.fotos add column if not exists bijgewerkt timestamptz;
update public.fotos set bijgewerkt = coalesce(gemeld_op::timestamptz, aangemaakt) where bijgewerkt is null;
alter table public.fotos alter column bijgewerkt set default now();

-- Herinneringen (December 2026): every photo belongs to a herinnering (fotos.verhaal), shown in
-- volgorde; titel is its caption. Speltak, year and toon_naam follow the herinnering (triggers
-- further down). Each photo keeps its own status, so one photo can be reported or rejected alone.
alter table public.fotos add column if not exists verhaal uuid references public.verhalen (id) on delete cascade;
alter table public.fotos add column if not exists volgorde int not null default 0;
create index if not exists fotos_verhaal on public.fotos (verhaal);

create or replace function public.fotos_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or current_setting('reunie.comite', true) = '1' then return new; end if;
  if fotos_geteld(auth.uid()) >= fotos_max(auth.uid()) then      -- see "photo in a message" below
    raise exception 'max' using errcode = '22023';
  end if;
  if not exists (select 1 from verhalen v where v.id = new.verhaal and v.auteur = auth.uid()) then
    raise exception 'verhaal' using errcode = '42501';
  end if;
  if (select count(*) from fotos f where f.verhaal = new.verhaal and f.status <> 'afgewezen') >= 10 then
    raise exception 'max10' using errcode = '22023';
  end if;
  new.auteur := auth.uid(); new.status := 'nieuw'; new.aangemaakt := now(); new.bijgewerkt := now();
  new.melding := null; new.gemeld_door := null; new.gemeld_op := null; new.toelichting := null;
  new.speur := case when new.speur = 'voorgesteld' then 'voorgesteld' end;   -- see the Speurtocht below
  if new.pad not like auth.uid()::text || '/%' then raise exception 'pad' using errcode = '22023'; end if;
  return new;
end;
$$;

drop trigger if exists fotos_stempel on public.fotos;
create trigger fotos_stempel before insert on public.fotos
  for each row execute function public.fotos_stempel();

drop policy if exists "eigen fotos lezen" on public.fotos;
create policy "eigen fotos lezen" on public.fotos
  for select to authenticated using (auteur = auth.uid());
drop policy if exists "foto delen" on public.fotos;
create policy "foto delen" on public.fotos
  for insert to authenticated with check (auteur = auth.uid() and public.mag_verhalen());
drop policy if exists "eigen foto verwijderen" on public.fotos;
create policy "eigen foto verwijderen" on public.fotos
  for delete to authenticated using (auteur = auth.uid());

-- May the logged-in user see this file? Your own, placed ones (participants) and all (comité).
-- Also profile photos: your own, visible ones (participants) and all (comité), and Speurtocht
-- dossiers: visible ones (participants) and all (who manages the Speurtocht). A dossier whose
-- image was replaced (speurtocht/<dossier>-…, e.g. someone made unrecognisable) only shows the
-- new version to participants, not the original (3 December 2026).
-- Photos in messages (reactie/<uuid>): your own, all (comité), and visible messages whose
-- herinnering or loose message is visible too (participants).
-- plpgsql, so it may refer to public.profielfotos, public.dossiers and public.reacties, created further down.
create or replace function public.foto_zichtbaar(naam text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
begin
  return exists (select 1 from fotos f
    where naam in (f.pad || '.jpg', f.pad || '-klein.jpg', f.pad || '-groot.jpg')
      and (f.auteur = auth.uid() or public.is_beheerder()
           or (f.status = 'geplaatst' and public.mag_verhalen()
               and exists (select 1 from verhalen v where v.id = f.verhaal and v.status = 'geplaatst'))))
  or exists (select 1 from profielfotos p
    where naam = p.pad || '.jpg'
      and (p.auteur = auth.uid() or public.is_beheerder() or (p.status = 'zichtbaar' and public.mag_verhalen())))
  or exists (select 1 from reacties r
    where naam in (r.beeld || '.jpg', r.beeld || '-klein.jpg')
      and (r.auteur = auth.uid() or public.is_beheerder()
           or (r.status = 'zichtbaar' and public.mag_verhalen()
               and (r.verhaal is null or exists (select 1 from verhalen v where v.id = r.verhaal and v.status = 'geplaatst'))
               and (r.ouder is null or exists (select 1 from reacties o where o.id = r.ouder and o.status = 'zichtbaar')))))
  or exists (select 1 from dossiers o
    where (public.mag_speur_beheren()
           and naam in (o.pad || '.jpg', o.pad || '-klein.jpg', coalesce(o.beeld, o.pad) || '.jpg', o.beeld || '-klein.jpg'))
       or (public.dossier_zichtbaar(o.id) and public.mag_verhalen()
           and naam = any (case when o.beeld like 'speurtocht/' || o.id || '-%'
                                then array[o.beeld || '.jpg', o.beeld || '-klein.jpg']
                                else array[o.pad || '.jpg', o.pad || '-klein.jpg', coalesce(o.beeld, o.pad) || '.jpg'] end)));
end;
$$;

drop policy if exists "fotos uploaden" on storage.objects;
create policy "fotos uploaden" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text and public.mag_verhalen());
-- Storage only deletes files you may also select. The site deletes the row first, so your own
-- folder (and everything, for the comité) stays selectable without a row; otherwise files of
-- removed photos would stay behind.
drop policy if exists "fotos bekijken" on storage.objects;
create policy "fotos bekijken" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_beheerder()
                                  or public.foto_zichtbaar(name)));
drop policy if exists "fotos verwijderen" on storage.objects;
create policy "fotos verwijderen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_beheerder()));

create or replace function public.aantal_fotos()
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from fotos f join verhalen v on v.id = f.verhaal where f.status = 'geplaatst' and v.status = 'geplaatst'; $$;

-- Placed photos plus your own, newest first; the name follows "Wie komen er?" like the stories.
create or replace function public.fotos_lijst()
returns table (id uuid, pad text, titel text, speltak text, jaar int, eigen boolean, status text,
               voornaam text, bijnaam text, achternaam text, breedte int, hoogte int, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  return query
    select f.id, f.pad, f.titel, f.speltak, f.jaar, f.auteur = auth.uid(), f.status,
           case when f.toon_naam and d.toon_voornaam then d.voornaam end,
           case when f.toon_naam and d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end,
           case when f.toon_naam and d.toon_achternaam and d.achternaam <> '' then d.achternaam end,
           f.breedte, f.hoogte, f.aangemaakt
    from fotos f left join deelnemers d on d.id = f.auteur
    where f.status = 'geplaatst' or (f.auteur = auth.uid() and f.status <> 'afgewezen')
    order by f.aangemaakt desc, f.id;
end;
$$;

create or replace function public.meld_foto(foto uuid, reden text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  perform set_config('reunie.comite', '1', true);
  update fotos set status = 'gemeld', melding = left(nullif(trim(reden), ''), 500),
                   gemeld_door = mijn_naam(), gemeld_op = current_date, bijgewerkt = now()
    where id = foto and status = 'geplaatst';
end;
$$;

-- Comité: new and reported photos, grouped by upload, oldest first.
create or replace function public.fotos_te_beoordelen()
returns table (id uuid, pad text, groep uuid, titel text, speltak text, jaar int, toon_naam boolean, status text,
               melding text, gemeld_door text, gemeld_op date, auteur_naam text, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select f.id, f.pad, f.groep, f.titel, f.speltak, f.jaar, f.toon_naam, f.status, f.melding, f.gemeld_door, f.gemeld_op,
           coalesce(nullif(trim(d.voornaam || ' ' || d.achternaam), ''), u.email::text), f.aangemaakt
    from fotos f left join deelnemers d on d.id = f.auteur left join auth.users u on u.id = f.auteur
    where f.status in ('nieuw', 'gemeld')
    order by f.aangemaakt, f.id;
end;
$$;

-- Comité: actie 'plaatsen', 'afwijzen' (with notitie for the uploader) or 'verwijderen'.
-- Returns the pad of a rejected or removed photo, so the site can delete its files: on
-- afwijzen only the big one, the thumbnail stays for the uploader.
drop function if exists public.beoordeel_foto(uuid, text);
create or replace function public.beoordeel_foto(foto uuid, actie text, notitie text default null)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  weg text;
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  perform set_config('reunie.comite', '1', true);
  if actie = 'plaatsen' then
    update fotos set status = 'geplaatst', melding = null, gemeld_door = null, gemeld_op = null where id = foto;
  elsif actie = 'afwijzen' then
    update fotos set status = 'afgewezen', toelichting = left(nullif(trim(notitie), ''), 500),
                     melding = null, gemeld_door = null, gemeld_op = null, bijgewerkt = now()
      where id = foto and status in ('nieuw', 'gemeld') returning pad into weg;
    delete from hartjes h where h.foto = beoordeel_foto.foto;
  elsif actie = 'verwijderen' then
    delete from fotos where id = foto returning pad into weg;
  else
    raise exception 'onbekende actie' using errcode = '22023';
  end if;
  return weg;
end;
$$;

-- Comité: placed photos and the space all photo files take, in bytes.
create or replace function public.foto_opslag()
returns table (geplaatst int, bytes bigint)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query select (select count(*)::int from fotos where status = 'geplaatst'),
                      (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o where o.bucket_id = 'fotos');
end;
$$;

-- Comité (or you yourself): photo paths of a participant, to delete the files before removing
-- the registration. plpgsql, so it may refer to public.reacties, created further down.
create or replace function public.fotos_van(deelnemer uuid)
returns setof text
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_beheerder() and deelnemer is distinct from auth.uid() then
    raise exception 'alleen voor het comite' using errcode = '42501';
  end if;
  return query select pad from fotos where auteur = deelnemer
               union all select pad from profielfotos where auteur = deelnemer
               union all select beeld from reacties where auteur = deelnemer and beeld is not null;
end;
$$;

-- Uploader or comité: change the title, speltak and year of a photo. The photo itself stays
-- the same, so it keeps its status (no new review).
create or replace function public.bewerk_foto(foto uuid, titel text, speltak text, jaar int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from fotos f where f.id = foto and (f.auteur = auth.uid() or is_beheerder())) then
    raise exception 'geen toegang' using errcode = '42501';
  end if;
  update fotos f set titel = left(coalesce(trim(bewerk_foto.titel), ''), 80),
                     speltak = nullif(trim(bewerk_foto.speltak), ''),
                     jaar = bewerk_foto.jaar
    where f.id = foto;
end;
$$;

revoke all on function public.fotos_stempel() from public, anon, authenticated;
revoke all on function public.foto_zichtbaar(text) from public, anon, authenticated;
revoke all on function public.aantal_fotos() from public, anon, authenticated;
revoke all on function public.fotos_lijst() from public, anon, authenticated;
revoke all on function public.meld_foto(uuid, text) from public, anon, authenticated;
revoke all on function public.fotos_te_beoordelen() from public, anon, authenticated;
revoke all on function public.beoordeel_foto(uuid, text, text) from public, anon, authenticated;
revoke all on function public.foto_opslag() from public, anon, authenticated;
revoke all on function public.fotos_van(uuid) from public, anon, authenticated;
revoke all on function public.bewerk_foto(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.foto_zichtbaar(text) to authenticated;
grant execute on function public.aantal_fotos() to anon, authenticated;
grant execute on function public.fotos_lijst() to authenticated;
grant execute on function public.meld_foto(uuid, text) to authenticated;
grant execute on function public.fotos_te_beoordelen() to authenticated;
grant execute on function public.beoordeel_foto(uuid, text, text) to authenticated;
grant execute on function public.foto_opslag() to authenticated;
grant execute on function public.fotos_van(uuid) to authenticated;
grant execute on function public.bewerk_foto(uuid, text, text, int) to authenticated;

-- ---------------------------------------------------------------- profile photos (toen en nu)
-- Optional round photos on the card on "Wie doen er mee?": one of toen (scouting days) and
-- one of nu. Cut out in the browser (200 px); only that circle is uploaded. File in the bucket
-- "fotos" at profiel/<random>.jpg: no user id in the path, so it cannot be linked to the
-- anonymous photos at Herinneringen. Visible to participants and the comité only (via
-- publieke_deelnemers), without review; "Meld het" hides one until the comité decides.
-- A new photo is a new row and file; the site then removes the older one of that soort.

create table if not exists public.profielfotos (
  pad         text primary key check (pad ~ '^profiel/[0-9a-f-]{36}$'),
  auteur      uuid not null references auth.users (id) on delete cascade,
  soort       text not null check (soort in ('toen', 'nu')),
  status      text not null default 'zichtbaar' check (status in ('zichtbaar', 'gemeld')),
  melding     text check (char_length(melding) <= 500),
  gemeld_door text,
  gemeld_op   date,
  aangemaakt  timestamptz not null default now(),
  bijgewerkt  timestamptz not null default now()
);
alter table public.profielfotos enable row level security;

create or replace function public.profielfotos_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from deelnemers d where d.id = auth.uid()
                   and not exists (select 1 from geparkeerd g where g.deelnemer = d.id)) then
    raise exception 'alleen voor deelnemers' using errcode = '42501';
  end if;
  if (select count(*) from profielfotos where auteur = auth.uid()) >= 6 then
    raise exception 'max' using errcode = '22023';
  end if;
  new.auteur := auth.uid(); new.status := 'zichtbaar'; new.aangemaakt := now(); new.bijgewerkt := now();
  new.melding := null; new.gemeld_door := null; new.gemeld_op := null;
  return new;
end;
$$;

drop trigger if exists profielfotos_stempel on public.profielfotos;
create trigger profielfotos_stempel before insert on public.profielfotos
  for each row execute function public.profielfotos_stempel();

drop policy if exists "eigen profielfotos lezen" on public.profielfotos;
create policy "eigen profielfotos lezen" on public.profielfotos
  for select to authenticated using (auteur = auth.uid());
drop policy if exists "profielfoto maken" on public.profielfotos;
create policy "profielfoto maken" on public.profielfotos
  for insert to authenticated with check (auteur = auth.uid());
drop policy if exists "eigen profielfoto verwijderen" on public.profielfotos;
create policy "eigen profielfoto verwijderen" on public.profielfotos
  for delete to authenticated using (auteur = auth.uid());

-- Is this file one of your own profile photos? The row comes first, then the file; the site
-- deletes the file before the row.
create or replace function public.mijn_profielfoto_bestand(naam text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from profielfotos p where naam = p.pad || '.jpg' and p.auteur = auth.uid()); $$;

drop policy if exists "profielfoto uploaden" on storage.objects;
create policy "profielfoto uploaden" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and public.mijn_profielfoto_bestand(name));
drop policy if exists "profielfoto verwijderen" on storage.objects;
create policy "profielfoto verwijderen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and public.mijn_profielfoto_bestand(name));

-- Participants: report a profile photo. It is hidden at once, until the comité decides.
create or replace function public.meld_profielfoto(foto text, reden text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  update profielfotos set status = 'gemeld', melding = left(nullif(trim(reden), ''), 500),
                          gemeld_door = mijn_naam(), gemeld_op = current_date, bijgewerkt = now()
    where pad = foto and status = 'zichtbaar';
end;
$$;

-- Comité: reported profile photos, oldest report first.
create or replace function public.profielfotos_te_beoordelen()
returns table (pad text, soort text, melding text, gemeld_door text, gemeld_op date, auteur_naam text, bijgewerkt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select p.pad, p.soort, p.melding, p.gemeld_door, p.gemeld_op,
           coalesce(nullif(trim(d.voornaam || ' ' || d.achternaam), ''), u.email::text), p.bijgewerkt
    from profielfotos p left join deelnemers d on d.id = p.auteur left join auth.users u on u.id = p.auteur
    where p.status = 'gemeld'
    order by p.bijgewerkt, p.pad;
end;
$$;

-- Comité: actie 'tonen' (visible again) or 'weghalen'. Returns the pad of a removed photo, so
-- the site can delete its file.
create or replace function public.beoordeel_profielfoto(foto text, actie text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  weg text;
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if actie = 'tonen' then
    update profielfotos set status = 'zichtbaar', melding = null, gemeld_door = null, gemeld_op = null where pad = foto;
  elsif actie = 'weghalen' then
    delete from profielfotos where pad = foto returning pad into weg;
  else
    raise exception 'onbekende actie' using errcode = '22023';
  end if;
  return weg;
end;
$$;

revoke all on function public.profielfotos_stempel() from public, anon, authenticated;
revoke all on function public.mijn_profielfoto_bestand(text) from public, anon, authenticated;
revoke all on function public.meld_profielfoto(text, text) from public, anon, authenticated;
revoke all on function public.profielfotos_te_beoordelen() from public, anon, authenticated;
revoke all on function public.beoordeel_profielfoto(text, text) from public, anon, authenticated;
grant execute on function public.mijn_profielfoto_bestand(text) to authenticated;
grant execute on function public.meld_profielfoto(text, text) to authenticated;
grant execute on function public.profielfotos_te_beoordelen() to authenticated;
grant execute on function public.beoordeel_profielfoto(text, text) to authenticated;

-- ---------------------------------------------------------------- comité: to review, and overleg

-- Comité: number of stories, photos, profile photos and Kampvuur messages waiting for a decision
-- (new or reported); 0 for others. plpgsql, so it may refer to public.reacties, created further down.
create or replace function public.aantal_te_beoordelen()
returns int
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_beheerder() then return 0; end if;
  return (select count(*)::int from verhalen where status in ('nieuw', 'gemeld'))
       + (select count(*)::int from fotos f join verhalen v on v.id = f.verhaal
          where f.status = 'gemeld' or (f.status = 'nieuw' and v.status = 'geplaatst'))
       + (select count(*)::int from profielfotos where status = 'gemeld')
       + (select count(*)::int from reacties where status = 'gemeld');
end;
$$;

-- Overleg: conversations of the comité, optionally about a participant, story, photo or page.
-- Only comité members can see or write them. Whoever started a conversation can delete it
-- (a hoofdbeheerder any); you can delete your own messages. Wiped with everything else (see the privacy statement).
create table if not exists public.gesprekken (
  id          uuid primary key default gen_random_uuid(),
  titel       text not null check (char_length(titel) between 1 and 80),
  soort       text not null default 'vrij' check (soort in ('vrij', 'deelnemer', 'verhaal', 'foto', 'pagina')),
  ref         text check (char_length(ref) <= 100),        -- id of the participant/story/photo, or a page file
  ref_naam    text check (char_length(ref_naam) <= 120),   -- its name when the conversation started
  status      text not null default 'open' check (status in ('open', 'hot', 'done')),
  auteur      uuid references auth.users (id) on delete set null,
  auteur_naam text,
  aangemaakt  timestamptz not null default now(),
  bijgewerkt  timestamptz not null default now()
);
alter table public.gesprekken enable row level security;

create table if not exists public.berichten (
  id          uuid primary key default gen_random_uuid(),
  gesprek     uuid not null references public.gesprekken (id) on delete cascade,
  auteur      uuid references auth.users (id) on delete set null,
  auteur_naam text,
  tekst       text not null check (char_length(tekst) between 1 and 1000),
  systeem     boolean not null default false,              -- "Bas zette de status op hot"
  aangemaakt  timestamptz not null default now()
);
alter table public.berichten enable row level security;
create index if not exists berichten_gesprek on public.berichten (gesprek, aangemaakt);

-- Brievenbus (December 2026): a participant writes to the comité. That is a conversation of
-- soort 'brief' (ref = their id, one per person, opened again by each new message), started and
-- continued only through stuur_brief(). Their messages have van_deelnemer; a comité message with
-- aan_deelnemer is an answer, which only then the participant sees (mijn_brieven()). The rest
-- stays internal, as in any conversation. vraag 'fotos' = asks for more photos (zet_foto_max()).
-- deelnemer_gezien: when the participant last read it; gemaild: the answer went out by mail
-- (the morning run of the daily update, see dagmail()).
alter table public.gesprekken drop constraint if exists gesprekken_soort_check;
alter table public.gesprekken add constraint gesprekken_soort_check
  check (soort in ('vrij', 'deelnemer', 'verhaal', 'foto', 'pagina', 'brief'));
alter table public.gesprekken add column if not exists vraag text check (vraag in ('fotos'));
alter table public.gesprekken add column if not exists deelnemer_gezien timestamptz;
alter table public.berichten add column if not exists van_deelnemer boolean not null default false;
alter table public.berichten add column if not exists aan_deelnemer boolean not null default false;
alter table public.berichten add column if not exists gemaild timestamptz;

-- Author, name and times are set here, not by the site. After the start only the status can
-- change; a change adds a line to the conversation.
create or replace function public.gesprekken_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.auteur := auth.uid(); new.auteur_naam := mijn_naam();
    new.aangemaakt := now(); new.bijgewerkt := now();
    return new;
  end if;
  new.id := old.id; new.titel := old.titel; new.soort := old.soort; new.ref := old.ref; new.ref_naam := old.ref_naam;
  new.auteur := old.auteur; new.auteur_naam := old.auteur_naam; new.aangemaakt := old.aangemaakt;
  -- A new letter opens the conversation again without a status line (stuur_brief).
  if new.status is distinct from old.status and coalesce(current_setting('reunie.brief', true), '') <> '1' then
    new.bijgewerkt := now();
    perform set_config('reunie.systeem', '1', true);
    insert into berichten (gesprek, tekst) values (old.id, 'zette de status op ' || new.status);
    perform set_config('reunie.systeem', '', true);
  end if;
  return new;
end;
$$;

drop trigger if exists gesprekken_stempel on public.gesprekken;
create trigger gesprekken_stempel before insert or update on public.gesprekken
  for each row execute function public.gesprekken_stempel();

create or replace function public.berichten_stempel()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.auteur := auth.uid(); new.auteur_naam := mijn_naam(); new.aangemaakt := now();
  new.systeem := coalesce(current_setting('reunie.systeem', true), '') = '1';
  -- Brievenbus: only stuur_brief() writes as the participant; an answer only in a letter conversation.
  new.van_deelnemer := coalesce(current_setting('reunie.brief', true), '') = '1';
  new.aan_deelnemer := coalesce(new.aan_deelnemer, false) and not new.van_deelnemer and not new.systeem
    and exists (select 1 from gesprekken g where g.id = new.gesprek and g.soort = 'brief');
  new.gemaild := null;
  return new;
end;
$$;

drop trigger if exists berichten_stempel on public.berichten;
create trigger berichten_stempel before insert on public.berichten
  for each row execute function public.berichten_stempel();

-- A new message moves the conversation up the list.
create or replace function public.berichten_na()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not new.systeem then update gesprekken set bijgewerkt = now() where id = new.gesprek; end if;
  return null;
end;
$$;

drop trigger if exists berichten_na on public.berichten;
create trigger berichten_na after insert on public.berichten
  for each row execute function public.berichten_na();

drop policy if exists "comite leest gesprekken" on public.gesprekken;
create policy "comite leest gesprekken" on public.gesprekken
  for select to authenticated using (public.is_beheerder());
drop policy if exists "comite start gesprek" on public.gesprekken;
create policy "comite start gesprek" on public.gesprekken
  for insert to authenticated with check (public.is_beheerder());
drop policy if exists "comite zet status" on public.gesprekken;
create policy "comite zet status" on public.gesprekken
  for update to authenticated using (public.is_beheerder()) with check (public.is_beheerder());

drop policy if exists "eigen gesprek verwijderen" on public.gesprekken;
create policy "eigen gesprek verwijderen" on public.gesprekken
  for delete to authenticated using ((auteur = auth.uid() and public.is_beheerder()) or public.is_hoofdbeheerder());

drop policy if exists "comite leest berichten" on public.berichten;
create policy "comite leest berichten" on public.berichten
  for select to authenticated using (public.is_beheerder());
drop policy if exists "comite schrijft bericht" on public.berichten;
create policy "comite schrijft bericht" on public.berichten
  for insert to authenticated with check (public.is_beheerder());
drop policy if exists "eigen bericht verwijderen" on public.berichten;
create policy "eigen bericht verwijderen" on public.berichten
  for delete to authenticated using (auteur = auth.uid() and not systeem and public.is_beheerder());

-- Start a conversation with its first message in one go. Returns the new id.
create or replace function public.start_gesprek(titel text, soort text default 'vrij', ref text default null,
                                                ref_naam text default null, status text default 'open', tekst text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  nieuw uuid;
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  insert into gesprekken (titel, soort, ref, ref_naam, status)
    values (left(trim(start_gesprek.titel), 80), coalesce(start_gesprek.soort, 'vrij'), start_gesprek.ref,
            left(start_gesprek.ref_naam, 120), coalesce(start_gesprek.status, 'open'))
    returning id into nieuw;
  if nullif(trim(start_gesprek.tekst), '') is not null then
    insert into berichten (gesprek, tekst) values (nieuw, left(trim(start_gesprek.tekst), 1000));
  end if;
  return nieuw;
end;
$$;

revoke all on function public.aantal_te_beoordelen() from public, anon, authenticated;
revoke all on function public.gesprekken_stempel() from public, anon, authenticated;
revoke all on function public.berichten_stempel() from public, anon, authenticated;
revoke all on function public.berichten_na() from public, anon, authenticated;
revoke all on function public.start_gesprek(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.aantal_te_beoordelen() to authenticated;
grant execute on function public.start_gesprek(text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- brievenbus

-- A participant writes to the comité: a new letter conversation, or the next message in theirs.
-- At most 20 messages a day. Returns the conversation id.
create or replace function public.stuur_brief(tekst text, vraag text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  t text := left(trim(coalesce(tekst, '')), 1000);
  d deelnemers;
  g uuid;
begin
  select * into d from deelnemers where id = auth.uid();
  if d.id is null or not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  if t = '' then raise exception 'lengte' using errcode = '22023'; end if;
  if (select count(*) from berichten b join gesprekken x on x.id = b.gesprek
      where x.soort = 'brief' and x.ref = auth.uid()::text and b.van_deelnemer and b.aangemaakt > now() - interval '1 day') >= 20 then
    raise exception 'te_snel' using errcode = '54000';
  end if;
  perform set_config('reunie.brief', '1', true);
  select x.id into g from gesprekken x where x.soort = 'brief' and x.ref = auth.uid()::text order by x.aangemaakt limit 1;
  if g is null then
    insert into gesprekken (titel, soort, ref, ref_naam, status, vraag)
      values (left('Brievenbus: ' || dagmail_naam(d), 80), 'brief', auth.uid()::text, left(dagmail_naam(d), 120), 'open',
              case when vraag = 'fotos' then 'fotos' end)
      returning id into g;
  else
    update gesprekken x set status = 'open', vraag = case when stuur_brief.vraag = 'fotos' then 'fotos' else x.vraag end
      where x.id = g;
  end if;
  insert into berichten (gesprek, tekst) values (g, t);
  update gesprekken x set deelnemer_gezien = now() where x.id = g;
  perform set_config('reunie.brief', '', true);
  return g;
end;
$$;

-- The participant's own letters and the comité's answers (not the internal messages), oldest first.
-- wie: first name of the comité member who answered; nieuw: an answer not read yet.
create or replace function public.mijn_brieven()
returns table (id uuid, tekst text, van_mij boolean, wie text, aangemaakt timestamptz, nieuw boolean)
language sql stable security definer set search_path = public
as $$
  select b.id, b.tekst, b.van_deelnemer, case when not b.van_deelnemer then b.auteur_naam end, b.aangemaakt,
         not b.van_deelnemer and b.aangemaakt > coalesce(g.deelnemer_gezien, '-infinity'::timestamptz)
  from berichten b join gesprekken g on g.id = b.gesprek
  where g.soort = 'brief' and g.ref = auth.uid()::text and (b.van_deelnemer or b.aan_deelnemer)
  order by b.aangemaakt, b.id;
$$;

-- Read: the answers count as seen (the yellow number at "Mijn" goes; no mail for them).
create or replace function public.brieven_gezien()
returns void
language sql security definer set search_path = public
as $$ update gesprekken set deelnemer_gezien = now() where soort = 'brief' and ref = auth.uid()::text; $$;

-- For the menu: answers not read yet.
create or replace function public.nieuwe_antwoorden()
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from mijn_brieven() where nieuw; $$;

-- Comité: the photo maximum of a participant. A row in foto_max (table with the photo limits,
-- under "photo in a message"); max 30 = back to normal. With gesprek: a line in that conversation
-- ("Bas zette het maximum aantal foto's op 50") and the question is answered.
create or replace function public.zet_foto_max(deelnemer uuid, maximum int, gesprek uuid default null)
returns int
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if maximum is null or maximum < 30 or maximum > 1000 then raise exception 'aantal' using errcode = '22023'; end if;
  if not exists (select 1 from deelnemers d where d.id = deelnemer) then raise exception 'weg' using errcode = 'P0002'; end if;
  if maximum = 30 then delete from foto_max f where f.deelnemer = deelnemer;
  else
    insert into foto_max (deelnemer, max, door, op) values (deelnemer, maximum, mijn_naam(), now())
      on conflict on constraint foto_max_pkey do update set max = excluded.max, door = excluded.door, op = excluded.op;
  end if;
  if gesprek is not null then
    perform set_config('reunie.systeem', '1', true);
    insert into berichten (gesprek, tekst) values (gesprek, 'zette het maximum aantal foto''s op ' || maximum);
    perform set_config('reunie.systeem', '', true);
    update gesprekken g set vraag = null where g.id = gesprek;
  end if;
  return maximum;
end;
$$;

-- How many photos count and the maximum: your own, or anyone's for the comité.
create or replace function public.foto_telling(deelnemer uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_variable
declare wie uuid := coalesce(deelnemer, auth.uid());
begin
  if wie is distinct from auth.uid() and not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return jsonb_build_object('geteld', fotos_geteld(wie), 'max', fotos_max(wie));
end;
$$;

revoke all on function public.stuur_brief(text, text) from public, anon, authenticated;
revoke all on function public.mijn_brieven() from public, anon, authenticated;
revoke all on function public.brieven_gezien() from public, anon, authenticated;
revoke all on function public.nieuwe_antwoorden() from public, anon, authenticated;
revoke all on function public.zet_foto_max(uuid, int, uuid) from public, anon, authenticated;
revoke all on function public.foto_telling(uuid) from public, anon, authenticated;
grant execute on function public.stuur_brief(text, text) to authenticated;
grant execute on function public.mijn_brieven() to authenticated;
grant execute on function public.brieven_gezien() to authenticated;
grant execute on function public.nieuwe_antwoorden() to authenticated;
grant execute on function public.zet_foto_max(uuid, int, uuid) to authenticated;
grant execute on function public.foto_telling(uuid) to authenticated;

-- ---------------------------------------------------------------- seen (comité badges)

-- What each comité member has seen, so a yellow badge means "new since you last looked",
-- on every device. soort 'gesprek' + ref = conversation id, tijd = time of the last message
-- seen; soort 'beoordelen' + ref '' = when the tab Te beoordelen was last opened.
-- No direct access: mijn_gezien(), zet_gezien() and nieuw_voor_mij(). Goes with the login.
-- Wiped with everything else. Without a row, the last 7 days count as new.
create table if not exists public.gezien (
  wie   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  soort text not null check (soort in ('gesprek', 'beoordelen')),
  ref   text not null default '' check (char_length(ref) <= 100),
  tijd  timestamptz not null,
  primary key (wie, soort, ref)
);
alter table public.gezien enable row level security;
revoke all on table public.gezien from anon, authenticated;

create or replace function public.mijn_gezien()
returns table (soort text, ref text, tijd timestamptz)
language sql stable security definer set search_path = public
as $$ select soort, ref, tijd from gezien where wie = auth.uid() and is_beheerder(); $$;

-- items: [{ "soort": "gesprek", "ref": "<id>", "tijd": "..." }, ...]. Only moves forward, never past now.
create or replace function public.zet_gezien(items jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  insert into gezien (wie, soort, ref, tijd)
    select auth.uid(), x.soort, coalesce(x.ref, ''), least(coalesce(x.tijd, now()), now())
    from jsonb_to_recordset(items) as x(soort text, ref text, tijd timestamptz)
    where x.soort in ('gesprek', 'beoordelen')
  on conflict (wie, soort, ref) do update set tijd = greatest(gezien.tijd, excluded.tijd);
end;
$$;

-- Badges for the menu and the tabs on Beheer:
--   overleg: conversations with something new by someone else (a new conversation or a message,
--            status lines not counted) since you last opened it;
--   beoordelen_nieuw: stories, photos and Kampvuur messages waiting that arrived (or were reported) since you
--            last opened Te beoordelen; beoordelen: all that wait.
create or replace function public.nieuw_voor_mij()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  ik    uuid := auth.uid();
  grens timestamptz := now() - interval '7 days';
  b     timestamptz;
begin
  if not is_beheerder() then return '{}'::jsonb; end if;
  b := coalesce((select tijd from gezien where wie = ik and soort = 'beoordelen' and ref = ''), grens);
  return jsonb_build_object(
    'overleg', (select count(*)::int from gesprekken g
                left join gezien z on z.wie = ik and z.soort = 'gesprek' and z.ref = g.id::text
                where (g.auteur is distinct from ik and g.aangemaakt > coalesce(z.tijd, grens))
                   or exists (select 1 from berichten m where m.gesprek = g.id and not m.systeem
                              and m.auteur is distinct from ik and m.aangemaakt > coalesce(z.tijd, grens))),
    'beoordelen_nieuw', (select count(*)::int from verhalen where status in ('nieuw', 'gemeld') and bijgewerkt > b)
                      + (select count(*)::int from fotos f join verhalen v on v.id = f.verhaal
                         where (f.status = 'gemeld' or (f.status = 'nieuw' and v.status = 'geplaatst')) and f.bijgewerkt > b)
                      + (select count(*)::int from profielfotos where status = 'gemeld' and bijgewerkt > b)
                      + (select count(*)::int from reacties where status = 'gemeld' and bijgewerkt > b),
    'beoordelen', aantal_te_beoordelen());
end;
$$;

revoke all on function public.mijn_gezien() from public, anon, authenticated;
revoke all on function public.zet_gezien(jsonb) from public, anon, authenticated;
revoke all on function public.nieuw_voor_mij() from public, anon, authenticated;
grant execute on function public.mijn_gezien() to authenticated;
grant execute on function public.zet_gezien(jsonb) to authenticated;
grant execute on function public.nieuw_voor_mij() to authenticated;

-- ---------------------------------------------------------------- hartjes

-- Hearts on placed stories and photos: one per participant per item, not on your own.
-- Nobody reads the table directly: hartjes() gives counts only, never who gave them.
-- Goes with the story or photo, and with the login. Wiped with everything else.
create table if not exists public.hartjes (
  verhaal     uuid references public.verhalen (id) on delete cascade,
  foto        uuid references public.fotos (id) on delete cascade,
  auteur      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  aangemaakt  timestamptz not null default now(),
  check (num_nonnulls(verhaal, foto) = 1)
);
create unique index if not exists hartjes_verhaal on public.hartjes (verhaal, auteur) where verhaal is not null;
create unique index if not exists hartjes_foto on public.hartjes (foto, auteur) where foto is not null;
alter table public.hartjes enable row level security;
revoke all on table public.hartjes from anon, authenticated;

-- Per item with hearts: the count, whether one is yours, and whether the item is yours.
create or replace function public.hartjes()
returns table (soort text, ref uuid, aantal int, van_mij boolean, eigen boolean)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  return query
    select 'verhaal'::text, h.verhaal, count(*)::int, bool_or(h.auteur = auth.uid()), bool_or(v.auteur = auth.uid())
      from hartjes h join verhalen v on v.id = h.verhaal where v.status = 'geplaatst' group by h.verhaal
    union all
    select 'foto'::text, h.foto, count(*)::int, bool_or(h.auteur = auth.uid()), bool_or(f.auteur = auth.uid())
      from hartjes h join fotos f on f.id = h.foto where f.status = 'geplaatst' group by h.foto;
end;
$$;

-- Give (aan) or take back a heart on a placed story or photo of someone else. Returns the new count.
create or replace function public.zet_hartje(soort text, ref uuid, aan boolean)
returns int
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  -- Since December 2026 hearts belong to the herinnering, also when given on one of its photos.
  if soort = 'foto' then
    select f.verhaal into ref from fotos f where f.id = ref;
    soort := 'verhaal';
  end if;
  if soort = 'verhaal' then
    if not exists (select 1 from verhalen v where v.id = ref and v.status = 'geplaatst' and v.auteur <> auth.uid()) then
      raise exception 'niet mogelijk' using errcode = '42501';
    end if;
    if aan then insert into hartjes (verhaal) values (ref) on conflict (verhaal, auteur) where verhaal is not null do nothing;
    else delete from hartjes h where h.verhaal = ref and h.auteur = auth.uid(); end if;
    select count(*)::int into n from hartjes h where h.verhaal = ref;
  elsif soort = 'foto' then
    if not exists (select 1 from fotos f where f.id = ref and f.status = 'geplaatst' and f.auteur <> auth.uid()) then
      raise exception 'niet mogelijk' using errcode = '42501';
    end if;
    if aan then insert into hartjes (foto) values (ref) on conflict (foto, auteur) where foto is not null do nothing;
    else delete from hartjes h where h.foto = ref and h.auteur = auth.uid(); end if;
    select count(*)::int into n from hartjes h where h.foto = ref;
  else
    raise exception 'onbekende soort' using errcode = '22023';
  end if;
  return n;
end;
$$;

revoke all on function public.hartjes() from public, anon, authenticated;
revoke all on function public.zet_hartje(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.hartjes() to authenticated;
grant execute on function public.zet_hartje(text, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- Kampvuur: kletsen and reactions

-- Messages on the Kampvuur page (tab Kletsen) and reactions under placed stories and photos.
-- One table: verhaal or foto set = reaction on that item; ouder set = answer to a loose
-- message; none set = loose message. No review beforehand: visible at once. "Meld het" hides a
-- message (status gemeld) until the comité shows it again or removes it.
-- Nobody reads the table directly: reacties_lijst() gives what participants may see, with the
-- author's name as shown on "Wie doen er mee?". Goes with the story, photo or login.
-- Wiped with everything else (see the privacy statement).
create table if not exists public.reacties (
  id          uuid primary key default gen_random_uuid(),
  auteur      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  verhaal     uuid references public.verhalen (id) on delete cascade,
  foto        uuid references public.fotos (id) on delete cascade,
  ouder       uuid references public.reacties (id) on delete cascade,
  tekst       text not null check (char_length(tekst) between 1 and 500),
  status      text not null default 'zichtbaar' check (status in ('zichtbaar', 'gemeld')),
  melding     text check (char_length(melding) <= 500),
  gemeld_door text,
  gemeld_op   date,
  aangemaakt  timestamptz not null default now(),
  bijgewerkt  timestamptz not null default now(),
  check (num_nonnulls(verhaal, foto, ouder) <= 1)
);
create index if not exists reacties_aangemaakt on public.reacties (aangemaakt);
alter table public.reacties enable row level security;
revoke all on table public.reacties from anon, authenticated;

-- A photo in a message (December 2026): beeld = 'reactie/<uuid>', files <beeld>.jpg (1600 px) and
-- <beeld>-klein.jpg (400 px), made in the browser. No user id in the path (like profile photos),
-- so a photo cannot tie an anonymous herinnering to someone. Visible at once, like the message;
-- "Meld het" hides the whole message. Counts toward the photos per person. The row comes first,
-- then the files (storage rule mijn_reactie_bestand); the files of a removed message are
-- orphans that anyone logged in may delete (reactie_wees), so cascades can be cleaned up.
-- A message may be only a photo (empty text).
alter table public.reacties add column if not exists beeld text check (beeld ~ '^reactie/[0-9a-f-]{36}$');
create unique index if not exists reacties_beeld on public.reacties (beeld);
alter table public.reacties drop constraint if exists reacties_tekst_check;
alter table public.reacties add constraint reacties_tekst_check
  check (char_length(tekst) <= 500 and (tekst <> '' or beeld is not null));

-- Photos of a person that count toward the maximum: in herinneringen (not rejected) and in messages.
create or replace function public.fotos_geteld(wie uuid)
returns int
language sql stable security definer set search_path = public
as $$ select (select count(*)::int from fotos where auteur = wie and status <> 'afgewezen')
           + (select count(*)::int from reacties where auteur = wie and beeld is not null); $$;
-- The maximum per person: 30, unless the comité gave someone more (zet_foto_max(), brievenbus).
create table if not exists public.foto_max (
  deelnemer uuid primary key references public.deelnemers (id) on delete cascade,
  max       int not null check (max between 30 and 1000),
  door      text,
  op        timestamptz not null default now()
);
alter table public.foto_max enable row level security;
revoke all on table public.foto_max from anon, authenticated;
create or replace function public.fotos_max(wie uuid)
returns int
language sql stable security definer set search_path = public
as $$ select coalesce((select f.max from foto_max f where f.deelnemer = wie), 30); $$;

create or replace function public.mijn_reactie_bestand(naam text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from reacties r where naam in (r.beeld || '.jpg', r.beeld || '-klein.jpg') and r.auteur = auth.uid()); $$;
create or replace function public.reactie_wees(naam text)
returns boolean
language sql stable security definer set search_path = public
as $$ select naam like 'reactie/%'
         and not exists (select 1 from reacties r where naam in (r.beeld || '.jpg', r.beeld || '-klein.jpg')); $$;

drop policy if exists "reactiefoto uploaden" on storage.objects;
create policy "reactiefoto uploaden" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and public.mijn_reactie_bestand(name));
drop policy if exists "reactiefoto wees" on storage.objects;
create policy "reactiefoto wees" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and public.reactie_wees(name));
drop policy if exists "reactiefoto verwijderen" on storage.objects;
create policy "reactiefoto verwijderen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and (public.mijn_reactie_bestand(name) or public.reactie_wees(name)));

revoke all on function public.fotos_geteld(uuid) from public, anon, authenticated;
revoke all on function public.fotos_max(uuid) from public, anon, authenticated;
revoke all on function public.mijn_reactie_bestand(text) from public, anon, authenticated;
revoke all on function public.reactie_wees(text) from public, anon, authenticated;
grant execute on function public.mijn_reactie_bestand(text) to authenticated;
grant execute on function public.reactie_wees(text) to authenticated;

-- Visible messages for participants and the comité, oldest first:
--   soort 'los' (loose message), 'antwoord' (ref = the loose message), 'verhaal' or 'foto'
--   (ref = that item, placed only). Answers to a hidden loose message are left out too.
--   schrijver: the author of the story or photo reacts. If that item was shared without a name,
--   the name stays hidden there too (the page shows "schrijver").
--   gezicht: newest visible profile photo (nu, else toen), only when a name is shown.
--   beeld: the photo in the message (path without extension), or null.
drop function if exists public.reacties_lijst();
create or replace function public.reacties_lijst()
returns table (id uuid, soort text, ref uuid, tekst text, beeld text, eigen boolean, schrijver boolean,
               voornaam text, bijnaam text, achternaam text, gezicht text, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  return query
    with r as (
      select r.*,
             case when r.verhaal is not null then 'verhaal' when r.foto is not null then 'foto'
                  when r.ouder is not null then 'antwoord' else 'los' end as soort,
             coalesce(r.verhaal, r.foto, r.ouder) as ref,
             coalesce(v.auteur, f.auteur) = r.auteur as schrijver,
             coalesce(coalesce(v.auteur, f.auteur) = r.auteur and not coalesce(v.toon_naam, f.toon_naam), false) as anoniem
      from reacties r
      left join verhalen v on v.id = r.verhaal
      left join fotos f on f.id = r.foto
      left join reacties o on o.id = r.ouder
      where r.status = 'zichtbaar'
        and (r.verhaal is null or v.status = 'geplaatst')
        and (r.foto is null or f.status = 'geplaatst')
        and (r.ouder is null or o.status = 'zichtbaar')
    ), n as (
      select r.*,
             case when not r.anoniem and d.toon_voornaam then d.voornaam end as vn,
             case when not r.anoniem and d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end as bn,
             case when not r.anoniem and d.toon_achternaam and d.achternaam <> '' then d.achternaam end as an
      from r left join deelnemers d on d.id = r.auteur
    )
    select n.id, n.soort, n.ref, n.tekst, n.beeld, n.auteur = auth.uid(), coalesce(n.schrijver, false),
           n.vn, n.bn, n.an,
           case when coalesce(n.vn, n.bn, n.an) is not null then
             (select p.pad from profielfotos p where p.auteur = n.auteur and p.status = 'zichtbaar'
              order by p.soort = 'nu' desc, p.aangemaakt desc limit 1) end,
           n.aangemaakt
    from n
    order by n.aangemaakt, n.id;
end;
$$;

-- Visitors: how many visible messages there are (for the teaser).
create or replace function public.aantal_reacties()
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from reacties where status = 'zichtbaar'; $$;

-- New messages by others since a moment (the menu badge; "seen" is kept in the browser).
create or replace function public.nieuwe_reacties(sinds timestamptz)
returns int
language plpgsql stable security definer set search_path = public
as $$
begin
  if not mag_verhalen() then return 0; end if;
  return (select count(*)::int from reacties_lijst() r where not r.eigen and r.aangemaakt > sinds);
end;
$$;

-- Place a message: loose (all null), an answer to a loose message, or a reaction on a placed
-- story or photo. At most 30 per hour per person. Returns the new id.
-- beeld: 'reactie/<uuid>' when a photo comes with it (the site uploads the files right after).
drop function if exists public.plaats_reactie(text, uuid, uuid, uuid);
create or replace function public.plaats_reactie(tekst text, verhaal uuid default null, foto uuid default null,
                                                 ouder uuid default null, beeld text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  t text := trim(coalesce(tekst, ''));
  nieuw uuid;
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  if (t = '' and beeld is null) or char_length(t) > 500 then raise exception 'lengte' using errcode = '22023'; end if;
  if beeld is not null then
    if beeld !~ '^reactie/[0-9a-f-]{36}$' then raise exception 'pad' using errcode = '22023'; end if;
    if fotos_geteld(auth.uid()) >= fotos_max(auth.uid()) then raise exception 'max' using errcode = '22023'; end if;
  end if;
  if num_nonnulls(verhaal, foto, ouder) > 1 then raise exception 'onbekend doel' using errcode = '22023'; end if;
  -- Since December 2026 reactions belong to the herinnering, also when placed on one of its photos.
  if foto is not null then
    select f.verhaal into verhaal from fotos f where f.id = foto;
    foto := null;
  end if;
  if verhaal is not null and not exists (select 1 from verhalen v where v.id = verhaal and v.status = 'geplaatst')
     or foto is not null and not exists (select 1 from fotos f where f.id = foto and f.status = 'geplaatst')
     or ouder is not null and not exists (select 1 from reacties o where o.id = ouder and o.status = 'zichtbaar'
                                          and o.verhaal is null and o.foto is null and o.ouder is null) then
    raise exception 'weg' using errcode = 'P0002';
  end if;
  if (select count(*) from reacties r where r.auteur = auth.uid() and r.aangemaakt > now() - interval '1 hour') >= 30 then
    raise exception 'te_snel' using errcode = '54000';
  end if;
  insert into reacties (auteur, verhaal, foto, ouder, tekst, beeld) values (auth.uid(), verhaal, foto, ouder, t, beeld)
    returning id into nieuw;
  return nieuw;
end;
$$;

-- Remove a message: your own, or any as comité. Answers to a loose message go with it.
create or replace function public.verwijder_reactie(reactie uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from reacties r where r.id = reactie and (r.auteur = auth.uid() or is_beheerder());
end;
$$;

-- Participants: report a message. It is hidden at once, until the comité decides.
create or replace function public.meld_reactie(reactie uuid, reden text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  update reacties set status = 'gemeld', melding = left(nullif(trim(reden), ''), 500),
                      gemeld_door = mijn_naam(), gemeld_op = current_date, bijgewerkt = now()
    where id = reactie and status = 'zichtbaar';
end;
$$;

-- Comité: reported messages, oldest report first, with the full author name and where it was.
drop function if exists public.reacties_te_beoordelen();
create or replace function public.reacties_te_beoordelen()
returns table (id uuid, soort text, ref uuid, ref_naam text, tekst text, beeld text, melding text, gemeld_door text,
               gemeld_op date, auteur_naam text, aangemaakt timestamptz, bijgewerkt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select r.id,
           case when r.verhaal is not null then 'verhaal' when r.foto is not null then 'foto'
                when r.ouder is not null then 'antwoord' else 'los' end,
           coalesce(r.verhaal, r.foto, r.ouder),
           coalesce(v.titel, nullif(f.titel, ''), left(o.tekst, 60)),
           r.tekst, r.beeld, r.melding, r.gemeld_door, r.gemeld_op,
           coalesce(nullif(trim(d.voornaam || ' ' || d.achternaam), ''), u.email::text), r.aangemaakt, r.bijgewerkt
    from reacties r
    left join verhalen v on v.id = r.verhaal left join fotos f on f.id = r.foto left join reacties o on o.id = r.ouder
    left join deelnemers d on d.id = r.auteur left join auth.users u on u.id = r.auteur
    where r.status = 'gemeld'
    order by r.bijgewerkt, r.id;
end;
$$;

-- Comité: actie 'tonen' (visible again) or 'weghalen'.
create or replace function public.beoordeel_reactie(reactie uuid, actie text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if actie = 'tonen' then
    update reacties set status = 'zichtbaar', melding = null, gemeld_door = null, gemeld_op = null, bijgewerkt = now() where id = reactie;
  elsif actie = 'weghalen' then
    delete from reacties where id = reactie;
  else
    raise exception 'onbekende actie' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.reacties_lijst() from public, anon, authenticated;
revoke all on function public.aantal_reacties() from public, anon, authenticated;
revoke all on function public.nieuwe_reacties(timestamptz) from public, anon, authenticated;
revoke all on function public.plaats_reactie(text, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.verwijder_reactie(uuid) from public, anon, authenticated;
revoke all on function public.meld_reactie(uuid, text) from public, anon, authenticated;
revoke all on function public.reacties_te_beoordelen() from public, anon, authenticated;
revoke all on function public.beoordeel_reactie(uuid, text) from public, anon, authenticated;
grant execute on function public.reacties_lijst() to authenticated;
grant execute on function public.aantal_reacties() to anon, authenticated;
grant execute on function public.nieuwe_reacties(timestamptz) to authenticated;
grant execute on function public.plaats_reactie(text, uuid, uuid, uuid, text) to authenticated;
grant execute on function public.verwijder_reactie(uuid) to authenticated;
grant execute on function public.meld_reactie(uuid, text) to authenticated;
grant execute on function public.reacties_te_beoordelen() to authenticated;
grant execute on function public.beoordeel_reactie(uuid, text) to authenticated;

-- ---------------------------------------------------------------- Speurtocht (Kampvuur)

-- Group photos ("dossiers") where participants put names to faces, so the comité learns whom
-- to invite. The comité uploads a dossier and draws the circles (cirkels); participants name
-- each circle: someone who already takes part (deelnemer) or a person we are looking for
-- (gezochten). Someone else's name on a circle is not overwritten: a different name becomes a
-- voorstel, and the comité decides. Participants never enter contact details; they can say
-- "Ik stuur de link door" (link_door, counts for 14 days). Contact details and notes are in a
-- separate table, for the comité only. Nobody reads these tables directly: everything goes
-- through the functions below. Wiped with everything else (see the privacy statement).
-- Files: bucket "fotos", speurtocht/<id>.jpg (max 3000 px) and speurtocht/<id>-klein.jpg.

create table if not exists public.dossiers (
  id          uuid primary key default gen_random_uuid(),
  pad         text not null unique,                 -- 'speurtocht/<id>' without extension
  titel       text not null default '' check (char_length(titel) <= 80),
  speltak     text check (char_length(speltak) <= 40),
  jaar        int check (jaar between 1930 and 2030),
  breedte     int,
  hoogte      int,
  status      text not null default 'concept' check (status in ('concept', 'zichtbaar')),
  door        text,                                 -- name of who uploaded it
  aangemaakt  timestamptz not null default now()
);

-- People named on a dossier who are not (yet) registered. status is set by the comité:
-- gezocht, comite (the comité has contact), onbereikbaar, or nee (found, but doesn't want to take
-- part; the reason goes in the note). Participants see nee as "het comité heeft contact".
create table if not exists public.gezochten (
  id          uuid primary key default gen_random_uuid(),
  voornaam    text not null check (char_length(voornaam) between 1 and 60),
  achternaam  text not null default '' check (char_length(achternaam) <= 80),
  bijnaam     text not null default '' check (char_length(bijnaam) <= 40),
  status      text not null default 'gezocht' check (status in ('gezocht', 'comite', 'onbereikbaar', 'nee')),
  link_door   uuid references auth.users (id) on delete set null,
  link_op     timestamptz,
  door        uuid references auth.users (id) on delete set null,
  aangemaakt  timestamptz not null default now()
);
-- Status nee added 2 December 2026 (the table already existed).
alter table public.gezochten drop constraint if exists gezochten_status_check;
alter table public.gezochten add constraint gezochten_status_check check (status in ('gezocht', 'comite', 'onbereikbaar', 'nee'));

-- Comité only: how to reach a person, and notes.
create table if not exists public.gezocht_contact (
  gezocht     uuid primary key references public.gezochten (id) on delete cascade,
  email       text check (char_length(email) <= 200),
  telefoon    text check (char_length(telefoon) <= 40),
  notitie     text check (char_length(notitie) <= 2000)
);
-- Note up to 2000 characters since 2 December 2026 (reasons and updates; was 500).
alter table public.gezocht_contact drop constraint if exists gezocht_contact_notitie_check;
alter table public.gezocht_contact add constraint gezocht_contact_notitie_check check (char_length(notitie) <= 2000);

-- A circle on a dossier: x and y as a fraction of the width and height, r of the width.
-- Named: gezocht or deelnemer (never both). gemeld = reported ("Dat ben ik, haal me weg"):
-- the name is hidden until the comité decides.
create table if not exists public.cirkels (
  id           uuid primary key default gen_random_uuid(),
  dossier      uuid not null references public.dossiers (id) on delete cascade,
  nr           int not null,
  x            real not null check (x between 0 and 1),
  y            real not null check (y between 0 and 1),
  r            real not null check (r between 0.003 and 0.5),
  gezocht      uuid references public.gezochten (id) on delete set null,
  deelnemer    uuid references public.deelnemers (id) on delete set null,
  genoemd_door uuid references auth.users (id) on delete set null,
  gemeld       boolean not null default false,
  melding      text check (char_length(melding) <= 500),
  gemeld_door  text,
  gemeld_op    timestamptz,
  check (num_nonnulls(gezocht, deelnemer) <= 1)
);
create index if not exists cirkels_dossier on public.cirkels (dossier, nr);

-- A different name for a circle someone else already named; the comité decides.
create table if not exists public.voorstellen (
  id          uuid primary key default gen_random_uuid(),
  cirkel      uuid not null references public.cirkels (id) on delete cascade,
  gezocht     uuid references public.gezochten (id) on delete cascade,
  deelnemer   uuid references public.deelnemers (id) on delete cascade,
  door        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  door_naam   text,
  aangemaakt  timestamptz not null default now(),
  check (num_nonnulls(gezocht, deelnemer) = 1),
  unique (cirkel, door)
);

-- Participants are referred to by a random key, never by their id: the id is in the paths of
-- photos shared without a name, so it must not be linked to a name.
create table if not exists public.speur_sleutels (
  deelnemer   uuid primary key references public.deelnemers (id) on delete cascade,
  sleutel     uuid not null unique default gen_random_uuid()
);

-- Pairs the comité said are not the same person (a < b): persons, or a person and a registration.
create table if not exists public.speur_nee (
  a uuid not null,
  b uuid not null,
  primary key (a, b)
);

-- "Iedereen" (5 December 2026): everyone we want to reach, in one list. People from the comité's
-- mailing list are gezochten too (bron 'mail'); participants only see them once they are named on
-- a visible photo. geboortejaar: from the mailing list, or filled in by the comité or a spelbeheerder.
alter table public.gezochten add column if not exists geboortejaar int check (geboortejaar between 1900 and 2030);
alter table public.gezochten add column if not exists bron text not null default 'speurtocht' check (bron in ('speurtocht', 'mail'));
-- bron uitgeschreven (6 December 2026): someone who unsubscribed; only the name is kept.
alter table public.gezochten drop constraint if exists gezochten_bron_check;
alter table public.gezochten add constraint gezochten_bron_check check (bron in ('speurtocht', 'mail', 'uitgeschreven'));
-- One person card (6 December 2026): the comité can note that someone outside the site passes the
-- link on (link_wie, a first name; link_door stays empty). Counts 14 days, like a participant's.
alter table public.gezochten add column if not exists link_wie text check (char_length(link_wie) <= 60);

-- Comité only: a person's e-mail addresses (often more than one: both parents of a young member).
-- terug_op: the mail came back (bounce). Lower case, as typed (a +tag stays).
create table if not exists public.gezocht_adressen (
  gezocht  uuid not null references public.gezochten (id) on delete cascade,
  adres    text not null check (char_length(adres) between 3 and 200),
  terug_op date,
  primary key (gezocht, adres)
);
-- Until 5 December 2026 a person had one e-mail field: it becomes an address (no-op afterwards).
insert into public.gezocht_adressen (gezocht, adres)
  select k.gezocht, lower(trim(k.email)) from public.gezocht_contact k where coalesce(trim(k.email), '') <> ''
  on conflict do nothing;
update public.gezocht_contact set email = null where email is not null;

-- Comité only: the log of contact moments, for a person or a registration. soort: uitnodiging,
-- herinnering (to sign up), betaal (payment reminder), foto ("je staat op een foto"), anders, and
-- link (the link to the site was passed on; via = who did it, null = the comité itself).
-- batch: the rows made together (one "Markeer als gemaild"), undone together. One per person,
-- kind and day.
create table if not exists public.contactmomenten (
  id         uuid primary key default gen_random_uuid(),
  gezocht    uuid references public.gezochten (id) on delete cascade,
  deelnemer  uuid references public.deelnemers (id) on delete cascade,
  soort      text not null check (soort in ('uitnodiging', 'herinnering', 'betaal', 'foto', 'anders')),
  op         date not null,
  batch      uuid,
  door       text,
  aangemaakt timestamptz not null default now(),
  check (num_nonnulls(gezocht, deelnemer) = 1)
);
create unique index if not exists contactmomenten_uniek on public.contactmomenten (coalesce(gezocht, deelnemer), soort, op);
-- Kind link and column via added 6 December 2026 (the table already existed).
alter table public.contactmomenten add column if not exists via text check (char_length(via) <= 60);
alter table public.contactmomenten drop constraint if exists contactmomenten_soort_check;
alter table public.contactmomenten add constraint contactmomenten_soort_check
  check (soort in ('uitnodiging', 'herinnering', 'betaal', 'foto', 'anders', 'link'));

alter table public.dossiers enable row level security;
alter table public.gezochten enable row level security;
alter table public.gezocht_contact enable row level security;
alter table public.cirkels enable row level security;
alter table public.voorstellen enable row level security;
alter table public.speur_sleutels enable row level security;
alter table public.speur_nee enable row level security;
alter table public.gezocht_adressen enable row level security;
alter table public.contactmomenten enable row level security;
revoke all on table public.dossiers, public.gezochten, public.gezocht_contact, public.cirkels,
                    public.voorstellen, public.speur_sleutels, public.speur_nee,
                    public.gezocht_adressen, public.contactmomenten from anon, authenticated;

-- Link with Foto's. foto: the dossier was made from a participant's group photo (same files; the
-- dossier goes when the photo goes). album: a dossier the comité uploaded is also shown at Foto's
-- as a photo "gedeeld door het comité" (that row goes when the box is unticked). beeld: path of
-- the big image without .jpg when it is not <pad>.jpg (a -groot version, or a sharper one).
alter table public.dossiers add column if not exists foto uuid references public.fotos (id) on delete cascade;
alter table public.dossiers add column if not exists album uuid references public.fotos (id) on delete set null;
alter table public.dossiers add column if not exists beeld text;
create unique index if not exists dossiers_foto on public.dossiers (foto) where foto is not null;

-- Visible at the Kampvuur: made visible, and when made from a photo, that photo is placed
-- (a reported photo hides its dossier too, until the comité decides).
create or replace function public.dossier_zichtbaar(dossier uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from dossiers o where o.id = dossier and o.status = 'zichtbaar'
                 and (o.foto is null or exists (select 1 from fotos f where f.id = o.foto and f.status = 'geplaatst')));
$$;

-- Spelbeheerders: participants who help the comité with the Speurtocht. They manage dossiers,
-- circles and names, but never see contact details or registrations. Any comité member adds or
-- removes them (Beheer > Comité). They must be registered (and not parked). No policies.
create table if not exists public.spelbeheerders (
  email          text primary key,
  toegevoegd_door text,
  toegevoegd_op  date not null default current_date
);
alter table public.spelbeheerders enable row level security;
revoke all on table public.spelbeheerders from anon, authenticated;

create or replace function public.is_spelbeheerder()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from spelbeheerders where email = lower(auth.jwt() ->> 'email')) and public.mag_verhalen(); $$;

-- Who may manage dossiers, circles and names (not contact details): the comité and spelbeheerders.
create or replace function public.mag_speur_beheren()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_beheerder() or public.is_spelbeheerder(); $$;

-- Who may work on the dossiers themselves (upload, circles, replace, decide on reports and name
-- proposals): spelbeheerders and head administrators (since 6 December 2026; before, the whole
-- comité). A comité member who wants to help is added as spelbeheerder. Persons (names, merging,
-- adding) stay with mag_speur_beheren(): the comité uses them at Beheer > Iedereen.
create or replace function public.mag_dossiers()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_hoofdbeheerder() or public.is_spelbeheerder(); $$;

-- Comité: the spelbeheerders, with their name if they registered.
create or replace function public.spelbeheerders()
returns table (email text, naam text, toegevoegd_door text, toegevoegd_op date)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select s.email, (select nullif(trim(d.voornaam || ' ' || d.achternaam), '') from deelnemers d where lower(d.email) = s.email limit 1),
           s.toegevoegd_door, s.toegevoegd_op
    from spelbeheerders s order by s.toegevoegd_op, s.email;
end;
$$;

create or replace function public.spel_toevoegen(adres text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a text := lower(trim(adres));
begin
  if not is_hoofdbeheerder() then raise exception 'alleen voor hoofdbeheerders' using errcode = '42501'; end if;
  if a !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'adres' using errcode = '22023'; end if;
  insert into spelbeheerders (email, toegevoegd_door) values (a, mijn_naam()) on conflict do nothing;
end;
$$;

create or replace function public.spel_weghalen(adres text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_spelbeheer() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  delete from spelbeheerders where email = lower(trim(adres));
end;
$$;

-- Who may add and remove spelbeheerders: head administrators and the spelbeheerders themselves
-- (since 6 December 2026; before, every comité member).
create or replace function public.mag_spelbeheer()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_hoofdbeheerder() or public.is_spelbeheerder(); $$;

-- For the block Spelbeheerders on Beheer > Speurtocht. Spelbeheerders see no addresses: each
-- spelbeheerder has a ref (md5 of the address) to remove them by, and new ones are chosen from the
-- participants (wie = 'd:<sleutel>'), with names as on "Wie doen er mee?" (the comité: full names).
create or replace function public.spelbeheer()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare comite boolean := is_beheerder();
begin
  if not mag_spelbeheer() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  insert into speur_sleutels (deelnemer) select d.id from deelnemers d on conflict do nothing;
  return jsonb_build_object(
    'spelers', coalesce((select jsonb_agg(jsonb_build_object(
        'ref', md5(s.email), 'email', case when comite then s.email end,
        'naam', (select nullif(trim(concat_ws(' ', case when comite or d.toon_voornaam then d.voornaam end,
                                                   case when comite or d.toon_achternaam then d.achternaam end)), '')
                 from deelnemers d where lower(d.email) = s.email limit 1),
        'ingeschreven', exists (select 1 from deelnemers d where lower(d.email) = s.email
                                and not exists (select 1 from geparkeerd g where g.deelnemer = d.id)),
        'ik', s.email = lower(auth.jwt() ->> 'email'),
        'toegevoegd_door', s.toegevoegd_door, 'toegevoegd_op', s.toegevoegd_op
      ) order by s.toegevoegd_op, s.email) from spelbeheerders s), '[]'::jsonb),
    'kandidaten', coalesce((select jsonb_agg(jsonb_build_object('wie', 'd:' || k.sleutel, 'naam', k.naam) order by k.naam) from (
        select sl.sleutel, nullif(trim(concat_ws(' ', case when comite or d.toon_voornaam then d.voornaam end,
                                                     case when comite or d.toon_achternaam then d.achternaam end)), '') as naam
        from deelnemers d join speur_sleutels sl on sl.deelnemer = d.id
        where not exists (select 1 from geparkeerd g where g.deelnemer = d.id)
          and not exists (select 1 from spelbeheerders s where s.email = lower(d.email))) k
      where k.naam is not null), '[]'::jsonb));
end;
$$;

-- Add a participant as spelbeheerder (wie = 'd:<sleutel>' from spelbeheer()).
create or replace function public.spel_kies(wie text)
returns void
language plpgsql security definer set search_path = public
as $$
declare a text;
begin
  if not mag_spelbeheer() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  select lower(d.email) into a from deelnemers d where d.id = (select w.d_id from speur_wie(wie) w)
    and not exists (select 1 from geparkeerd g where g.deelnemer = d.id);
  if a is null then raise exception 'onbekend' using errcode = '22023'; end if;
  insert into spelbeheerders (email, toegevoegd_door) values (a, mijn_naam()) on conflict do nothing;
end;
$$;

-- Remove a spelbeheerder by ref (from spelbeheer()); yourself too.
create or replace function public.spel_weg(ref text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_spelbeheer() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  delete from spelbeheerders s where md5(s.email) = ref;
end;
$$;

-- 'p:<id>' (gezochten) or 'd:<sleutel>' (deelnemers) to ids; nulls when unknown.
create or replace function public.speur_wie(wie text, out g_id uuid, out d_id uuid)
language plpgsql stable security definer set search_path = public
as $$
begin
  if wie like 'p:%' then
    select p.id into g_id from gezochten p where p.id::text = substr(wie, 3);
  elsif wie like 'd:%' then
    select s.deelnemer into d_id from speur_sleutels s where s.sleutel::text = substr(wie, 3);
  end if;
end;
$$;

-- The 'p:' / 'd:' key of a named circle, or null.
create or replace function public.speur_sleutel(g uuid, d uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select case when g is not null then 'p:' || g
              when d is not null then 'd:' || (select s.sleutel from speur_sleutels s where s.deelnemer = d) end;
$$;

-- Files of a dossier may be uploaded (row first) and removed by whoever works on the dossiers.
create or replace function public.speur_bestand(naam text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.mag_dossiers() and exists (select 1 from dossiers o
    where naam in (o.pad || '.jpg', o.pad || '-klein.jpg', coalesce(o.beeld, o.pad) || '.jpg', o.beeld || '-klein.jpg'));
$$;

drop policy if exists "speurtocht uploaden" on storage.objects;
create policy "speurtocht uploaden" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = 'speurtocht' and public.speur_bestand(name));
drop policy if exists "speurtocht verwijderen" on storage.objects;
create policy "speurtocht verwijderen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = 'speurtocht' and public.mag_dossiers());

-- Everyone: how many dossiers are visible, how many people are named on them, how many faces
-- still have no name (open) and on how many dossiers (open_dossiers) (tile, teaser).
create or replace function public.speur_aantal()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'dossiers', (select count(*)::int from dossiers o where dossier_zichtbaar(o.id)),
    'gevonden', (select count(distinct coalesce(c.gezocht, c.deelnemer))::int from cirkels c
                 where dossier_zichtbaar(c.dossier) and not c.gemeld),
    'open', (select count(*)::int from cirkels c
             where dossier_zichtbaar(c.dossier) and (c.gemeld or (c.gezocht is null and c.deelnemer is null))),
    'open_dossiers', (select count(distinct c.dossier)::int from cirkels c
             where dossier_zichtbaar(c.dossier) and (c.gemeld or (c.gezocht is null and c.deelnemer is null))));
$$;

-- Participants: the visible dossiers with their circles, all persons we look for, and the
-- registered participants with what they show on "Wie doen er mee?" (for the suggestions).
create or replace function public.speurtocht()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  ik    uuid := auth.uid();
  grens timestamptz := now() - interval '14 days';
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  insert into speur_sleutels (deelnemer) select d.id from deelnemers d on conflict do nothing;
  return jsonb_build_object(
    'dossiers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'pad', o.pad, 'beeld', coalesce(o.beeld, o.pad), 'titel', o.titel, 'speltak', o.speltak, 'jaar', o.jaar,
        'breedte', o.breedte, 'hoogte', o.hoogte, 'foto', coalesce(o.foto, o.album),
        'cirkels', coalesce((select jsonb_agg(jsonb_build_object(
            'id', c.id, 'nr', c.nr, 'x', c.x, 'y', c.y, 'r', c.r,
            'wie', case when c.gemeld then null
                        when c.deelnemer is not null and exists (select 1 from geparkeerd g where g.deelnemer = c.deelnemer) then null
                        else speur_sleutel(c.gezocht, c.deelnemer) end,
            'eigen', coalesce(c.genoemd_door = ik, false),
            'gemeld', c.gemeld,
            'voorstel', exists (select 1 from voorstellen v where v.cirkel = c.id and v.door = ik)
          ) order by c.nr) from cirkels c where c.dossier = o.id), '[]'::jsonb)
      ) order by o.aangemaakt) from dossiers o where dossier_zichtbaar(o.id)), '[]'::jsonb),
    'personen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', 'p:' || p.id, 'voornaam', p.voornaam, 'achternaam', nullif(p.achternaam, ''), 'bijnaam', nullif(p.bijnaam, ''),
        'status', case when p.status in ('comite', 'nee') then 'comite' when p.link_op > grens then 'link' else 'gezocht' end,
        'link_naam', case when p.status not in ('comite', 'nee') and p.link_op > grens and p.link_door is distinct from ik then
             coalesce((select case when d.toon_voornaam then d.voornaam end from deelnemers d where d.id = p.link_door), 'iemand') end,
        'link_eigen', coalesce(p.status not in ('comite', 'nee') and p.link_op > grens and p.link_door = ik, false)
      ) order by p.voornaam, p.achternaam) from gezochten p
      -- People from the mailing list only once they are named on a visible photo (Iedereen).
      where p.bron not in ('mail', 'uitgeschreven') or exists (select 1 from cirkels c where c.gezocht = p.id and not c.gemeld and dossier_zichtbaar(c.dossier))), '[]'::jsonb),
    'deelnemers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', 'd:' || s.sleutel,
        'voornaam', case when d.toon_voornaam then d.voornaam end,
        'achternaam', case when d.toon_achternaam and d.achternaam <> '' then d.achternaam end,
        'bijnaam', case when d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end,
        'takken', case when d.toon_takken and jsonb_array_length(d.takken) > 0 then d.takken end,
        'ik', d.id = ik
      ) order by d.aangemaakt) from deelnemers d join speur_sleutels s on s.deelnemer = d.id
      where not exists (select 1 from geparkeerd g where g.deelnemer = d.id)), '[]'::jsonb));
end;
$$;

-- Participants: name a circle. wie = 'p:…' or 'd:…' from speurtocht(), or nieuw =
-- {"voornaam", "achternaam", "bijnaam"} for a new person (an existing one with the same first
-- and last name is reused). Returns 'genoemd', 'al' (it already had this name) or 'voorstel'
-- (someone else named it differently; the comité decides).
create or replace function public.speur_noem(cirkel uuid, wie text default null, nieuw jsonb default null)
returns text
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  c  cirkels;
  g  uuid;
  d  uuid;
  vn text;
  an text;
  bn text;
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  select k.* into c from cirkels k join dossiers o on o.id = k.dossier
    where k.id = cirkel and not k.gemeld and (dossier_zichtbaar(o.id) or mag_speur_beheren());
  if c.id is null then raise exception 'weg' using errcode = 'P0002'; end if;
  if nieuw is not null then
    vn := left(trim(coalesce(nieuw ->> 'voornaam', '')), 60);
    an := left(trim(coalesce(nieuw ->> 'achternaam', '')), 80);
    bn := left(trim(coalesce(nieuw ->> 'bijnaam', '')), 40);
    if vn = '' then raise exception 'voornaam' using errcode = '22023'; end if;
    select p.id into g from gezochten p where lower(p.voornaam) = lower(vn) and lower(p.achternaam) = lower(an) limit 1;
    if g is null then
      if (select count(*) from gezochten p where p.door = auth.uid() and p.aangemaakt > now() - interval '1 hour') >= 60 then
        raise exception 'te_snel' using errcode = '54000';
      end if;
      insert into gezochten (voornaam, achternaam, bijnaam, door) values (vn, an, bn, auth.uid()) returning id into g;
    elsif bn <> '' then
      update gezochten p set bijnaam = bn where p.id = g and p.bijnaam = '';
    end if;
  else
    select w.g_id, w.d_id into g, d from speur_wie(wie) w;
    if g is null and d is null then raise exception 'weg' using errcode = 'P0002'; end if;
  end if;
  if c.gezocht is not distinct from g and c.deelnemer is not distinct from d then return 'al'; end if;
  if (c.gezocht is null and c.deelnemer is null) or c.genoemd_door = auth.uid() then
    update cirkels k set gezocht = g, deelnemer = d, genoemd_door = auth.uid() where k.id = cirkel;
    delete from voorstellen v where v.cirkel = cirkel and v.gezocht is not distinct from g and v.deelnemer is not distinct from d;
    return 'genoemd';
  end if;
  insert into voorstellen (cirkel, gezocht, deelnemer, door, door_naam) values (cirkel, g, d, auth.uid(), mijn_naam())
    on conflict on constraint voorstellen_cirkel_door_key
    do update set gezocht = excluded.gezocht, deelnemer = excluded.deelnemer, aangemaakt = now();
  return 'voorstel';
end;
$$;

-- Participants: take back your own name on a circle (or the comité any), or your own voorstel.
-- A person you added a moment ago and who is nowhere else goes too (a typo, say).
create or replace function public.speur_wis_naam(cirkel uuid)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  g uuid;
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  if exists (select 1 from voorstellen v where v.cirkel = cirkel and v.door = auth.uid()) then
    select v.gezocht into g from voorstellen v where v.cirkel = cirkel and v.door = auth.uid();
    delete from voorstellen v where v.cirkel = cirkel and v.door = auth.uid();
  else
    select k.gezocht into g from cirkels k where k.id = cirkel and (k.genoemd_door = auth.uid() or mag_speur_beheren());
    update cirkels k set gezocht = null, deelnemer = null, genoemd_door = null
      where k.id = cirkel and (k.genoemd_door = auth.uid() or mag_speur_beheren());
  end if;
  delete from gezochten p where p.id = g and p.door = auth.uid() and p.aangemaakt > now() - interval '1 day'
    and not exists (select 1 from cirkels k where k.gezocht = p.id)
    and not exists (select 1 from voorstellen v where v.gezocht = p.id);
end;
$$;

-- Participants: "Ik stuur de link door" (aan) or "Lukt toch niet" (uit, your own; the comité any).
-- Someone else's link counts for 14 days; after that anyone can take it over. It also goes in the
-- contact log (soort link, via = your first name); "Lukt toch niet" takes your own line away again.
create or replace function public.speur_link(persoon uuid, aan boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  naam text := (select coalesce(nullif(trim(d.voornaam), ''), 'iemand') from deelnemers d where d.id = auth.uid());
  oud timestamptz;
begin
  if aan then
    if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
    update gezochten p set link_door = auth.uid(), link_wie = null, link_op = now()
      where p.id = persoon and p.status not in ('comite', 'nee')
        and (p.link_op is null or p.link_op < now() - interval '14 days' or p.link_door = auth.uid());
    if found then
      insert into contactmomenten (gezocht, soort, op, door, via)
        values (persoon, 'link', current_date, naam, naam) on conflict do nothing;
    end if;
  else
    if not (mag_verhalen() or mag_speur_beheren()) then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
    select p.link_op into oud from gezochten p where p.id = persoon and p.link_door = auth.uid();
    if oud is not null then
      delete from contactmomenten m where m.gezocht = persoon and m.soort = 'link' and m.op = oud::date and m.via = naam;
    end if;
    update gezochten p set link_door = null, link_wie = null, link_op = null
      where p.id = persoon and (p.link_door = auth.uid() or mag_speur_beheren());
  end if;
end;
$$;

-- Comité: the link was passed on outside the site. via: who did it (a first name); empty = the
-- comité itself, and then the comité has contact. Someone else counts as "link onderweg" for 14 days.
create or replace function public.speur_link_comite(persoon uuid, via text, op date)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare v text := nullif(trim(coalesce(via, '')), '');
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if char_length(v) > 60 or op is null or op > current_date + 1 then raise exception 'invoer' using errcode = '22023'; end if;
  if not exists (select 1 from gezochten p where p.id = persoon) then raise exception 'weg' using errcode = 'P0002'; end if;
  delete from contactmomenten m where m.gezocht = persoon and m.soort = 'link' and m.op = op;
  insert into contactmomenten (gezocht, soort, op, door, via) values (persoon, 'link', op, mijn_naam(), v);
  if v is not null then
    update gezochten p set link_door = null, link_wie = v, link_op = greatest(op::timestamptz, coalesce(p.link_op, op::timestamptz))
      where p.id = persoon;
  end if;
  perform iedereen_status(persoon);
end;
$$;

-- Participants: report a named circle ("Dat ben ik, haal me weg", or a wrong name). The name is
-- hidden at once, until the comité decides.
create or replace function public.speur_meld(cirkel uuid, reden text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  update cirkels k set gemeld = true, melding = left(nullif(trim(reden), ''), 500), gemeld_door = mijn_naam(), gemeld_op = now()
    where k.id = cirkel and not k.gemeld and (k.gezocht is not null or k.deelnemer is not null);
end;
$$;

-- Managing (Beheer > Speurtocht): all dossiers (also concepts) with circles, all persons, the
-- registered participants named on a circle, open voorstellen and the pairs marked "not the same".
-- Contact details and full names of participants only for the comité.
create or replace function public.speur_beheer()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  comite boolean := is_beheerder();
  grens  timestamptz := now() - interval '14 days';
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  insert into speur_sleutels (deelnemer) select d.id from deelnemers d on conflict do nothing;
  return jsonb_build_object(
    'dossiers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'pad', o.pad, 'beeld', coalesce(o.beeld, o.pad), 'titel', o.titel, 'speltak', o.speltak, 'jaar', o.jaar,
        'breedte', o.breedte, 'hoogte', o.hoogte, 'status', o.status, 'door', o.door, 'aangemaakt', o.aangemaakt,
        'foto', o.foto, 'album', o.album,
        'deler', case when o.foto is not null then (select case when f.toon_naam then coalesce(nullif(trim(d.voornaam), ''), 'iemand') else 'iemand van de club' end
                                                   from fotos f left join deelnemers d on d.id = f.auteur where f.id = o.foto) end,
        'foto_status', (select f.status from fotos f where f.id = o.foto),
        'cirkels', coalesce((select jsonb_agg(jsonb_build_object(
            'id', c.id, 'nr', c.nr, 'x', c.x, 'y', c.y, 'r', c.r,
            'wie', speur_sleutel(c.gezocht, c.deelnemer),
            'genoemd_door', (select coalesce(nullif(trim(d.voornaam), ''), 'iemand') from deelnemers d where d.id = c.genoemd_door),
            'gemeld', c.gemeld, 'melding', c.melding, 'gemeld_door', c.gemeld_door, 'gemeld_op', c.gemeld_op
          ) order by c.nr) from cirkels c where c.dossier = o.id), '[]'::jsonb)
      ) order by o.aangemaakt) from dossiers o), '[]'::jsonb),
    'personen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', 'p:' || p.id, 'voornaam', p.voornaam, 'achternaam', nullif(p.achternaam, ''), 'bijnaam', nullif(p.bijnaam, ''),
        'status', p.status,
        'link_naam', case when p.link_op > grens then
             coalesce((select coalesce(nullif(trim(d.voornaam), ''), 'iemand') from deelnemers d where d.id = p.link_door), p.link_wie) end,
        'link_op', case when p.link_op > grens then p.link_op end,
        'door', (select coalesce(nullif(trim(d.voornaam), ''), 'iemand') from deelnemers d where d.id = p.door),
        'aangemaakt', p.aangemaakt, 'geboortejaar', p.geboortejaar, 'bron', p.bron,
        'adressen', case when comite then coalesce((select jsonb_agg(jsonb_build_object('adres', a.adres, 'terug_op', a.terug_op)
                       order by a.adres) from gezocht_adressen a where a.gezocht = p.id), '[]'::jsonb) end,
        'telefoon', case when comite then k.telefoon end,
        'notitie', case when comite then k.notitie end
      ) order by p.voornaam, p.achternaam) from gezochten p left join gezocht_contact k on k.gezocht = p.id), '[]'::jsonb),
    'deelnemers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', 'd:' || s.sleutel,
        'voornaam', case when comite or d.toon_voornaam then d.voornaam end,
        'achternaam', case when (comite or d.toon_achternaam) and d.achternaam <> '' then d.achternaam end,
        'bijnaam', case when (comite or d.toon_bijnaam) and d.bijnaam <> '' then d.bijnaam end,
        'deelnemer', case when comite then d.id end
      )) from deelnemers d join speur_sleutels s on s.deelnemer = d.id
      where exists (select 1 from cirkels c where c.deelnemer = d.id)
         or exists (select 1 from voorstellen v where v.deelnemer = d.id)), '[]'::jsonb),
    'voorstellen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'cirkel', v.cirkel, 'wie', speur_sleutel(v.gezocht, v.deelnemer), 'door', v.door_naam, 'aangemaakt', v.aangemaakt
      ) order by v.aangemaakt) from voorstellen v), '[]'::jsonb),
    'nee', coalesce((select jsonb_agg(jsonb_build_array(n.a, n.b)) from speur_nee n), '[]'::jsonb),
    'fotovoorstellen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'pad', f.pad, 'titel', f.titel, 'speltak', f.speltak, 'jaar', f.jaar, 'groot', f.groot,
        'breedte', f.breedte, 'hoogte', f.hoogte, 'aangemaakt', f.aangemaakt,
        'deler', coalesce((select nullif(trim(d.voornaam), '') from deelnemers d where d.id = f.auteur), 'iemand')
      ) order by f.aangemaakt) from fotos f
      where f.speur = 'voorgesteld' and f.status = 'geplaatst' and not exists (select 1 from dossiers o where o.foto = f.id)), '[]'::jsonb));
end;
$$;

-- Managing: a new dossier as concept. Returns the pad; the site then uploads the files.
create or replace function public.speur_nieuw_dossier(titel text, speltak text default null, jaar int default null,
                                                      breedte int default null, hoogte int default null)
returns text
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  i uuid := gen_random_uuid();
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  insert into dossiers (id, pad, titel, speltak, jaar, breedte, hoogte, door)
    values (i, 'speurtocht/' || i, left(trim(coalesce(titel, '')), 80), nullif(trim(speltak), ''), jaar, breedte, hoogte, mijn_naam());
  return 'speurtocht/' || i;
end;
$$;

create or replace function public.speur_bewerk_dossier(dossier uuid, titel text, speltak text, jaar int, status text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  update dossiers o set titel = left(trim(coalesce(titel, '')), 80), speltak = nullif(trim(speltak), ''), jaar = jaar,
                        status = coalesce(status, o.status)
    where o.id = dossier;
end;
$$;

-- Managing: remove a dossier with its circles. Returns the pad, so the site can delete the files.
create or replace function public.speur_verwijder_dossier(dossier uuid)
returns text
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  weg text;
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  -- Made from a photo: the files belong to that photo and stay; it may be proposed again.
  update fotos f set speur = null where f.id = (select o.foto from dossiers o where o.id = dossier);
  delete from fotos f where f.id = (select o.album from dossiers o where o.id = dossier);
  delete from dossiers o where o.id = dossier returning case when o.foto is null then o.pad end into weg;
  return weg;
end;
$$;

-- Managing: the circles of a dossier, in order: [{ "id"?, "x", "y", "r" }]. Circles that are
-- not in the list go; numbers follow the order. Names stay with their circle.
create or replace function public.speur_bewaar_cirkels(dossier uuid, lijst jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  e jsonb;
  n int;
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  if jsonb_typeof(lijst) <> 'array' or jsonb_array_length(lijst) > 300 then raise exception 'lijst' using errcode = '22023'; end if;
  delete from cirkels k where k.dossier = dossier
    and k.id::text not in (select t.el ->> 'id' from jsonb_array_elements(lijst) t(el) where t.el ->> 'id' is not null);
  for e, n in select t.el, t.i from jsonb_array_elements(lijst) with ordinality t(el, i) loop
    if e ->> 'id' is not null and exists (select 1 from cirkels k where k.id::text = e ->> 'id' and k.dossier = dossier) then
      update cirkels k set nr = n,
        x = least(greatest((e ->> 'x')::real, 0), 1), y = least(greatest((e ->> 'y')::real, 0), 1),
        r = least(greatest((e ->> 'r')::real, 0.003), 0.5)
        where k.id::text = e ->> 'id';
    else
      insert into cirkels (dossier, nr, x, y, r)
        values (dossier, n, least(greatest((e ->> 'x')::real, 0), 1), least(greatest((e ->> 'y')::real, 0), 1),
                least(greatest((e ->> 'r')::real, 0.003), 0.5));
    end if;
  end loop;
end;
$$;

-- Managing: add someone to the list who is not (yet) on a photo. Returns the new id.
create or replace function public.speur_nieuwe_persoon(voornaam text, achternaam text, bijnaam text)
returns uuid
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare g uuid;
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if trim(coalesce(voornaam, '')) = '' then raise exception 'voornaam' using errcode = '22023'; end if;
  insert into gezochten (voornaam, achternaam, bijnaam, door)
    values (left(trim(voornaam), 60), left(trim(coalesce(achternaam, '')), 80), left(trim(coalesce(bijnaam, '')), 40), auth.uid())
    returning id into g;
  return g;
end;
$$;

-- Managing: change a person's name and birth year. The status (gezocht / comite / onbereikbaar / nee)
-- only the comité; null leaves it as it is. (Birth year added 5 December 2026.)
drop function if exists public.speur_bewerk_persoon(uuid, text, text, text, text);
create or replace function public.speur_bewerk_persoon(persoon uuid, voornaam text, achternaam text, bijnaam text,
                                                       status text default null, geboortejaar int default null)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if status is not null and not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if trim(coalesce(voornaam, '')) = '' then raise exception 'voornaam' using errcode = '22023'; end if;
  -- geboortejaar: null leaves it as it is (older pages), 0 clears it.
  if geboortejaar is not null and geboortejaar <> 0 and geboortejaar not between 1900 and 2030 then raise exception 'geboortejaar' using errcode = '22023'; end if;
  update gezochten p set voornaam = left(trim(voornaam), 60), achternaam = left(trim(coalesce(achternaam, '')), 80),
                         bijnaam = left(trim(coalesce(bijnaam, '')), 40), status = coalesce(status, p.status),
                         geboortejaar = case when geboortejaar is null then p.geboortejaar when geboortejaar = 0 then null else geboortejaar end
    where p.id = persoon;
end;
$$;

-- Comité: phone and a note for a person; both empty = removed. An e-mail address (since 5 December
-- 2026) is added to the person's addresses (gezocht_adressen); empty leaves those alone.
create or replace function public.speur_contact(persoon uuid, email text, telefoon text, notitie text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if coalesce(trim(email), '') <> '' then perform adres_zet(persoon, email, 'toevoegen'); end if;
  if coalesce(trim(telefoon), '') = '' and coalesce(trim(notitie), '') = '' then
    delete from gezocht_contact k where k.gezocht = persoon;
  else
    insert into gezocht_contact (gezocht, telefoon, notitie)
      values (persoon, left(nullif(trim(telefoon), ''), 40), left(nullif(trim(notitie), ''), 2000))
      on conflict on constraint gezocht_contact_pkey
      do update set telefoon = excluded.telefoon, notitie = excluded.notitie;
  end if;
end;
$$;

-- Managing: remove a person; their circles become unnamed.
create or replace function public.speur_verwijder_persoon(persoon uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  delete from speur_nee n where n.a = persoon or n.b = persoon;
  delete from gezochten p where p.id = persoon;
end;
$$;

-- Managing: two persons are the same; van goes into naar (circles, voorstellen, contact, link).
create or replace function public.speur_samenvoegen(van uuid, naar uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if van = naar or not exists (select 1 from gezochten p where p.id = naar) then return; end if;
  perform set_config('reunie.stil', '1', true);   -- moving names is no new naming (cirkels_gebeurtenis)
  update cirkels k set gezocht = naar where k.gezocht = van;
  perform set_config('reunie.stil', '', true);
  update voorstellen v set gezocht = naar where v.gezocht = van;
  delete from voorstellen v using cirkels k where v.cirkel = k.id and v.gezocht = k.gezocht;
  insert into gezocht_contact (gezocht, email, telefoon, notitie)
    select naar, k.email, k.telefoon, k.notitie from gezocht_contact k where k.gezocht = van
    on conflict on constraint gezocht_contact_pkey do update set
      email = coalesce(gezocht_contact.email, excluded.email),
      telefoon = coalesce(gezocht_contact.telefoon, excluded.telefoon),
      notitie = left(concat_ws(' · ', gezocht_contact.notitie, excluded.notitie), 2000);
  insert into gezocht_adressen (gezocht, adres, terug_op)
    select naar, a.adres, a.terug_op from gezocht_adressen a where a.gezocht = van on conflict do nothing;
  insert into contactmomenten (gezocht, soort, op, batch, door, via, aangemaakt)
    select naar, m.soort, m.op, m.batch, m.door, m.via, m.aangemaakt from contactmomenten m where m.gezocht = van on conflict do nothing;
  update gebeurtenissen e set gezocht = naar where e.gezocht = van;
  update gezochten p set
    geboortejaar = coalesce(p.geboortejaar, (select o.geboortejaar from gezochten o where o.id = van)),
    status = case when p.status = 'gezocht' then (select o.status from gezochten o where o.id = van) else p.status end,
    bron = case when (select o.bron from gezochten o where o.id = van) = 'speurtocht' and p.bron <> 'uitgeschreven' then 'speurtocht'
                when (select o.bron from gezochten o where o.id = van) = 'uitgeschreven' then 'uitgeschreven' else p.bron end,
    bijnaam = case when p.bijnaam = '' then (select o.bijnaam from gezochten o where o.id = van) else p.bijnaam end,
    link_door = case when p.link_op is null then (select o.link_door from gezochten o where o.id = van) else p.link_door end,
    link_wie = case when p.link_op is null then (select o.link_wie from gezochten o where o.id = van) else p.link_wie end,
    link_op = coalesce(p.link_op, (select o.link_op from gezochten o where o.id = van))
    where p.id = naar;
  delete from speur_nee n where n.a = van or n.b = van;
  delete from gezochten p where p.id = van;
end;
$$;

-- A person turned out to be registered. Their circles, voorstellen and contact log move to the
-- registration; the person (and the contact details) go. Internal: also used when someone signs up
-- with an address and name from the list (see Iedereen).
create or replace function public.speur_koppel_intern(persoon uuid, deelnemer uuid)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  insert into contactmomenten (deelnemer, soort, op, batch, door, via, aangemaakt)
    select deelnemer, m.soort, m.op, m.batch, m.door, m.via, m.aangemaakt from contactmomenten m where m.gezocht = persoon on conflict do nothing;
  update gebeurtenissen e set gezocht = null, deelnemer = deelnemer where e.gezocht = persoon;
  -- The note goes along (6 December 2026; before, it went with the person).
  insert into deelnemer_notities (deelnemer, notitie, door)
    select deelnemer, left(trim(k.notitie), 2000), mijn_naam() from gezocht_contact k where k.gezocht = persoon and coalesce(trim(k.notitie), '') <> ''
    on conflict on constraint deelnemer_notities_pkey do update set notitie = left(deelnemer_notities.notitie || ' · ' || excluded.notitie, 2000), bijgewerkt = now();
  perform set_config('reunie.stil', '1', true);   -- moving names is no new naming (cirkels_gebeurtenis)
  insert into gebeurtenissen (deelnemer, wat, waarde, door)
    select deelnemer, 'gekoppeld', case p.bron when 'mail' then 'uit het mailbestand' when 'uitgeschreven' then 'had zich eerder uitgeschreven' else 'uit de Speurtocht' end,
           case when auth.uid() = deelnemer then null else mijn_naam() end
    from gezochten p where p.id = persoon;
  update cirkels k set gezocht = null, deelnemer = deelnemer where k.gezocht = persoon;
  perform set_config('reunie.stil', '', true);
  update voorstellen v set gezocht = null, deelnemer = deelnemer where v.gezocht = persoon;
  delete from voorstellen v using cirkels k where v.cirkel = k.id and v.deelnemer = k.deelnemer;
  delete from speur_nee n where n.a = persoon or n.b = persoon;
  delete from gezochten p where p.id = persoon;
end;
$$;

-- Comité: a person turned out to be registered (see speur_koppel_intern).
create or replace function public.speur_koppel(persoon uuid, deelnemer uuid)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if not exists (select 1 from deelnemers d where d.id = deelnemer) then raise exception 'weg' using errcode = 'P0002'; end if;
  perform speur_koppel_intern(persoon, deelnemer);
end;
$$;

-- Managing: two persons (or a person and a registration) are not the same; stop suggesting it.
create or replace function public.speur_niet_dubbel(een uuid, ander uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_speur_beheren() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  insert into speur_nee (a, b) values (least(een, ander), greatest(een, ander)) on conflict do nothing;
end;
$$;

-- Managing: accept a voorstel (the circle gets that name; other voorstellen for it go) or reject it.
create or replace function public.speur_voorstel(voorstel uuid, aannemen boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v voorstellen;
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  select * into v from voorstellen where id = voorstel;
  if v.id is null then return; end if;
  if aannemen then
    update cirkels k set gezocht = v.gezocht, deelnemer = v.deelnemer, genoemd_door = v.door where k.id = v.cirkel;
    delete from voorstellen w where w.cirkel = v.cirkel;
  else
    delete from voorstellen w where w.id = v.id;
  end if;
end;
$$;

-- Managing: a reported circle: 'tonen' (the name is fine) or 'wissen' (remove the name).
create or replace function public.speur_melding(cirkel uuid, actie text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  if actie = 'tonen' then
    update cirkels k set gemeld = false, melding = null, gemeld_door = null, gemeld_op = null where k.id = cirkel;
  elsif actie = 'wissen' then
    update cirkels k set gemeld = false, melding = null, gemeld_door = null, gemeld_op = null,
                         gezocht = null, deelnemer = null, genoemd_door = null where k.id = cirkel;
    delete from voorstellen v where v.cirkel = cirkel;
  else
    raise exception 'onbekende actie' using errcode = '22023';
  end if;
end;
$$;

-- Participants: propose your own group photo for the Speurtocht (aan), or take it back. Not once
-- it is a dossier, nor after it was not chosen.
create or replace function public.speur_stel_voor(foto uuid, aan boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  update fotos f set speur = case when aan then 'voorgesteld' end
    where f.id = speur_stel_voor.foto and f.auteur = auth.uid() and f.status <> 'afgewezen'
      and coalesce(f.speur, '') not in ('nee', 'dossier') and not exists (select 1 from dossiers o where o.foto = f.id);
end;
$$;

-- Managing: make a dossier (concept) from a proposed photo, with its title, speltak and year.
-- Same files; the sharper -groot version when there is one. Returns the new dossier id.
create or replace function public.speur_van_foto(foto uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  f fotos;
  i uuid := gen_random_uuid();
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  select * into f from fotos where id = speur_van_foto.foto and status = 'geplaatst';
  if f.id is null then raise exception 'weg' using errcode = 'P0002'; end if;
  if exists (select 1 from dossiers o where o.foto = f.id) then return (select o.id from dossiers o where o.foto = f.id); end if;
  insert into dossiers (id, pad, beeld, titel, speltak, jaar, breedte, hoogte, door, foto)
    values (i, f.pad, case when f.groot then f.pad || '-groot' end,
            coalesce(nullif(f.titel, ''), (select v.titel from verhalen v where v.id = f.verhaal), ''), f.speltak, f.jaar,
            coalesce(f.breedte, 1600), coalesce(f.hoogte, 1067), mijn_naam(), f.id);
  update fotos set speur = 'dossier' where id = f.id;
  return i;
end;
$$;

-- Managing: a proposed photo is not used for the Speurtocht.
create or replace function public.speur_foto_nee(foto uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  update fotos f set speur = 'nee' where f.id = speur_foto_nee.foto and f.speur = 'voorgesteld';
end;
$$;

-- Managing: also show a dossier the comité uploaded at Foto's (aan), as a placed photo
-- "gedeeld door het comité" with hearts and reactions, or take it out again (uit).
create or replace function public.speur_album(dossier uuid, aan boolean)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  o dossiers;
  i uuid := gen_random_uuid();
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  select * into o from dossiers d where d.id = dossier;
  if o.id is null or o.foto is not null then return; end if;
  if aan and o.album is null then
    perform set_config('reunie.comite', '1', true);
    insert into fotos (id, auteur, pad, groep, titel, speltak, jaar, toon_naam, breedte, hoogte, status)
      values (i, auth.uid(), case when o.beeld like 'speurtocht/' || o.id || '-%' then o.beeld else o.pad end,
              gen_random_uuid(), o.titel, o.speltak, case when o.jaar >= 1990 then o.jaar end, false, o.breedte, o.hoogte, 'geplaatst');
    update dossiers d set album = i where d.id = dossier;
  elsif not aan and o.album is not null then
    delete from fotos f where f.id = o.album;
  end if;
end;
$$;

-- Managing: point a dossier at another big image (a sharper version): null = <pad>.jpg, else
-- 'speurtocht/<dossier>-…' (or back to the photo's <pad>-groot). The row first, so the storage rule allows the upload.
-- A new version comes with its own thumbnail <beeld>-klein.jpg (since 3 December 2026).
-- Going back from a replaced version to the original (a face may have been hidden) is for head
-- administrators (speur_origineel); others only within 10 minutes, to undo a failed upload.
alter table public.dossiers add column if not exists beeld_op timestamptz;
create or replace function public.speur_zet_beeld(dossier uuid, beeld text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare o dossiers;
begin
  if not mag_dossiers() then raise exception 'alleen voor spelbeheerders' using errcode = '42501'; end if;
  select * into o from dossiers d where d.id = dossier;
  if beeld = o.pad then beeld := null; end if;
  if beeld is not null and beeld not like 'speurtocht/' || dossier || '-%'
     and beeld is distinct from o.pad || '-groot' then
    raise exception 'beeld' using errcode = '22023';
  end if;
  if (beeld is null or beeld not like 'speurtocht/' || dossier || '-%') and o.beeld like 'speurtocht/' || dossier || '-%'
     and not is_hoofdbeheerder() and coalesce(o.beeld_op, '-infinity'::timestamptz) < now() - interval '10 minutes' then
    raise exception 'alleen voor hoofdbeheerders' using errcode = '42501';
  end if;
  update dossiers d set beeld = beeld, beeld_op = now() where d.id = dossier;
  -- The copy at Foto's (album) shows the same version as the Speurtocht.
  perform set_config('reunie.comite', '1', true);
  update fotos f set pad = case when beeld like 'speurtocht/' || dossier || '-%' then beeld else d.pad end
    from dossiers d where d.id = dossier and f.id = d.album;
end;
$$;
-- Head administrators: back to the original image (the photo's -groot version when there is one).
-- Returns the replaced version, whose files the site then removes. Hidden faces come back; circles
-- that went when a face was hidden do not.
create or replace function public.speur_origineel(dossier uuid)
returns text
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare o dossiers; terug text;
begin
  if not is_hoofdbeheerder() then raise exception 'alleen voor hoofdbeheerders' using errcode = '42501'; end if;
  select * into o from dossiers d where d.id = dossier;
  if o.id is null or o.beeld is null or o.beeld not like 'speurtocht/' || dossier || '-%' then return null; end if;
  select case when f.groot then f.pad || '-groot' end into terug from fotos f where f.id = o.foto;
  update dossiers d set beeld = terug, beeld_op = now() where d.id = dossier;
  perform set_config('reunie.comite', '1', true);
  update fotos f set pad = o.pad where f.id = o.album;
  return o.beeld;
end;
$$;

-- Albums of dossiers replaced before 3 December 2026: show the replaced version too.
update public.fotos f set pad = o.beeld from public.dossiers o
  where f.id = o.album and o.beeld like 'speurtocht/' || o.id || '-%' and f.pad <> o.beeld;

revoke all on function public.dossier_zichtbaar(uuid) from public, anon, authenticated;
revoke all on function public.speur_stel_voor(uuid, boolean) from public, anon, authenticated;
revoke all on function public.speur_van_foto(uuid) from public, anon, authenticated;
revoke all on function public.speur_foto_nee(uuid) from public, anon, authenticated;
revoke all on function public.speur_album(uuid, boolean) from public, anon, authenticated;
revoke all on function public.speur_zet_beeld(uuid, text) from public, anon, authenticated;
revoke all on function public.speur_origineel(uuid) from public, anon, authenticated;
grant execute on function public.speur_stel_voor(uuid, boolean) to authenticated;
grant execute on function public.speur_van_foto(uuid) to authenticated;
grant execute on function public.speur_foto_nee(uuid) to authenticated;
grant execute on function public.speur_album(uuid, boolean) to authenticated;
grant execute on function public.speur_zet_beeld(uuid, text) to authenticated;
grant execute on function public.speur_origineel(uuid) to authenticated;
revoke all on function public.is_spelbeheerder() from public, anon, authenticated;
revoke all on function public.spelbeheerders() from public, anon, authenticated;
revoke all on function public.spel_toevoegen(text) from public, anon, authenticated;
revoke all on function public.spel_weghalen(text) from public, anon, authenticated;
grant execute on function public.is_spelbeheerder() to authenticated;
grant execute on function public.spelbeheerders() to authenticated;
grant execute on function public.spel_toevoegen(text) to authenticated;
grant execute on function public.spel_weghalen(text) to authenticated;
revoke all on function public.mag_spelbeheer() from public, anon, authenticated;
revoke all on function public.spelbeheer() from public, anon, authenticated;
revoke all on function public.spel_kies(text) from public, anon, authenticated;
revoke all on function public.spel_weg(text) from public, anon, authenticated;
revoke all on function public.mag_dossiers() from public, anon, authenticated;
grant execute on function public.mag_spelbeheer() to authenticated;
grant execute on function public.spelbeheer() to authenticated;
grant execute on function public.spel_kies(text) to authenticated;
grant execute on function public.spel_weg(text) to authenticated;
grant execute on function public.mag_dossiers() to authenticated;
revoke all on function public.mag_speur_beheren() from public, anon, authenticated;
revoke all on function public.speur_wie(text) from public, anon, authenticated;
revoke all on function public.speur_sleutel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.speur_bestand(text) from public, anon, authenticated;
revoke all on function public.speur_aantal() from public, anon, authenticated;
revoke all on function public.speurtocht() from public, anon, authenticated;
revoke all on function public.speur_noem(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.speur_wis_naam(uuid) from public, anon, authenticated;
revoke all on function public.speur_link(uuid, boolean) from public, anon, authenticated;
revoke all on function public.speur_meld(uuid, text) from public, anon, authenticated;
revoke all on function public.speur_beheer() from public, anon, authenticated;
revoke all on function public.speur_nieuw_dossier(text, text, int, int, int) from public, anon, authenticated;
revoke all on function public.speur_bewerk_dossier(uuid, text, text, int, text) from public, anon, authenticated;
revoke all on function public.speur_verwijder_dossier(uuid) from public, anon, authenticated;
revoke all on function public.speur_bewaar_cirkels(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.speur_bewerk_persoon(uuid, text, text, text, text, int) from public, anon, authenticated;
revoke all on function public.speur_nieuwe_persoon(text, text, text) from public, anon, authenticated;
revoke all on function public.speur_contact(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.speur_verwijder_persoon(uuid) from public, anon, authenticated;
revoke all on function public.speur_samenvoegen(uuid, uuid) from public, anon, authenticated;
revoke all on function public.speur_koppel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.speur_koppel_intern(uuid, uuid) from public, anon, authenticated;
revoke all on function public.speur_niet_dubbel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.speur_voorstel(uuid, boolean) from public, anon, authenticated;
revoke all on function public.speur_melding(uuid, text) from public, anon, authenticated;
grant execute on function public.mag_speur_beheren() to authenticated;
grant execute on function public.speur_bestand(text) to authenticated;
grant execute on function public.speur_aantal() to anon, authenticated;
grant execute on function public.speurtocht() to authenticated;
grant execute on function public.speur_noem(uuid, text, jsonb) to authenticated;
grant execute on function public.speur_wis_naam(uuid) to authenticated;
grant execute on function public.speur_link(uuid, boolean) to authenticated;
grant execute on function public.speur_meld(uuid, text) to authenticated;
grant execute on function public.speur_beheer() to authenticated;
grant execute on function public.speur_nieuw_dossier(text, text, int, int, int) to authenticated;
grant execute on function public.speur_bewerk_dossier(uuid, text, text, int, text) to authenticated;
grant execute on function public.speur_verwijder_dossier(uuid) to authenticated;
grant execute on function public.speur_bewaar_cirkels(uuid, jsonb) to authenticated;
grant execute on function public.speur_bewerk_persoon(uuid, text, text, text, text, int) to authenticated;
grant execute on function public.speur_nieuwe_persoon(text, text, text) to authenticated;
grant execute on function public.speur_contact(uuid, text, text, text) to authenticated;
grant execute on function public.speur_verwijder_persoon(uuid) to authenticated;
grant execute on function public.speur_samenvoegen(uuid, uuid) to authenticated;
grant execute on function public.speur_koppel(uuid, uuid) to authenticated;
grant execute on function public.speur_niet_dubbel(uuid, uuid) to authenticated;
grant execute on function public.speur_voorstel(uuid, boolean) to authenticated;
grant execute on function public.speur_melding(uuid, text) to authenticated;

-- ---------------------------------------------------------------- herinneringen (December 2026)

-- Verhalen and Foto's are one thing now: a herinnering (a row in verhalen) with text, photos
-- (fotos.verhaal) or both. Hearts and reactions belong to the herinnering; each photo keeps its
-- own status, so one photo can be reported or rejected without the rest. Safe to run again:
-- photos without a herinnering (from the old site, or an album photo of the Speurtocht) get one.

-- A new herinnering for photos without one, bypassing verhalen_stempel (status and author given).
create or replace function public.herinnering_voor(wie uuid, tak text, j int, naam boolean, st text, op timestamptz)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  i uuid := gen_random_uuid();
  oud text := coalesce(current_setting('reunie.comite', true), '');
begin
  perform set_config('reunie.comite', '1', true);
  insert into verhalen (id, auteur, titel, tekst, speltak, jaar, toon_naam, status, aangemaakt, bijgewerkt)
    values (i, wie, '', '', tak, j, naam, st, op, now());
  perform set_config('reunie.comite', oud, true);       -- never leave the bypass on for the caller
  return i;
end;
$$;

-- Before a photo is added: it joins a herinnering (the one of its upload group, else a new one)
-- and takes over its speltak, year and toon_naam. Runs before fotos_stempel (alphabetical).
create or replace function public.fotos_herinnering()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v verhalen;
begin
  if new.verhaal is null and new.groep is not null then
    select f.verhaal into new.verhaal from fotos f where f.groep = new.groep and f.verhaal is not null limit 1;
  end if;
  if new.verhaal is null then
    new.verhaal := herinnering_voor(new.auteur, new.speltak, new.jaar, new.toon_naam,
                                    case when new.status in ('geplaatst', 'gemeld') then 'geplaatst' else 'nieuw' end,
                                    coalesce(new.aangemaakt, now()));
  end if;
  select * into v from verhalen where id = new.verhaal;
  new.speltak := v.speltak; new.jaar := v.jaar; new.toon_naam := v.toon_naam;
  return new;
end;
$$;
drop trigger if exists fotos_herinnering on public.fotos;
create trigger fotos_herinnering before insert on public.fotos
  for each row execute function public.fotos_herinnering();

-- After a photo is removed: a herinnering without text and without photos goes too.
create or replace function public.fotos_weg()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from verhalen v where v.id = old.verhaal and trim(v.tekst) = ''
    and not exists (select 1 from fotos f where f.verhaal = v.id);
  return null;
end;
$$;
drop trigger if exists fotos_weg on public.fotos;
create trigger fotos_weg after delete on public.fotos
  for each row execute function public.fotos_weg();

-- After a herinnering changes: its photos follow its speltak, year and toon_naam (the Speurtocht
-- and older functions read them from fotos).
create or replace function public.verhalen_fotos_mee()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (new.speltak, new.jaar, new.toon_naam) is distinct from (old.speltak, old.jaar, old.toon_naam) then
    update fotos set speltak = new.speltak, jaar = new.jaar, toon_naam = new.toon_naam where verhaal = new.id;
  end if;
  return null;
end;
$$;
drop trigger if exists verhalen_fotos_mee on public.verhalen;
create trigger verhalen_fotos_mee after update on public.verhalen
  for each row execute function public.verhalen_fotos_mee();

-- Existing content, once (and again for anything the old site added in between): photos of one
-- upload group become one herinnering; hearts and reactions on a photo move to it.
do $$
declare
  rij record;
  st text;
begin
  for rij in select * from fotos where verhaal is null order by aangemaakt, id loop
    if exists (select 1 from fotos g where g.id = rij.id and g.verhaal is not null) then continue; end if;
    select case when bool_or(g.status in ('geplaatst', 'gemeld')) then 'geplaatst'
                when bool_and(g.status = 'afgewezen') then 'afgewezen' else 'nieuw' end
      into st from fotos g where coalesce(g.groep, g.id) = coalesce(rij.groep, rij.id);
    update fotos g set verhaal = herinnering_voor(rij.auteur, rij.speltak, rij.jaar, rij.toon_naam, st, rij.aangemaakt)
      where g.id = rij.id;
    update fotos g set verhaal = (select x.verhaal from fotos x where x.id = rij.id)
      where rij.groep is not null and g.groep = rij.groep and g.verhaal is null;
  end loop;
  insert into hartjes (verhaal, auteur, aangemaakt)
    select f.verhaal, h.auteur, min(h.aangemaakt) from hartjes h join fotos f on f.id = h.foto join verhalen v on v.id = f.verhaal
    where v.auteur <> h.auteur group by f.verhaal, h.auteur
    on conflict (verhaal, auteur) where verhaal is not null do nothing;
  delete from hartjes where foto is not null;
  update reacties r set verhaal = f.verhaal, foto = null from fotos f where f.id = r.foto;
end;
$$;

-- Herinneringen for participants: placed ones plus your own (any status), newest first, each
-- with its photos in order (placed ones; your own also when waiting or reported). A herinnering
-- of someone else without text and without visible photos is left out. The name follows "Wie
-- doen er mee?"; comite = shared by the comité (an album photo of the Speurtocht).
create or replace function public.herinneringen_lijst()
returns table (id uuid, titel text, tekst text, speltak text, jaar int, eigen boolean, status text,
               toelichting text, toon_naam boolean, voornaam text, bijnaam text, achternaam text,
               comite boolean, fotos jsonb, aangemaakt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not mag_verhalen() then raise exception 'alleen voor deelnemers' using errcode = '42501'; end if;
  return query
    with h as (
      select v.*, v.auteur = auth.uid() as mijn,
             coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'pad', f.pad, 'titel', f.titel, 'status', f.status,
                         'breedte', f.breedte, 'hoogte', f.hoogte, 'groot', f.groot,
                         'speur', case when v.auteur = auth.uid() then f.speur end, 'aangemaakt', f.aangemaakt)
                       order by f.volgorde, f.aangemaakt, f.id)
                       from fotos f where f.verhaal = v.id
                         and (f.status = 'geplaatst' or (v.auteur = auth.uid() and f.status <> 'afgewezen'))), '[]'::jsonb) as lijst
      from verhalen v
      where v.status = 'geplaatst' or v.auteur = auth.uid()
    )
    select h.id, h.titel, h.tekst, h.speltak, h.jaar, h.mijn, h.status,
           case when h.mijn then h.toelichting end, h.toon_naam,
           case when h.toon_naam and d.toon_voornaam then d.voornaam end,
           case when h.toon_naam and d.toon_bijnaam and d.bijnaam <> '' then d.bijnaam end,
           case when h.toon_naam and d.toon_achternaam and d.achternaam <> '' then d.achternaam end,
           exists (select 1 from fotos f where f.verhaal = h.id and f.pad like 'speurtocht/%'),
           h.lijst, h.aangemaakt
    from h left join deelnemers d on d.id = h.auteur
    where h.mijn or trim(h.tekst) <> '' or jsonb_array_length(h.lijst) > 0
    order by h.aangemaakt desc, h.id;
end;
$$;

-- Author or comité: order and captions of the photos of a herinnering, as a list [{id, titel}]
-- in the new order. The photos themselves stay the same: no new review.
create or replace function public.bewerk_fotos(herinnering uuid, lijst jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from verhalen v where v.id = herinnering and (v.auteur = auth.uid() or is_beheerder())) then
    raise exception 'geen toegang' using errcode = '42501';
  end if;
  update fotos f set volgorde = e.i::int, titel = left(coalesce(trim(e.el ->> 'titel'), ''), 80)
    from jsonb_array_elements(lijst) with ordinality as e(el, i)
    where f.id = (e.el ->> 'id')::uuid and f.verhaal = herinnering;
end;
$$;

-- Comité: herinneringen that need a decision: new or reported, or with a photo that is reported
-- or waits on its own (added later to a placed herinnering). Oldest first, with the full author
-- name and all photos except rejected ones.
create or replace function public.herinneringen_te_beoordelen()
returns table (id uuid, titel text, tekst text, speltak text, jaar int, toon_naam boolean, status text,
               melding text, gemeld_door text, gemeld_op date, auteur_naam text, comite boolean,
               fotos jsonb, aangemaakt timestamptz, bijgewerkt timestamptz)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return query
    select v.id, v.titel, v.tekst, v.speltak, v.jaar, v.toon_naam, v.status, v.melding, v.gemeld_door, v.gemeld_op,
           coalesce(nullif(trim(d.voornaam || ' ' || d.achternaam), ''), u.email::text),
           exists (select 1 from fotos f where f.verhaal = v.id and f.pad like 'speurtocht/%'),
           coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'pad', f.pad, 'titel', f.titel, 'status', f.status,
                       'melding', f.melding, 'gemeld_door', f.gemeld_door, 'gemeld_op', f.gemeld_op,
                       'breedte', f.breedte, 'hoogte', f.hoogte, 'bijgewerkt', f.bijgewerkt)
                     order by f.volgorde, f.aangemaakt, f.id)
                     from fotos f where f.verhaal = v.id and f.status <> 'afgewezen'), '[]'::jsonb),
           v.aangemaakt,
           greatest(v.bijgewerkt, (select max(f.bijgewerkt) from fotos f where f.verhaal = v.id and f.status in ('nieuw', 'gemeld')))
    from verhalen v left join deelnemers d on d.id = v.auteur left join auth.users u on u.id = v.auteur
    where v.status in ('nieuw', 'gemeld')
       or exists (select 1 from fotos f where f.verhaal = v.id
                  and (f.status = 'gemeld' or (f.status = 'nieuw' and v.status = 'geplaatst')))
    order by v.aangemaakt, v.id;
end;
$$;

revoke all on function public.herinnering_voor(uuid, text, int, boolean, text, timestamptz) from public, anon, authenticated;
revoke all on function public.fotos_herinnering() from public, anon, authenticated;
revoke all on function public.fotos_weg() from public, anon, authenticated;
revoke all on function public.verhalen_fotos_mee() from public, anon, authenticated;
revoke all on function public.herinneringen_lijst() from public, anon, authenticated;
revoke all on function public.bewerk_fotos(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.herinneringen_te_beoordelen() from public, anon, authenticated;
grant execute on function public.herinneringen_lijst() to authenticated;
grant execute on function public.bewerk_fotos(uuid, jsonb) to authenticated;
grant execute on function public.herinneringen_te_beoordelen() to authenticated;

-- ---------------------------------------------------------------- Iedereen (5 December 2026)

-- Beheer > Iedereen: everyone we want to reach in one list, built on the site from the
-- registrations, the Speurtocht persons (with their addresses, see speur_beheer) and the contact
-- log below. Comité only. Tables: gezocht_adressen and contactmomenten (Speurtocht section).

-- An address as compared: lower case, without a +tag (name+123@x.nl reaches name@x.nl).
create or replace function public.adres_norm(adres text)
returns text
language sql immutable
as $$ select regexp_replace(lower(trim(adres)), '\+[^@]*@', '@'); $$;

-- A person's status follows the log and the addresses: 'gezocht' becomes 'comite' once mailed to an
-- address that did not bounce, or once the comité itself passed the link on (soort link, no via);
-- 'comite' goes back to 'gezocht' when neither is left (participants may then help again). A link
-- passed on by someone else is not contact. onbereikbaar and nee stay as the comité set them.
create or replace function public.iedereen_status(persoon uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  bereik boolean := (exists (select 1 from gezocht_adressen a where a.gezocht = persoon and a.terug_op is null)
                     and exists (select 1 from contactmomenten m where m.gezocht = persoon and m.soort <> 'link'))
                    or exists (select 1 from contactmomenten m where m.gezocht = persoon and m.soort = 'link' and m.via is null);
begin
  update gezochten p set status = case when bereik then 'comite' else 'gezocht' end
    where p.id = persoon and p.status in ('gezocht', 'comite') and p.status <> case when bereik then 'comite' else 'gezocht' end;
end;
$$;

-- Comité: the contact log. Persons as 'p:<id>', registrations by their id (as in inschrijvingen()).
create or replace function public.iedereen()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  return jsonb_build_object('momenten', coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'wie', case when m.gezocht is not null then 'p:' || m.gezocht else m.deelnemer::text end,
      'soort', m.soort, 'op', m.op, 'batch', m.batch, 'door', m.door, 'via', m.via, 'aangemaakt', m.aangemaakt
    ) order by m.op, m.aangemaakt) from contactmomenten m), '[]'::jsonb),
    'notities', coalesce((select jsonb_object_agg(n.deelnemer, n.notitie) from deelnemer_notities n), '{}'::jsonb),
    'gebeurtenissen', coalesce((select jsonb_agg(jsonb_build_object(
      'wie', case when e.gezocht is not null then 'p:' || e.gezocht else e.deelnemer::text end,
      'wat', e.wat, 'waarde', e.waarde, 'door', e.door, 'op', e.op
    ) order by e.op) from gebeurtenissen e), '[]'::jsonb));
end;
$$;

-- Comité: log a contact moment for everyone in lijst (["p:<id>", "<registration id>", …]). Who
-- already has this kind on that day is skipped. Returns the batch (for undoing it).
create or replace function public.contact_markeer(lijst jsonb, soort text, op date)
returns uuid
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare
  b uuid := gen_random_uuid();
  w text;
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if jsonb_typeof(lijst) <> 'array' or jsonb_array_length(lijst) > 2000 then raise exception 'lijst' using errcode = '22023'; end if;
  if soort not in ('uitnodiging', 'herinnering', 'betaal', 'foto', 'anders') or op is null then raise exception 'soort' using errcode = '22023'; end if;
  for w in select jsonb_array_elements_text(lijst) loop
    if w like 'p:%' then
      insert into contactmomenten (gezocht, soort, op, batch, door)
        select p.id, soort, op, b, mijn_naam() from gezochten p where p.id::text = substr(w, 3) on conflict do nothing;
      perform iedereen_status(p.id) from gezochten p where p.id::text = substr(w, 3);
    else
      insert into contactmomenten (deelnemer, soort, op, batch, door)
        select d.id, soort, op, b, mijn_naam() from deelnemers d where d.id::text = w on conflict do nothing;
    end if;
  end loop;
  return b;
end;
$$;

-- Comité: undo a batch, or remove one moment (moment); statuses follow.
create or replace function public.contact_weg(batch uuid default null, moment uuid default null)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare g uuid;
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  for g in delete from contactmomenten m where (batch is not null and m.batch = batch) or (moment is not null and m.id = moment)
           returning m.gezocht loop
    if g is not null then perform iedereen_status(g); end if;
  end loop;
end;
$$;

-- Comité: a person's address. actie: toevoegen, weg, terug (the mail came back), niet_terug.
create or replace function public.adres_zet(persoon uuid, adres text, actie text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare a text := lower(trim(adres));
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if actie = 'toevoegen' then
    if a !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(a) > 200 then raise exception 'adres' using errcode = '22023'; end if;
    if not exists (select 1 from gezochten p where p.id = persoon) then raise exception 'weg' using errcode = 'P0002'; end if;
    insert into gezocht_adressen (gezocht, adres) values (persoon, a) on conflict do nothing;
  elsif actie = 'weg' then
    delete from gezocht_adressen x where x.gezocht = persoon and x.adres = a;
  elsif actie in ('terug', 'niet_terug') then
    update gezocht_adressen x set terug_op = case when actie = 'terug' then current_date end where x.gezocht = persoon and x.adres = a;
  else
    raise exception 'actie' using errcode = '22023';
  end if;
  perform iedereen_status(persoon);
end;
$$;

-- Someone signs up with an address from the list and the same first and last name: the person is
-- linked to the registration right away (circles and contact log move along). Only the address
-- matching is not enough (often a parent's address): that is for the comité (Beheer > Iedereen).
create or replace function public.iedereen_koppel_nieuw()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare g uuid;
begin
  select p.id into g from gezochten p
    where lower(trim(p.voornaam)) = lower(trim(new.voornaam)) and lower(trim(p.achternaam)) = lower(trim(new.achternaam))
      and exists (select 1 from gezocht_adressen a where a.gezocht = p.id and adres_norm(a.adres) = adres_norm(new.email))
    limit 1;
  if g is not null then
    begin perform speur_koppel_intern(g, new.id);
    exception when others then null;   -- never let this stop a registration; the comité can still link
    end;
  end if;
  return null;
end;
$$;
drop trigger if exists deelnemers_iedereen on public.deelnemers;
create trigger deelnemers_iedereen after insert on public.deelnemers
  for each row execute function public.iedereen_koppel_nieuw();

revoke all on function public.iedereen_status(uuid) from public, anon, authenticated;
revoke all on function public.iedereen_koppel_nieuw() from public, anon, authenticated;
revoke all on function public.iedereen() from public, anon, authenticated;
revoke all on function public.contact_markeer(jsonb, text, date) from public, anon, authenticated;
revoke all on function public.contact_weg(uuid, uuid) from public, anon, authenticated;
revoke all on function public.adres_zet(uuid, text, text) from public, anon, authenticated;
revoke all on function public.speur_link_comite(uuid, text, date) from public, anon, authenticated;
grant execute on function public.iedereen() to authenticated;
grant execute on function public.contact_markeer(jsonb, text, date) to authenticated;
grant execute on function public.contact_weg(uuid, uuid) to authenticated;
grant execute on function public.adres_zet(uuid, text, text) to authenticated;
grant execute on function public.speur_link_comite(uuid, text, date) to authenticated;

-- Automatic log (6 December 2026): what the site sees happen, next to the contact log on the
-- person card in Iedereen (comité only, through iedereen()). wat: ingeschreven (waarde = first
-- choice), erbij (waarde = ja/misschien/nee), betaald, niet_betaald, geparkeerd, vrijgegeven,
-- gekoppeld (to someone on the list), genoemd (on a group photo; waarde = its title), uitgeschreven,
-- comite / comite_weg (waarde = rol), spel / spel_weg (spelbeheerder).
-- door: who did it (a first name); null = the person themselves. Never counts as mailed.
-- Added to the list and bounces come from gezochten and gezocht_adressen themselves.
create table if not exists public.gebeurtenissen (
  id        uuid primary key default gen_random_uuid(),
  gezocht   uuid references public.gezochten (id) on delete cascade,
  deelnemer uuid references public.deelnemers (id) on delete cascade,
  wat       text not null check (wat in ('ingeschreven', 'erbij', 'betaald', 'niet_betaald', 'geparkeerd', 'vrijgegeven', 'gekoppeld', 'genoemd', 'uitgeschreven')),
  waarde    text check (char_length(waarde) <= 200),
  door      text check (char_length(door) <= 200),
  op        timestamptz not null default clock_timestamp(),
  check (num_nonnulls(gezocht, deelnemer) = 1)
);
-- comite / comite_weg (waarde = rol) and spel / spel_weg added 6 December 2026.
alter table public.gebeurtenissen drop constraint if exists gebeurtenissen_wat_check;
alter table public.gebeurtenissen add constraint gebeurtenissen_wat_check check (wat in ('ingeschreven', 'erbij', 'betaald', 'niet_betaald',
  'geparkeerd', 'vrijgegeven', 'gekoppeld', 'genoemd', 'uitgeschreven', 'comite', 'comite_weg', 'spel', 'spel_weg'));
create index if not exists gebeurtenissen_wie on public.gebeurtenissen (coalesce(gezocht, deelnemer));
alter table public.gebeurtenissen enable row level security;

-- Who did it: null when it is the person themselves (or nobody is logged in).
create or replace function public.gebeurtenis_door(wie uuid)
returns text
language sql stable security definer set search_path = public
as $$ select case when auth.uid() is null or auth.uid() = wie then null else mijn_naam() end; $$;

-- Named "deelnemers_gebeurtenis" so it fires before deelnemers_iedereen (alphabetical): signing up
-- comes before being linked to the list.
create or replace function public.deelnemers_gebeurtenis()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into gebeurtenissen (deelnemer, wat, waarde) values (new.id, 'ingeschreven', new.erbij);
  else
    if new.erbij is distinct from old.erbij then
      insert into gebeurtenissen (deelnemer, wat, waarde, door) values (new.id, 'erbij', new.erbij, gebeurtenis_door(new.id));
    end if;
    if new.betaald_op is distinct from old.betaald_op then
      insert into gebeurtenissen (deelnemer, wat, door) values (new.id, case when new.betaald_op is null then 'niet_betaald' else 'betaald' end, gebeurtenis_door(new.id));
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists deelnemers_gebeurtenis on public.deelnemers;
create trigger deelnemers_gebeurtenis after insert or update on public.deelnemers
  for each row execute function public.deelnemers_gebeurtenis();

-- Parked and released. When the registration itself is deleted, nothing is logged (it is gone).
create or replace function public.geparkeerd_gebeurtenis()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into gebeurtenissen (deelnemer, wat, waarde, door) values (new.deelnemer, 'geparkeerd', new.reden, new.door);
  elsif exists (select 1 from deelnemers d where d.id = old.deelnemer) then
    insert into gebeurtenissen (deelnemer, wat, door) values (old.deelnemer, 'vrijgegeven', gebeurtenis_door(old.deelnemer));
  end if;
  return null;
end;
$$;
drop trigger if exists geparkeerd_gebeurtenis on public.geparkeerd;
create trigger geparkeerd_gebeurtenis after insert or delete on public.geparkeerd
  for each row execute function public.geparkeerd_gebeurtenis();

-- Named on a group photo (a new name on a circle). Linking and merging move names around; they set
-- reunie.stil, so that logs nothing.
create or replace function public.cirkels_gebeurtenis()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.gezocht is null and new.deelnemer is null then return null; end if;
  if current_setting('reunie.stil', true) = '1' then return null; end if;
  if tg_op = 'UPDATE' and new.gezocht is not distinct from old.gezocht and new.deelnemer is not distinct from old.deelnemer then return null; end if;
  insert into gebeurtenissen (gezocht, deelnemer, wat, waarde, door)
    values (new.gezocht, new.deelnemer, 'genoemd',
            (select coalesce(nullif(o.titel, ''), 'Groepsfoto') from dossiers o where o.id = new.dossier),
            coalesce((select nullif(trim(d.voornaam), '') from deelnemers d where d.id = new.genoemd_door), mijn_naam()));
  return null;
end;
$$;
drop trigger if exists cirkels_gebeurtenis on public.cirkels;
create trigger cirkels_gebeurtenis after insert or update of gezocht, deelnemer on public.cirkels
  for each row execute function public.cirkels_gebeurtenis();

-- What happened before 6 December 2026, as far as the site knows (once; no-op afterwards).
-- The first choice only when it never changed; of later changes only the last one is known.
insert into public.gebeurtenissen (deelnemer, wat, waarde, op)
  select d.id, 'ingeschreven', case when d.erbij_sinds = d.sinds then d.erbij end, d.aangemaakt from public.deelnemers d
  where not exists (select 1 from public.gebeurtenissen e where e.deelnemer = d.id and e.wat = 'ingeschreven');
insert into public.gebeurtenissen (deelnemer, wat, waarde, op)
  select d.id, 'erbij', d.erbij, d.erbij_sinds + time '12:00' from public.deelnemers d
  where d.erbij_sinds > d.sinds and not exists (select 1 from public.gebeurtenissen e where e.deelnemer = d.id and e.wat = 'erbij');
insert into public.gebeurtenissen (deelnemer, wat, op)
  select d.id, 'betaald', d.betaald_op + time '12:00' from public.deelnemers d
  where d.betaald_op is not null and not exists (select 1 from public.gebeurtenissen e where e.deelnemer = d.id and e.wat = 'betaald');
insert into public.gebeurtenissen (deelnemer, wat, waarde, door, op)
  select g.deelnemer, 'geparkeerd', g.reden, g.door, g.op + time '12:00' from public.geparkeerd g
  where not exists (select 1 from public.gebeurtenissen e where e.deelnemer = g.deelnemer and e.wat = 'geparkeerd');

-- Added to or removed from the comité or the spelbeheerders (6 December 2026). Both lists go by
-- e-mail address: only logged for someone who is registered with that address at that moment.
create or replace function public.rollen_gebeurtenis()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  adres text := lower(case when tg_op = 'DELETE' then old.email else new.email end);
  wat   text;
  rol   text;
begin
  if tg_table_name = 'beheerders' then
    if tg_op = 'UPDATE' and new.rol is not distinct from old.rol then return null; end if;
    wat := case when tg_op = 'DELETE' then 'comite_weg' else 'comite' end;
    rol := case when tg_op = 'DELETE' then old.rol else new.rol end;
  else
    wat := case when tg_op = 'DELETE' then 'spel_weg' else 'spel' end;
  end if;
  insert into gebeurtenissen (deelnemer, wat, waarde, door)
    select d.id, wat, rol, coalesce(mijn_naam(), 'via de SQL-editor') from deelnemers d where lower(d.email) = adres;
  return null;
end;
$$;
drop trigger if exists beheerders_gebeurtenis on public.beheerders;
create trigger beheerders_gebeurtenis after insert or update of rol or delete on public.beheerders
  for each row execute function public.rollen_gebeurtenis();
drop trigger if exists spelbeheerders_gebeurtenis on public.spelbeheerders;
create trigger spelbeheerders_gebeurtenis after insert or delete on public.spelbeheerders
  for each row execute function public.rollen_gebeurtenis();
-- Who is on the comité or a spelbeheerder now, from the day they were added (once).
insert into public.gebeurtenissen (deelnemer, wat, waarde, door, op)
  select d.id, 'comite', b.rol, b.toegevoegd_door, greatest(b.toegevoegd_op + time '12:00', d.aangemaakt) from public.beheerders b
  join public.deelnemers d on lower(d.email) = lower(b.email)
  where not exists (select 1 from public.gebeurtenissen e where e.deelnemer = d.id and e.wat in ('comite', 'comite_weg'));
insert into public.gebeurtenissen (deelnemer, wat, door, op)
  select d.id, 'spel', s.toegevoegd_door, greatest(s.toegevoegd_op + time '12:00', d.aangemaakt) from public.spelbeheerders s
  join public.deelnemers d on lower(d.email) = s.email
  where not exists (select 1 from public.gebeurtenissen e where e.deelnemer = d.id and e.wat in ('spel', 'spel_weg'));

-- Comité only: a note on a registration (6 December 2026), like the note on a person on the list.
-- Goes with the registration. Through iedereen() and deelnemer_notitie().
create table if not exists public.deelnemer_notities (
  deelnemer  uuid primary key references public.deelnemers (id) on delete cascade,
  notitie    text not null check (char_length(notitie) between 1 and 2000),
  door       text,
  bijgewerkt timestamptz not null default now()
);
alter table public.deelnemer_notities enable row level security;

-- Comité: set or clear (empty) the note on a registration.
create or replace function public.deelnemer_notitie(deelnemer uuid, notitie text)
returns void
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_variable
declare t text := left(trim(coalesce(notitie, '')), 2000);
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  if t = '' then delete from deelnemer_notities n where n.deelnemer = deelnemer; return; end if;
  insert into deelnemer_notities (deelnemer, notitie, door) select d.id, t, mijn_naam() from deelnemers d where d.id = deelnemer
    on conflict on constraint deelnemer_notities_pkey do update set notitie = excluded.notitie, door = excluded.door, bijgewerkt = now();
end;
$$;
revoke all on function public.deelnemer_notitie(uuid, text) from public, anon, authenticated;
grant execute on function public.deelnemer_notitie(uuid, text) to authenticated;

revoke all on function public.gebeurtenis_door(uuid) from public, anon, authenticated;
revoke all on function public.deelnemers_gebeurtenis() from public, anon, authenticated;
revoke all on function public.geparkeerd_gebeurtenis() from public, anon, authenticated;
revoke all on function public.cirkels_gebeurtenis() from public, anon, authenticated;
revoke all on function public.rollen_gebeurtenis() from public, anon, authenticated;

-- Comité members: hoofdbeheerders add ordinary beheerders on the site (Beheer > Comité).
-- Hoofdbeheerders are set here only:
-- insert into public.beheerders (email, rol) values ('naam@example.com', 'hoofdbeheerder')
--   on conflict (email) do update set rol = 'hoofdbeheerder';
-- Removing one: delete from public.beheerders where email = 'naam@example.com';

-- ---------------------------------------------------------------- dagmail (December 2026)

-- Daily update by mail for comité members who switch it on at Beheer > Comité (beheerders.dagmail).
-- A GitHub Action (.github/workflows/dagmail.yml, script _tools/dagmail.py) asks dagmail() at
-- 6:00 Dutch time and mails through Resend only those with something new since their last mail;
-- what is still open comes along. It is called with the public key plus a secret key (GitHub
-- secret DAGMAIL_SLEUTEL); only its SHA-256 hash is stored here. Set or change it in the SQL editor:
--   delete from public.dagmail_sleutel;
--   insert into public.dagmail_sleutel (hash) values (encode(sha256(convert_to('<sleutel>', 'UTF8')), 'hex'));
create table if not exists public.dagmail_sleutel (
  hash text primary key
);
alter table public.dagmail_sleutel enable row level security;
revoke all on table public.dagmail_sleutel from anon, authenticated;

create or replace function public.dagmail_sleutel_ok(sleutel text)
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(char_length(sleutel) >= 32, false)
         and exists (select 1 from dagmail_sleutel where hash = encode(sha256(convert_to(sleutel, 'UTF8')), 'hex')); $$;

-- A comité member switches their own daily update on or off. Switching on starts from a day ago.
create or replace function public.zet_dagmail(aan boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_beheerder() then raise exception 'alleen voor het comite' using errcode = '42501'; end if;
  update beheerders b set dagmail = coalesce(aan, false),
         dagmail_laatst = case when aan and not b.dagmail then now() - interval '1 day' else b.dagmail_laatst end
   where lower(b.email) = lower(auth.jwt() ->> 'email');
end;
$$;

-- Full name as the comité sees it: Sanne “Snoes” Jansen.
create or replace function public.dagmail_naam(d deelnemers)
returns text
language sql stable set search_path = public
as $$ select trim(d.voornaam || case when d.bijnaam <> '' then ' “' || d.bijnaam || '”' else '' end || ' ' || d.achternaam); $$;

-- For the Action: everyone with the daily update switched on, with what is new since their last
-- mail (at most 7 days back) and what is still open. Returns {nu, aan: [...]}; the script decides
-- whether there is anything new and then calls dagmail_verstuurd(…, nu).
create or replace function public.dagmail(sleutel text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  nu  timestamptz := now();
  b   beheerders;
  ik  uuid;
  s   timestamptz;
  spel boolean;
  uit jsonb := '[]'::jsonb;
  open_beoordelen jsonb;
  open_beslis jsonb;
  open_betalen jsonb;
  open_speur jsonb;
begin
  if not dagmail_sleutel_ok(sleutel) then raise exception 'sleutel' using errcode = '42501'; end if;

  -- Open for everyone: the same for each member.
  open_beoordelen := jsonb_build_object(
    'herinneringen', (select count(*)::int from verhalen where status in ('nieuw', 'gemeld')),
    'fotos', (select count(*)::int from fotos f join verhalen v on v.id = f.verhaal
              where f.status = 'gemeld' or (f.status = 'nieuw' and v.status = 'geplaatst')),
    'profielfotos', (select count(*)::int from profielfotos where status = 'gemeld'),
    'berichten', (select count(*)::int from reacties where status = 'gemeld'));
  -- A registration whose address belongs to someone on the list (Iedereen > Om te beslissen;
  -- names that only look alike are left to the page).
  open_beslis := coalesce((select jsonb_agg(distinct dagmail_naam(d)) from deelnemers d
    join gezocht_adressen a on adres_norm(a.adres) = adres_norm(d.email)
    where not exists (select 1 from speur_nee n where n.a = least(a.gezocht, d.id) and n.b = greatest(a.gezocht, d.id))), '[]'::jsonb);
  open_betalen := coalesce((select jsonb_agg(dagmail_naam(d) order by d.voornaam, d.achternaam) from deelnemers d
    where d.erbij = 'ja' and d.betaald_op is null and d.erbij_sinds <= current_date - 7
      and not exists (select 1 from geparkeerd g where g.deelnemer = d.id)), '[]'::jsonb);
  open_speur := jsonb_build_object(
    'meldingen', (select count(*)::int from cirkels where gemeld),
    'voorstellen', (select count(*)::int from voorstellen),
    'fotos', (select count(*)::int from fotos where speur = 'voorgesteld' and status = 'geplaatst'));

  for b in select * from beheerders where dagmail order by email loop
    ik := (select id from auth.users u where lower(u.email) = lower(b.email) limit 1);
    s := greatest(coalesce(b.dagmail_laatst, nu - interval '1 day'), nu - interval '7 days');
    spel := b.rol = 'hoofdbeheerder' or exists (select 1 from spelbeheerders p where p.email = lower(b.email));
    uit := uit || jsonb_build_object(
      'email', b.email,
      'voornaam', (select nullif(trim(d.voornaam), '') from deelnemers d where lower(d.email) = lower(b.email) limit 1),
      'sinds', s,
      'inschrijvingen', coalesce((select jsonb_agg(jsonb_build_object(
          'naam', dagmail_naam(d),
          'takken', (select string_agg(distinct case when t ->> 'rol' = 'leiding' then 'leiding ' else '' end || (t ->> 'speltak'), ', ')
                     from jsonb_array_elements(d.takken) t),
          'erbij', d.erbij,
          'op_lijst', exists (select 1 from gezocht_adressen a where adres_norm(a.adres) = adres_norm(d.email)
                       and not exists (select 1 from speur_nee n where n.a = least(a.gezocht, d.id) and n.b = greatest(a.gezocht, d.id))),
          'geparkeerd', exists (select 1 from geparkeerd g where g.deelnemer = d.id)
        ) order by d.aangemaakt) from deelnemers d where d.aangemaakt > s), '[]'::jsonb),
      -- Changed by the participant themselves (door null); the latest change per person.
      'erbij', coalesce((select jsonb_agg(jsonb_build_object('naam', x.naam, 'erbij', x.waarde, 'betaald', x.betaald) order by x.naam)
          from (select distinct on (e.deelnemer) dagmail_naam(d) as naam, e.waarde, d.betaald_op is not null as betaald
                from gebeurtenissen e join deelnemers d on d.id = e.deelnemer
                where e.wat = 'erbij' and e.door is null and e.op > s and d.aangemaakt <= s
                order by e.deelnemer, e.op desc) x), '[]'::jsonb),
      'uitgeschreven', coalesce((select jsonb_agg(trim(g.voornaam || ' ' || g.achternaam) order by e.op)
          from gebeurtenissen e join gezochten g on g.id = e.gezocht where e.wat = 'uitgeschreven' and e.op > s), '[]'::jsonb),
      -- Conversations with a new message from someone else (or started by someone else).
      'overleg', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'titel', g.titel, 'status', g.status,
            'nieuw', g.aangemaakt > s and g.auteur is distinct from ik,
            'berichten', (select count(*)::int from berichten m where m.gesprek = g.id and not m.systeem
                          and m.auteur is distinct from ik and m.aangemaakt > s),
            'namen', (select coalesce(jsonb_agg(distinct m.auteur_naam), '[]'::jsonb) from berichten m where m.gesprek = g.id
                      and not m.systeem and m.auteur is distinct from ik and m.aangemaakt > s and m.auteur_naam is not null))
          order by g.titel)
          from gesprekken g
          where (g.aangemaakt > s and g.auteur is distinct from ik)
             or exists (select 1 from berichten m where m.gesprek = g.id and not m.systeem
                        and m.auteur is distinct from ik and m.aangemaakt > s)), '[]'::jsonb),
      'beoordelen_nieuw', jsonb_build_object(
          'herinneringen', (select count(*)::int from verhalen where status in ('nieuw', 'gemeld') and bijgewerkt > s),
          'fotos', (select count(*)::int from fotos f join verhalen v on v.id = f.verhaal
                    where (f.status = 'gemeld' or (f.status = 'nieuw' and v.status = 'geplaatst')) and f.bijgewerkt > s),
          'profielfotos', (select count(*)::int from profielfotos where status = 'gemeld' and bijgewerkt > s),
          'berichten', (select count(*)::int from reacties where status = 'gemeld' and bijgewerkt > s)),
      'beoordelen', open_beoordelen,
      'beslis', open_beslis,
      'betalen', open_betalen,
      'speur_nieuw', case when spel then jsonb_build_object(
          'meldingen', (select count(*)::int from cirkels where gemeld and gemeld_op > s),
          'voorstellen', (select count(*)::int from voorstellen where aangemaakt > s),
          'fotos', (select count(*)::int from fotos where speur = 'voorgesteld' and status = 'geplaatst' and bijgewerkt > s)) end,
      'speur', case when spel then open_speur end,
      -- Photos in messages are visible without review: the comité hears of them (makes a mail).
      'reactiefotos', (select count(*)::int from reacties where status = 'zichtbaar' and beeld is not null and aangemaakt > s),
      -- Only information: does not make a mail by itself.
      'kampvuur', jsonb_build_object(
          'herinneringen', (select count(*)::int from verhalen where status = 'geplaatst' and aangemaakt > s),
          'berichten', (select count(*)::int from reacties where status = 'zichtbaar' and aangemaakt > s))
    );
  end loop;
  -- Brievenbus: answers of the comité a participant has not read on the site yet, one mail per
  -- person (last 7 days). The script then calls dagmail_antwoorden_gemaild(…, ids).
  -- (Alias m, not b: b is the loop variable above, and plpgsql would read b.gesprek as its field.)
  return jsonb_build_object('nu', nu, 'aan', uit, 'antwoorden', coalesce((
    select jsonb_agg(jsonb_build_object('email', d.email, 'voornaam', nullif(trim(d.voornaam), ''), 'ids', x.ids, 'berichten', x.berichten))
    from (select g.ref, jsonb_agg(m.id order by m.aangemaakt) as ids,
                 jsonb_agg(jsonb_build_object('tekst', m.tekst, 'wie', m.auteur_naam) order by m.aangemaakt) as berichten
          from berichten m join gesprekken g on g.id = m.gesprek
          where g.soort = 'brief' and m.aan_deelnemer and m.gemaild is null and m.aangemaakt > nu - interval '7 days'
            and m.aangemaakt > coalesce(g.deelnemer_gezien, '-infinity'::timestamptz)
          group by g.ref) x
    join deelnemers d on d.id::text = x.ref), '[]'::jsonb));
end;
$$;

-- For the Action: these answers went out by mail.
create or replace function public.dagmail_antwoorden_gemaild(sleutel text, ids uuid[])
returns int
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if not dagmail_sleutel_ok(sleutel) then raise exception 'sleutel' using errcode = '42501'; end if;
  update berichten set gemaild = now() where id = any (ids) and aan_deelnemer and gemaild is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- For the Action: these members got their mail (or had nothing new) up to tot.
create or replace function public.dagmail_verstuurd(sleutel text, adressen text[], tot timestamptz)
returns int
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if not dagmail_sleutel_ok(sleutel) then raise exception 'sleutel' using errcode = '42501'; end if;
  update beheerders set dagmail_laatst = least(tot, now())
   where dagmail and lower(email) = any (select lower(unnest(adressen)));
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.dagmail_sleutel_ok(text) from public, anon, authenticated;
revoke all on function public.dagmail_naam(deelnemers) from public, anon, authenticated;
revoke all on function public.zet_dagmail(boolean) from public, anon, authenticated;
revoke all on function public.dagmail(text) from public, anon, authenticated;
revoke all on function public.dagmail_verstuurd(text, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.zet_dagmail(boolean) to authenticated;
grant execute on function public.dagmail(text) to anon;
grant execute on function public.dagmail_verstuurd(text, text[], timestamptz) to anon;
revoke all on function public.dagmail_antwoorden_gemaild(text, uuid[]) from public, anon, authenticated;
grant execute on function public.dagmail_antwoorden_gemaild(text, uuid[]) to anon;

-- ---------------------------------------------------------------- insignes (badges on the card)
-- Badges for taking part: thresholds, never a ranking. How far someone is, per badge:
--   { "foto": {"n": 3, "doel": 5, "meer": 15}, "verhaal": {...}, "speur": {...}, "vuur": {...}, "vogel": {...} }
-- meer = the higher level (badge foto2 instead of foto), if there is one.
-- Only placed herinneringen shared with a name count, so a badge never gives away who shared
-- something anonymously. The album of the comité (speurtocht/...) does not count.
-- speur: faces this person named, on visible group photos. vuur: messages and reactions, not
-- those on your own herinnering shared without a name. vogel: registered before 1 December 2026.
create or replace function public.insigne_stand(wie uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'foto', jsonb_build_object('doel', 5, 'meer', 15, 'n', (select count(*) from fotos f join verhalen v on v.id = f.verhaal
        where f.auteur = wie and f.status = 'geplaatst' and v.status = 'geplaatst' and v.toon_naam and f.pad not like 'speurtocht/%')),
    'verhaal', jsonb_build_object('doel', 1, 'meer', 5, 'n', (select count(*) from verhalen v
        where v.auteur = wie and v.status = 'geplaatst' and v.toon_naam and trim(v.tekst) <> ''
          and not exists (select 1 from fotos f where f.verhaal = v.id and f.pad like 'speurtocht/%'))),
    'speur', jsonb_build_object('doel', 5, 'meer', 25, 'n', (select count(*) from cirkels c
        where c.genoemd_door = wie and (c.gezocht is not null or c.deelnemer is not null) and not c.gemeld
          and dossier_zichtbaar(c.dossier))),
    'vuur', jsonb_build_object('doel', 10, 'n', (select count(*) from reacties r
        where r.auteur = wie and r.status = 'zichtbaar'
          and not exists (select 1 from verhalen v where v.id = r.verhaal and v.auteur = wie and not v.toon_naam))),
    'vogel', jsonb_build_object('doel', 1, 'n', (select count(*) from deelnemers d
        where d.id = wie and d.sinds < date '2026-12-01')));
$$;

-- The badges someone has, e.g. {foto2,speur}.
create or replace function public.insignes_van(wie uuid)
returns text[]
language sql stable security definer set search_path = public
as $$ select coalesce(array_agg(s.key || case when (s.value ->> 'n')::int >= (s.value ->> 'meer')::int then '2' else '' end order by s.key), '{}') from jsonb_each(insigne_stand(wie)) s
        where (s.value ->> 'n')::int >= (s.value ->> 'doel')::int; $$;

-- Your own progress, for Mijn inschrijving.
create or replace function public.mijn_insignes()
returns jsonb
language sql stable security definer set search_path = public
as $$ select insigne_stand(auth.uid()); $$;

revoke all on function public.insigne_stand(uuid) from public, anon, authenticated;
revoke all on function public.insignes_van(uuid) from public, anon, authenticated;
revoke all on function public.mijn_insignes() from public, anon, authenticated;
grant execute on function public.mijn_insignes() to authenticated;
