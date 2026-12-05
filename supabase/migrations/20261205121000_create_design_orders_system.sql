-- Khial Honar: private order management, messaging, pricing and delivery.
-- All reads/writes go through the design-orders Edge Function using the service role.
-- No service-role key or direct table access is exposed to the browser.

create table if not exists public.design_order_settings (
  id boolean primary key default true check (id),
  pricing jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.design_order_settings (id, pricing)
values (
  true,
  '{
    "currency": "تومان",
    "services": {
      "logo": {"label": "طراحی لوگو", "base": 1200000},
      "logotype": {"label": "طراحی لوگوتایپ", "base": 1000000},
      "typography": {"label": "تایپوگرافی", "base": 900000},
      "brand_identity": {"label": "هویت بصری", "base": 2200000},
      "poster": {"label": "پوستر و تبلیغات", "base": 750000},
      "social": {"label": "قالب شبکه‌های اجتماعی", "base": 650000},
      "other": {"label": "سایر خدمات طراحی", "base": 700000}
    },
    "complexity": {
      "simple": {"label": "ساده", "multiplier": 0.85},
      "medium": {"label": "متوسط", "multiplier": 1.0},
      "complex": {"label": "پیچیده", "multiplier": 1.45}
    },
    "extraConceptPrice": 200000,
    "extras": {
      "source": {"label": "فایل لایه‌باز و خروجی‌های اصلی", "price": 200000},
      "brandbook": {"label": "راهنمای کوتاه هویت بصری", "price": 450000},
      "urgent": {"label": "اولویت زمانی", "price": 300000}
    }
  }'::jsonb
)
on conflict (id) do nothing;

create table if not exists public.design_orders (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique check (tracking_code ~ '^KH-[A-F0-9]{16}$'),
  access_key_hash text not null check (length(access_key_hash) = 64),
  customer_name text not null check (char_length(btrim(customer_name)) between 3 and 120),
  contact text not null check (char_length(btrim(contact)) between 3 and 160),
  service_type text not null,
  brand_name text not null check (char_length(btrim(brand_name)) between 2 and 120),
  idea text not null check (char_length(btrim(idea)) between 20 and 5000),
  preferred_style text not null default '',
  suggested_colors text not null default '',
  budget text not null default '',
  deadline_days integer not null check (deadline_days between 1 and 365),
  complexity text not null check (complexity in ('simple', 'medium', 'complex')),
  concepts integer not null check (concepts between 1 and 10),
  extras jsonb not null default '[]'::jsonb,
  estimate_min bigint not null default 0 check (estimate_min >= 0),
  estimate_max bigint not null default 0 check (estimate_max >= estimate_min),
  final_price bigint check (final_price is null or final_price >= 0),
  status text not null default 'submitted'
    check (status in ('submitted','review','designing','customer_review','revisions','ready','completed')),
  payment_receipt_path text,
  payment_confirmed boolean not null default false,
  delivery_unlocked boolean not null default false,
  delivery_paths jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint design_orders_service_type_check check (
    service_type in ('logo','logotype','typography','brand_identity','poster','social','other')
  ),
  constraint design_orders_extras_array check (jsonb_typeof(extras) = 'array'),
  constraint design_orders_delivery_paths_array check (jsonb_typeof(delivery_paths) = 'array')
);

create index if not exists design_orders_created_at_idx on public.design_orders (created_at desc);
create index if not exists design_orders_status_idx on public.design_orders (status, updated_at desc);
create index if not exists design_orders_contact_created_idx on public.design_orders (contact, created_at desc);

create table if not exists public.design_order_messages (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.design_orders(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer','admin','system')),
  sender_label text not null default '',
  body text not null default '' check (char_length(body) <= 5000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  constraint design_order_message_not_empty check (
    char_length(btrim(body)) > 0 or jsonb_array_length(attachments) > 0
  )
);

create index if not exists design_order_messages_order_idx
  on public.design_order_messages (order_id, created_at asc);

create table if not exists public.design_order_status_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.design_orders(id) on delete cascade,
  status text not null
    check (status in ('submitted','review','designing','customer_review','revisions','ready','completed')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists design_order_status_events_order_idx
  on public.design_order_status_events (order_id, created_at asc);

alter table public.design_order_settings enable row level security;
alter table public.design_orders enable row level security;
alter table public.design_order_messages enable row level security;
alter table public.design_order_status_events enable row level security;

revoke all on table public.design_order_settings from public, anon, authenticated;
revoke all on table public.design_orders from public, anon, authenticated;
revoke all on table public.design_order_messages from public, anon, authenticated;
revoke all on table public.design_order_status_events from public, anon, authenticated;
revoke all on sequence public.design_order_messages_id_seq from public, anon, authenticated;
revoke all on sequence public.design_order_status_events_id_seq from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'khial-order-files',
  'khial-order-files',
  false,
  41943040,
  array[
    'image/jpeg','image/png','image/webp','image/gif','image/svg+xml',
    'application/pdf','application/zip','application/x-zip-compressed',
    'application/octet-stream','application/postscript','text/plain',
    'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 41943040,
  allowed_mime_types = excluded.allowed_mime_types;

comment on table public.design_orders is
  'Private customer design orders. Access only through design-orders Edge Function.';
comment on table public.design_order_messages is
  'Private order chat. Access only through design-orders Edge Function.';
comment on table public.design_order_settings is
  'Admin-managed order estimate price list. Access only through design-orders Edge Function.';
comment on table public.design_order_status_events is
  'Immutable status timeline for design orders. Access only through design-orders Edge Function.';