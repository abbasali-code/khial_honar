alter table public.design_orders
  add column if not exists closed_at timestamptz;

create index if not exists design_orders_closed_at_idx
  on public.design_orders (closed_at, created_at desc);
