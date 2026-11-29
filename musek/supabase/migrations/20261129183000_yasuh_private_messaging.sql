-- YASUH private messaging foundation.
-- Applied to staging project lfzavokylnznhhestsuh only.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.artist_follows (
  id uuid primary key default gen_random_uuid(),
  fan_id uuid not null references auth.users(id) on delete cascade,
  artist_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint artist_follows_not_self check (fan_id <> artist_id),
  constraint artist_follows_unique unique (fan_id, artist_id)
);
create index if not exists artist_follows_artist_idx on public.artist_follows(artist_id, created_at desc);
alter table public.artist_follows enable row level security;
drop policy if exists "Users can view their own artist follows" on public.artist_follows;
create policy "Users can view their own artist follows" on public.artist_follows
  for select to authenticated using ((select auth.uid()) = fan_id or (select auth.uid()) = artist_id);
grant select on public.artist_follows to authenticated;

create or replace function public.follow_artist(p_artist_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_artist_id is null or p_artist_id = v_user then raise exception 'Invalid artist'; end if;
  if not exists (select 1 from public.user_profiles where id = v_user and account_type = 'fan') then
    raise exception 'Only Fan accounts can follow artists';
  end if;
  if not exists (select 1 from public.user_profiles where id = p_artist_id and account_type = 'artist') then
    raise exception 'Artist account not found';
  end if;
  insert into public.artist_follows(fan_id, artist_id) values (v_user, p_artist_id)
  on conflict (fan_id, artist_id) do nothing;
end;
$$;
create or replace function public.unfollow_artist(p_artist_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  delete from public.artist_follows where fan_id = auth.uid() and artist_id = p_artist_id;
end;
$$;
revoke all on function public.follow_artist(uuid) from public, anon;
revoke all on function public.unfollow_artist(uuid) from public, anon;
grant execute on function public.follow_artist(uuid) to authenticated;
grant execute on function public.unfollow_artist(uuid) to authenticated;

-- Public artist follower totals are exposed only to authenticated users.
-- SECURITY DEFINER is required because follower rows are private to their participants.
create or replace function public.get_artist_follower_count(p_artist_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $
  select count(*) from public.artist_follows where artist_id = p_artist_id;
$;
revoke all on function public.get_artist_follower_count(uuid) from public, anon;
grant execute on function public.get_artist_follower_count(uuid) to authenticated;

create table if not exists public.dm_conversations (
  id uuid primary key default gen_random_uuid(),
  conversation_type text not null check (conversation_type in ('direct','group')),
  title text,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  constraint dm_group_title_check check (
    (conversation_type = 'direct' and title is null) or
    (conversation_type = 'group' and title is not null and char_length(btrim(title)) between 1 and 80)
  )
);
create index if not exists dm_conversations_last_message_idx on public.dm_conversations(last_message_at desc);
create table if not exists public.dm_conversation_members (
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('owner','member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (conversation_id, user_id)
);
create index if not exists dm_members_user_idx on public.dm_conversation_members(user_id, conversation_id) where left_at is null;
create table if not exists public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists dm_messages_conversation_created_idx on public.dm_messages(conversation_id, created_at desc);
create table if not exists public.dm_user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint dm_block_not_self check (blocker_id <> blocked_id)
);
alter table public.dm_user_blocks enable row level security;
drop policy if exists "Users manage their own message blocks" on public.dm_user_blocks;
create policy "Users manage their own message blocks" on public.dm_user_blocks
  for all to authenticated using ((select auth.uid()) = blocker_id)
  with check ((select auth.uid()) = blocker_id);
grant select, insert, delete on public.dm_user_blocks to authenticated;
create table if not exists public.dm_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.dm_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 80),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now(),
  constraint dm_report_not_self check (reporter_id <> reported_user_id)
);

create or replace function private.is_dm_member(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.dm_conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = auth.uid() and m.left_at is null
  );
$$;
create or replace function private.can_send_dm(p_conversation_id uuid, p_sender_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $
  select auth.uid() = p_sender_id
    and private.is_dm_member(p_conversation_id)
    and not exists (
      select 1
      from public.dm_conversations c
      join public.dm_conversation_members mine on mine.conversation_id = c.id
      join public.dm_conversation_members other
        on other.conversation_id = mine.conversation_id and other.user_id <> mine.user_id
      join public.dm_user_blocks b
        on (b.blocker_id = mine.user_id and b.blocked_id = other.user_id)
        or (b.blocker_id = other.user_id and b.blocked_id = mine.user_id)
      where c.id = p_conversation_id
        and c.conversation_type = 'direct'
        and mine.user_id = p_sender_id and mine.left_at is null
        and other.left_at is null
    );
$;
revoke all on function private.is_dm_member(uuid) from public, anon;
revoke all on function private.can_send_dm(uuid,uuid) from public, anon;
grant execute on function private.is_dm_member(uuid) to authenticated;
grant execute on function private.can_send_dm(uuid,uuid) to authenticated;

alter table public.dm_conversations enable row level security;
alter table public.dm_conversation_members enable row level security;
alter table public.dm_messages enable row level security;
alter table public.dm_message_reports enable row level security;
drop policy if exists "Members can read their conversations" on public.dm_conversations;
create policy "Members can read their conversations" on public.dm_conversations
  for select to authenticated using (private.is_dm_member(id));
drop policy if exists "Members can read conversation participants" on public.dm_conversation_members;
create policy "Members can read conversation participants" on public.dm_conversation_members
  for select to authenticated using (private.is_dm_member(conversation_id));
drop policy if exists "Members can update their own read receipt" on public.dm_conversation_members;
create policy "Members can update their own read receipt" on public.dm_conversation_members
  for update to authenticated using ((select auth.uid()) = user_id and left_at is null)
  with check ((select auth.uid()) = user_id and left_at is null);
drop policy if exists "Members can read messages in their conversations" on public.dm_messages;
create policy "Members can read messages in their conversations" on public.dm_messages
  for select to authenticated using (private.is_dm_member(conversation_id));
drop policy if exists "Members can send messages in their conversations" on public.dm_messages;
create policy "Members can send messages in their conversations" on public.dm_messages
  for insert to authenticated with check (private.can_send_dm(conversation_id, sender_id));
drop policy if exists "Users can report messages they can access" on public.dm_message_reports;
create policy "Users can report messages they can access" on public.dm_message_reports
  for insert to authenticated with check (
    reporter_id = (select auth.uid())
    and exists (
      select 1 from public.dm_messages m
      where m.id = message_id and m.sender_id = reported_user_id
        and m.sender_id <> (select auth.uid()) and private.is_dm_member(m.conversation_id)
    )
  );
drop policy if exists "Users can read their own message reports" on public.dm_message_reports;
create policy "Users can read their own message reports" on public.dm_message_reports
  for select to authenticated using (reporter_id = (select auth.uid()));
grant select on public.dm_conversations, public.dm_conversation_members, public.dm_messages to authenticated;
grant insert on public.dm_messages to authenticated;
grant update (last_read_at) on public.dm_conversation_members to authenticated;
grant insert, select on public.dm_message_reports to authenticated;

create or replace function public.create_direct_conversation(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_conversation uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_other_user_id is null or p_other_user_id = v_user then raise exception 'Choose another YASUH member'; end if;
  if not exists (select 1 from public.artist_follows where fan_id = v_user and artist_id = p_other_user_id) then
    raise exception 'You can start a private chat with artists you follow';
  end if;
  if exists (select 1 from public.dm_user_blocks b where
      (b.blocker_id = v_user and b.blocked_id = p_other_user_id)
      or (b.blocker_id = p_other_user_id and b.blocked_id = v_user)) then
    raise exception 'This conversation is unavailable';
  end if;
  select c.id into v_conversation from public.dm_conversations c
  where c.conversation_type = 'direct'
    and exists (select 1 from public.dm_conversation_members a where a.conversation_id=c.id and a.user_id=v_user and a.left_at is null)
    and exists (select 1 from public.dm_conversation_members b where b.conversation_id=c.id and b.user_id=p_other_user_id and b.left_at is null)
  limit 1;
  if v_conversation is not null then return v_conversation; end if;
  insert into public.dm_conversations(conversation_type, created_by) values ('direct', v_user) returning id into v_conversation;
  insert into public.dm_conversation_members(conversation_id,user_id,member_role) values
    (v_conversation,v_user,'owner'),(v_conversation,p_other_user_id,'member');
  return v_conversation;
end;
$$;
create or replace function public.create_group_conversation(p_title text, p_invited_user_ids uuid[])
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_conversation uuid; v_invite_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80 then raise exception 'Group name must be 1–80 characters'; end if;
  if p_invited_user_ids is null then raise exception 'Choose people to invite'; end if;
  select count(distinct x) into v_invite_count from unnest(p_invited_user_ids) x where x is not null and x <> v_user;
  if v_invite_count < 2 or v_invite_count > 19 then raise exception 'A group needs 2–19 invited people'; end if;
  if exists (
    select 1 from (select distinct x as uid from unnest(p_invited_user_ids) x where x is not null and x <> v_user) chosen
    where not exists (select 1 from public.artist_follows f where f.fan_id=v_user and f.artist_id=chosen.uid)
  ) then raise exception 'You can invite only artists you follow'; end if;
  if exists (
    select 1 from (select distinct x as uid from unnest(p_invited_user_ids) x where x is not null and x <> v_user) chosen
    join public.dm_user_blocks b on (b.blocker_id=v_user and b.blocked_id=chosen.uid) or (b.blocker_id=chosen.uid and b.blocked_id=v_user)
  ) then raise exception 'One or more selected members are unavailable'; end if;
  insert into public.dm_conversations(conversation_type,title,created_by) values ('group',btrim(p_title),v_user) returning id into v_conversation;
  insert into public.dm_conversation_members(conversation_id,user_id,member_role) values (v_conversation,v_user,'owner');
  insert into public.dm_conversation_members(conversation_id,user_id,member_role)
    select v_conversation, chosen.uid, 'member'
    from (select distinct x as uid from unnest(p_invited_user_ids) x where x is not null and x <> v_user) chosen;
  return v_conversation;
end;
$$;
revoke all on function public.create_direct_conversation(uuid) from public, anon;
revoke all on function public.create_group_conversation(text,uuid[]) from public, anon;
grant execute on function public.create_direct_conversation(uuid) to authenticated;
grant execute on function public.create_group_conversation(text,uuid[]) to authenticated;

create or replace function private.touch_dm_conversation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update public.dm_conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;
drop trigger if exists dm_message_touch_conversation on public.dm_messages;
create trigger dm_message_touch_conversation after insert on public.dm_messages
for each row execute function private.touch_dm_conversation();
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='dm_messages') then
    alter publication supabase_realtime add table public.dm_messages;
  end if;
end $$;
