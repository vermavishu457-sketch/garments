-- =============================================================================
-- 0012 · Accounts books (/admin/tally) — offline-first sync store
--
-- The browser keeps a full copy of the books in IndexedDB and works on it
-- locally (instant). This table is the shared cloud copy that every admin
-- device syncs with:
--
--   · Every master / voucher / company is ONE row: (id, company_id, kind, data).
--   · Every write gets the next value of `tally_seq`. Writes are serialised with
--     a transaction-level advisory lock, so `seq` order == commit order. A device
--     that has seen everything up to seq N only ever has to download
--     `seq > N` — a new device downloads everything, a device that was away for
--     a month downloads only what changed in that month.
--   · Deletes are tombstones (deleted = true) so they sync too. A tombstone keeps
--     NO data (`{}`): a deleted employee / party leaves no personal details behind.
--   · Optimistic concurrency: the client sends the seq it last saw (`base_seq`).
--     If someone else wrote the row since, it is returned as a conflict instead
--     of being overwritten silently.
--   · A row never changes company or kind (a push that tries is answered with the
--     stored row as a conflict), and a company row's company_id is its own id.
--
-- Access: admins, and staff holding the 'accounts' permission. Reads go through
-- RLS; writes ONLY through tally_push() (no insert/update/delete grants).
-- =============================================================================

create sequence if not exists public.tally_seq;

create table if not exists public.tally_records (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (
    kind in (
      'company', 'group', 'ledger', 'voucherType', 'currency', 'costCategory', 'costCentre',
      'stockGroup', 'stockCategory', 'unit', 'godown', 'stockItem', 'voucher', 'budget', 'scenario',
      'employeeGroup', 'employee', 'payHead', 'attendanceType', 'gstPortal',
      'editLog', 'tdsNature', 'tcsNature', 'securityRole', 'securityUser'
    )
  ),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  deleted boolean not null default false,
  seq bigint not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists tally_records_seq_idx on public.tally_records (seq);
create index if not exists tally_records_company_kind_idx on public.tally_records (company_id, kind);

alter table public.tally_records enable row level security;

drop policy if exists "tally_records: accounts read" on public.tally_records;
create policy "tally_records: accounts read" on public.tally_records
  for select using (public.has_permission('accounts'));

-- Reads through the API (RLS-filtered); writes only via tally_push().
revoke all on public.tally_records from anon, authenticated;
grant select on public.tally_records to authenticated;
grant all on public.tally_records to service_role;
revoke all on sequence public.tally_seq from anon, authenticated;
grant all on sequence public.tally_seq to service_role;

-- -----------------------------------------------------------------------------
-- tally_push(rows) → { applied: [{id, seq}], conflicts: [row …], rejected: [{id, reason}] }
--   rows: [{ id, company_id, kind, data, deleted, base_seq }]
--   rejected: rows not saved (data over 512,000 bytes); the others in the call still are.
-- -----------------------------------------------------------------------------
create or replace function public.tally_push(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
-- One slow push must not stall every other writer waiting on the advisory lock for long.
set lock_timeout = '10s'
as $$
declare
  r jsonb;
  v_id uuid;
  v_existing public.tally_records%rowtype;
  v_seq bigint;
  v_base bigint;
  v_applied jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_rejected jsonb := '[]'::jsonb;
begin
  if not public.has_permission('accounts') then
    raise exception 'permission denied: accounts' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'too many rows in one push (max 1000)' using errcode = '22023';
  end if;
  -- Whole call capped too (the client splits a save into calls well under this).
  if octet_length(p_rows::text) > 16000000 then
    raise exception 'push too large (max 16 MB per call)' using errcode = '22023';
  end if;

  -- Serialise writers: seq order must equal commit order for delta sync to be exact.
  perform pg_advisory_xact_lock(hashtext('public.tally_records'));

  for r in select value from jsonb_array_elements(p_rows)
  loop
    v_id := (r ->> 'id')::uuid;
    v_base := coalesce((r ->> 'base_seq')::bigint, 0);

    if jsonb_typeof(r -> 'data') is distinct from 'object' then
      raise exception 'row % has no data object', v_id using errcode = '22023';
    end if;
    if octet_length((r -> 'data')::text) > 512000 then
      -- Rejected on its own: one oversized record must not block the rest of the chunk.
      v_rejected := v_rejected || jsonb_build_object('id', v_id, 'reason', 'too large');
      continue;
    end if;

    if r ->> 'kind' = 'company' and (r ->> 'company_id')::uuid is distinct from v_id then
      raise exception 'company row % must have company_id = id', v_id using errcode = '22023';
    end if;

    select * into v_existing from public.tally_records where id = v_id for update;

    if found and (
      v_existing.seq <> v_base
      -- A row never moves to another company or becomes another kind of record.
      or v_existing.company_id is distinct from (r ->> 'company_id')::uuid
      or v_existing.kind is distinct from (r ->> 'kind')
    ) then
      -- Someone else changed this row after this device last saw it (or the push is not
      -- about the same record): answer with the stored row, never overwrite it.
      v_conflicts := v_conflicts || jsonb_build_object(
        'id', v_existing.id,
        'company_id', v_existing.company_id,
        'kind', v_existing.kind,
        'data', v_existing.data,
        'deleted', v_existing.deleted,
        'seq', v_existing.seq,
        'updated_at', v_existing.updated_at
      );
      continue;
    end if;

    v_seq := nextval('public.tally_seq');

    insert into public.tally_records as t (id, company_id, kind, data, deleted, seq, updated_at, updated_by)
    values (
      v_id,
      (r ->> 'company_id')::uuid,
      r ->> 'kind',
      -- A tombstone keeps no data.
      case when coalesce((r ->> 'deleted')::boolean, false) then '{}'::jsonb else r -> 'data' end,
      coalesce((r ->> 'deleted')::boolean, false),
      v_seq,
      now(),
      auth.uid()
    )
    on conflict (id) do update set
      company_id = excluded.company_id,
      kind = excluded.kind,
      data = excluded.data,
      deleted = excluded.deleted,
      seq = excluded.seq,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

    v_applied := v_applied || jsonb_build_object('id', v_id, 'seq', v_seq);
  end loop;

  return jsonb_build_object('applied', v_applied, 'conflicts', v_conflicts, 'rejected', v_rejected);
end;
$$;

revoke execute on function public.tally_push(jsonb) from public, anon;
grant execute on function public.tally_push(jsonb) to authenticated, service_role;
