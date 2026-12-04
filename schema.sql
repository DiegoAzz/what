-- Esquema PostgreSQL Multi-negocio para WhatSaaS (Coolify)
-- Nota: src/lib/db.ts ejecuta automáticamente estas sentencias al iniciar.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'client')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS order_delete_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS order_delete_locked_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  phone_number_id TEXT UNIQUE,
  waba_id TEXT,
  access_token TEXT,
  verify_token TEXT,
  alert_phone TEXT,
  plan_name TEXT NOT NULL DEFAULT 'Emprendedor',
  subscription_status TEXT NOT NULL DEFAULT 'trial' CHECK (subscription_status IN ('active', 'trial', 'suspended')),
  expires_at TIMESTAMPTZ,
  welcome_message TEXT NOT NULL DEFAULT '¡Hola! 👋 Bienvenido a nuestro catálogo. Elige qué tipo de producto te interesa:',
  faq_text TEXT NOT NULL DEFAULT '✅ Pago seguro.\n⚡ Productos digitales se entregan al instante por este WhatsApp.\n📦 Productos físicos se despachan en 24h hábiles.',
  human_handoff_text TEXT NOT NULL DEFAULT 'Perfecto, pausé el bot automático. Un asesor te responderá en unos minutos. (Escribe *menu* cuando quieras volver al bot).',
  currency TEXT NOT NULL DEFAULT 'COP',
  shipping_mode TEXT NOT NULL DEFAULT 'on_delivery' CHECK (shipping_mode IN ('fixed', 'on_delivery', 'zones', 'distance')),
  shipping_cost NUMERIC(12,2) NOT NULL DEFAULT 5000,
  shipping_zones TEXT NOT NULL DEFAULT 'Recoger en local=0\nZona cercana=4000\nZona lejana=7000',
  store_lat DOUBLE PRECISION,
  store_lng DOUBLE PRECISION,
  store_address TEXT,
  price_per_km NUMERIC(12,2) NOT NULL DEFAULT 2000,
  min_shipping_cost NUMERIC(12,2) NOT NULL DEFAULT 4000,
  payment_instructions TEXT NOT NULL DEFAULT 'Realiza tu pago por transferencia o link y envíanos el comprobante o espera la confirmación automática.',
  work_start_hour INTEGER NOT NULL DEFAULT 9,
  work_end_hour INTEGER NOT NULL DEFAULT 18,
  slot_interval_minutes INTEGER NOT NULL DEFAULT 60,
  work_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6',
  enable_digital BOOLEAN NOT NULL DEFAULT TRUE,
  enable_physical BOOLEAN NOT NULL DEFAULT TRUE,
  demo_food_extras_added BOOLEAN NOT NULL DEFAULT FALSE,
  enable_appointments BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS demo_food_extras_added BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS digital_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  media_type TEXT NOT NULL,
  bytes BYTEA NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('digital', 'fisico')),
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL DEFAULT 0,
  track_stock BOOLEAN NOT NULL DEFAULT TRUE,
  short_desc VARCHAR(72) NOT NULL,
  long_desc TEXT NOT NULL,
  image_url TEXT,
  delivery_url TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS order_options JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS track_stock BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_kind TEXT CHECK (delivery_kind IN ('pdf', 'link', 'video', 'file', 'license'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_asset_id UUID REFERENCES digital_assets(id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_license TEXT;

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  contact_name TEXT,
  step TEXT NOT NULL DEFAULT 'INICIO',
  selected_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  captured_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  cart_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  bot_paused BOOLEAN NOT NULL DEFAULT FALSE,
  last_interaction TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, phone)
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS cart_items JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender TEXT NOT NULL CHECK (sender IN ('customer', 'bot', 'human')),
  msg_type TEXT NOT NULL DEFAULT 'text',
  content TEXT NOT NULL,
  ui_payload JSONB,
  wa_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS ui_payload JSONB;

CREATE TABLE IF NOT EXISTS storefront_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL,
  bytes BYTEA NOT NULL
);

CREATE TABLE IF NOT EXISTS storefront_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  UNIQUE (business_id, email),
  UNIQUE (business_id, phone)
);

CREATE TABLE IF NOT EXISTS storefront_account_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES storefront_accounts(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_storefront_account_sessions_account ON storefront_account_sessions(account_id);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_table_name ON restaurant_tables (business_id, lower(name));

CREATE TABLE IF NOT EXISTS table_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ CHECK (ends_at > starts_at),
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  party_size INTEGER NOT NULL CHECK (party_size BETWEEN 1 AND 200),
  event_type TEXT NOT NULL CHECK (event_type IN ('meal', 'birthday', 'event')),
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_table_reservations_schedule ON table_reservations (business_id, status, starts_at);

CREATE TABLE IF NOT EXISTS table_reservation_assignments (
  reservation_id UUID NOT NULL REFERENCES table_reservations(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
  PRIMARY KEY (reservation_id, table_id)
);
CREATE INDEX IF NOT EXISTS idx_table_reservation_assignments_table ON table_reservation_assignments (table_id);

CREATE TABLE IF NOT EXISTS storefront_password_resets (
  account_id UUID PRIMARY KEY REFERENCES storefront_accounts(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  customer_phone TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('digital', 'fisico')),
  subtotal NUMERIC(12,2) NOT NULL,
  shipping NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),
  customer_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS digital_order_deliveries (
  order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('pdf', 'link', 'video', 'file', 'license')),
  url TEXT,
  asset_id UUID REFERENCES digital_assets(id),
  license TEXT,
  CHECK (num_nonnulls(url, asset_id, license) = 1)
);

CREATE INDEX IF NOT EXISTS idx_digital_delivery_product_asset ON products (delivery_asset_id) WHERE delivery_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_digital_delivery_order_asset ON digital_order_deliveries (asset_id) WHERE asset_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_receipt_alerts (
  order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  receipt_id UUID NOT NULL REFERENCES storefront_receipts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS panel_push_keys (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS panel_push_subscriptions (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  encryption_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  PRIMARY KEY (business_id, endpoint)
);

CREATE TABLE IF NOT EXISTS order_ready_push_subscriptions (
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  encryption_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (order_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_order_ready_push_expiry ON order_ready_push_subscriptions (expires_at);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  short_desc VARCHAR(72) NOT NULL,
  long_desc TEXT NOT NULL,
  image_url TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  customer_phone TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  appointment_date DATE NOT NULL,
  appointment_time TEXT NOT NULL,
  turn_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'serving', 'completed', 'cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  cedula TEXT,
  nombre TEXT,
  correo TEXT,
  ciudad TEXT,
  direccion TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, phone)
);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_phone TEXT;

CREATE INDEX IF NOT EXISTS idx_businesses_phone_id ON businesses(phone_number_id);
CREATE INDEX IF NOT EXISTS idx_customers_biz_cedula ON customers(business_id, cedula);
CREATE INDEX IF NOT EXISTS idx_customers_birthday ON customers(business_id, EXTRACT(MONTH FROM birth_date), EXTRACT(DAY FROM birth_date))
  WHERE birth_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_business_active ON products(business_id, active);
CREATE INDEX IF NOT EXISTS idx_services_business_active ON services(business_id, active);
CREATE INDEX IF NOT EXISTS idx_appointments_business_date ON appointments(business_id, appointment_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_unique_slot ON appointments(business_id, appointment_date, appointment_time) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS idx_sessions_business_phone ON sessions(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_business_created ON orders(business_id, created_at DESC);
