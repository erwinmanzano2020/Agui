-- Stand up the existing minimal catalog on installs that predate it.
-- Existing catalog tables, grants and policies are preserved.
do $catalog$
begin
  if to_regclass('public.items') is null then
    create table public.items (
      id uuid primary key default gen_random_uuid(),
      slug text unique,
      name text not null,
      description text,
      brand text,
      category text,
      uom text default 'UNIT',
      meta jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    alter table public.items enable row level security;
    revoke all on public.items from public, anon, authenticated;
  end if;
  if to_regclass('public.item_barcodes') is null then
    create table public.item_barcodes (
      id uuid primary key default gen_random_uuid(),
      item_id uuid not null references public.items(id) on delete cascade,
      symbology text default 'EAN13',
      barcode text not null,
      is_primary boolean not null default false,
      created_at timestamptz not null default now(),
      unique (barcode) -- one barcode globally maps to one item
    );
    alter table public.item_barcodes enable row level security;
    revoke all on public.item_barcodes from public, anon, authenticated;
  end if;
  if to_regclass('public.house_items') is null then
    create table public.house_items (
      id uuid primary key default gen_random_uuid(),
      house_id uuid not null references public.houses(id) on delete cascade,
      item_id uuid not null references public.items(id) on delete cascade,
      sku text,
      price_centavos bigint not null default 0,
      stock_qty numeric not null default 0,
      meta jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now(),
      unique (house_id, item_id)
    );
    alter table public.house_items enable row level security;
    revoke all on public.house_items from public, anon, authenticated;
  end if;
end;
$catalog$;

create index if not exists house_items_house_idx on public.house_items(house_id);
create index if not exists item_barcodes_item_idx on public.item_barcodes(item_id);
