-- ============================================================================
-- IUO ECE Academic Repository - Supabase PostgreSQL Schema & RLS Policies
-- Copy and run this entire script in your Supabase Dashboard -> SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. User Profiles (linked to auth.users via user_id)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role text not null default 'student' check (role in ('student', 'lecturer')),
  account_status text not null default 'approved' check (account_status in ('pending', 'approved', 'rejected')),
  identifier text not null default '',
  department text not null default 'Electrical & Computer Engineering',
  level integer check (level in (100, 200, 300, 400, 500)),
  assigned_courses text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_user_id on public.profiles(user_id);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own profile" on public.profiles;
create policy "Users can delete own profile"
  on public.profiles for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. ECE Courses Catalog
-- ----------------------------------------------------------------------------
create table if not exists public.courses (
  code text primary key,
  title text not null,
  level integer not null check (level in (100, 200, 300, 400, 500)),
  semester text not null check (semester in ('First', 'Second')),
  created_at timestamptz not null default now()
);

alter table public.courses enable row level security;

drop policy if exists "Authenticated users can read courses" on public.courses;
create policy "Authenticated users can read courses"
  on public.courses for select
  to authenticated
  using (true);

insert into public.courses (code, title, level, semester) values
  ('ECE 101', 'Introduction to Electrical & Computer Engineering', 100, 'First'),
  ('ECE 201', 'Circuit Theory I', 200, 'First'),
  ('ECE 204', 'Digital Logic Design', 200, 'Second'),
  ('ECE 301', 'Signals and Systems', 300, 'First'),
  ('ECE 305', 'Microprocessor Systems & Assembly', 300, 'Second'),
  ('ECE 401', 'Control Systems Engineering', 400, 'First'),
  ('ECE 404', 'Computer Architecture & Embedded Design', 400, 'Second'),
  ('ECE 501', 'Digital Signal Processing', 500, 'First'),
  ('ECE 503', 'Power Electronics & Drives', 500, 'Second')
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Repository Materials (Lecture Notes/Slides, Past Questions, Schemes, Results)
-- ----------------------------------------------------------------------------
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  course_code text not null,
  course_title text not null,
  level integer not null check (level in (100, 200, 300, 400, 500)),
  semester text not null check (semester in ('First', 'Second')),
  session text not null default '2025/2026',
  content_type text not null check (content_type in ('lecture_notes', 'past_questions', 'marking_schemes', 'results')),
  uploader_name text not null,
  approval_status text not null default 'approved' check (approval_status in ('pending', 'approved', 'rejected')),
  is_hidden boolean not null default false,
  file_name text not null,
  mime_type text not null,
  file_size_bytes bigint not null default 0,
  storage_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_materials_user_id on public.materials(user_id);
create index if not exists idx_materials_course_code on public.materials(course_code);
create index if not exists idx_materials_content_type on public.materials(content_type);
create index if not exists idx_materials_created_at on public.materials(created_at desc);

drop trigger if exists trg_materials_updated_at on public.materials;
create trigger trg_materials_updated_at
  before update on public.materials
  for each row
  execute function public.set_updated_at();

alter table public.materials enable row level security;

drop policy if exists "Users can view own materials or approved public study materials" on public.materials;
create policy "Users can view own materials or approved public study materials"
  on public.materials for select
  to authenticated
  using (
    auth.uid() = user_id
    or (
      is_hidden = false
      and approval_status = 'approved'
      and content_type in ('lecture_notes', 'past_questions')
    )
  );

drop policy if exists "Users can create own materials" on public.materials;
create policy "Users can create own materials"
  on public.materials for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own materials" on public.materials;
create policy "Users can update own materials"
  on public.materials for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own materials" on public.materials;
create policy "Users can delete own materials"
  on public.materials for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. Student Saved Materials ("Save to Dashboard" bookmarks)
-- ----------------------------------------------------------------------------
create table if not exists public.saved_materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, material_id)
);

create index if not exists idx_saved_materials_user_id on public.saved_materials(user_id);

alter table public.saved_materials enable row level security;

drop policy if exists "Users can view own saved materials" on public.saved_materials;
create policy "Users can view own saved materials"
  on public.saved_materials for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own saved materials" on public.saved_materials;
create policy "Users can insert own saved materials"
  on public.saved_materials for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own saved materials" on public.saved_materials;
create policy "Users can update own saved materials"
  on public.saved_materials for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own saved materials" on public.saved_materials;
create policy "Users can delete own saved materials"
  on public.saved_materials for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. Table & Schema Grants for Authenticated Users (required alongside RLS)
-- ----------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select on table public.courses to authenticated;
grant select, insert, update, delete on table public.materials to authenticated;
grant select, insert, update, delete on table public.saved_materials to authenticated;

grant usage on schema public to service_role;
grant all privileges on table public.profiles to service_role;
grant all privileges on table public.courses to service_role;
grant all privileges on table public.materials to service_role;
grant all privileges on table public.saved_materials to service_role;

-- ----------------------------------------------------------------------------
-- 6. Self-Service Account Deletion RPC (wipes caller from DB + auth.users)
--    Zero parameters: strictly deletes the currently authenticated auth.uid().
-- ----------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Authentication required';
  end if;

  delete from public.saved_materials where user_id = caller_id;
  delete from public.materials where user_id = caller_id;
  delete from public.profiles where user_id = caller_id;
  delete from auth.users where id = caller_id;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

