import { Pool, PoolClient, QueryResultRow } from "pg";
import bcrypt from "bcryptjs";
import { demoProductImages } from "./demo-product-images";
import { fastFoodDemoItems, fastFoodExtraItems, fastFoodMainItems } from "./fast-food-demo";

const globalForPg = globalThis as unknown as {
  pgPool?: Pool;
  schemaReadyPromise?: Promise<void>;
};

const INSERT_DEMO_FOOD = `
  INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, created_at)
  SELECT b.id, item.name, 'fisico',
         CASE WHEN b.currency = 'COP' THEN item."copPrice" ELSE item."otherPrice" END,
         item.stock, LEFT(item."shortDescription", 72), item.description, $2 || item."imagePath",
         NOW() + (entry.position - 1) * INTERVAL '1 microsecond'
  FROM target_businesses b
  CROSS JOIN jsonb_array_elements($1::jsonb) WITH ORDINALITY AS entry(details, position)
  CROSS JOIN LATERAL jsonb_to_record(entry.details) AS item(
    name text, "copPrice" numeric, "otherPrice" numeric, stock integer,
    "shortDescription" text, description text, "imagePath" text
  )
  WHERE NOT EXISTS (
    SELECT 1 FROM products p WHERE p.business_id = b.id AND p.type = 'fisico' AND p.name = item.name
  )
`;

function getPool(): Pool {
  if (!globalForPg.pgPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("Falta la variable de entorno DATABASE_URL.");
    }
    globalForPg.pgPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
    });
  }
  return globalForPg.pgPool;
}

const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'client', 'staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'users'::regclass AND conname = 'users_role_check'
                 AND pg_get_constraintdef(oid) LIKE '%staff%') THEN
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'client', 'staff'));
  END IF;
END $$;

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
  messaging_provider TEXT NOT NULL DEFAULT 'meta' CHECK (messaging_provider IN ('meta', 'twilio')),
  twilio_account_sid TEXT,
  twilio_auth_token TEXT,
  twilio_whatsapp_from TEXT,
  verify_token TEXT,
  alert_phone TEXT,
  plan_name TEXT NOT NULL DEFAULT 'Emprendedor',
  subscription_status TEXT NOT NULL DEFAULT 'trial' CHECK (subscription_status IN ('active', 'trial', 'suspended')),
  expires_at TIMESTAMPTZ,
  welcome_message TEXT NOT NULL DEFAULT '¡Hola! 👋 Bienvenido. ¿En qué podemos ayudarte hoy?',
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
  payment_instructions TEXT NOT NULL DEFAULT 'Realiza tu pago por transferencia o link y espera la confirmación automática.',
  transfer_accounts JSONB NOT NULL DEFAULT '{}'::jsonb,
  cash_on_delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  work_start_hour INTEGER NOT NULL DEFAULT 9,
  work_end_hour INTEGER NOT NULL DEFAULT 18,
  slot_interval_minutes INTEGER NOT NULL DEFAULT 60,
  work_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6',
  appointment_mode TEXT NOT NULL DEFAULT 'queue' CHECK (appointment_mode IN ('queue', 'slots')),
  shop_status TEXT NOT NULL DEFAULT 'open' CHECK (shop_status IN ('open', 'lunch', 'paused', 'closed')),
  lunch_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  lunch_start TEXT NOT NULL DEFAULT '12:30',
  lunch_end TEXT NOT NULL DEFAULT '13:30',
  closed_dates TEXT NOT NULL DEFAULT '',
  same_day_only BOOLEAN NOT NULL DEFAULT FALSE,
  barbers_count INTEGER NOT NULL DEFAULT 1,
  wompi_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  wompi_public_key TEXT,
  wompi_integrity_secret TEXT,
  wompi_events_secret TEXT,
  delivery_tracking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  enable_digital BOOLEAN NOT NULL DEFAULT TRUE,
  enable_physical BOOLEAN NOT NULL DEFAULT TRUE,
  enable_appointments BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enable_digital BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enable_physical BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS demo_food_extras_added BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS demo_profile TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enable_appointments BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS table_faq_text TEXT NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS invoice_details JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS business_invoice_logos (
  business_id UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  png BYTEA NOT NULL
);

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'COP';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shipping_mode TEXT NOT NULL DEFAULT 'on_delivery';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shipping_zones TEXT NOT NULL DEFAULT 'Recoger en local=0\nZona cercana=4000\nZona lejana=7000';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS store_lat DOUBLE PRECISION;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS store_lng DOUBLE PRECISION;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS store_address TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS price_per_km NUMERIC(12,2) NOT NULL DEFAULT 2000;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS min_shipping_cost NUMERIC(12,2) NOT NULL DEFAULT 4000;
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS businesses_shipping_mode_check;
ALTER TABLE businesses ADD CONSTRAINT businesses_shipping_mode_check CHECK (shipping_mode IN ('fixed', 'on_delivery', 'zones', 'distance'));
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS work_start_hour INTEGER NOT NULL DEFAULT 9;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS work_end_hour INTEGER NOT NULL DEFAULT 18;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS slot_interval_minutes INTEGER NOT NULL DEFAULT 60;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS work_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS messaging_provider TEXT NOT NULL DEFAULT 'meta';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS twilio_account_sid TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS twilio_auth_token TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS twilio_whatsapp_from TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS appointment_mode TEXT NOT NULL DEFAULT 'queue';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shop_status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lunch_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lunch_start TEXT NOT NULL DEFAULT '12:30';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lunch_end TEXT NOT NULL DEFAULT '13:30';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS closed_dates TEXT NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS same_day_only BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS barbers_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wompi_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS cash_on_delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS transfer_accounts JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wompi_public_key TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wompi_integrity_secret TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wompi_events_secret TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_tracking_enabled BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE businesses
SET welcome_message = '¡Hola! 👋 Bienvenido a *' || name || '*. ¿En qué podemos ayudarte hoy?'
WHERE enable_digital = FALSE
  AND enable_physical = FALSE
  AND enable_appointments = TRUE
  AND welcome_message ILIKE '%tipo de producto te interesa%';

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

ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS track_stock BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS menu_category TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS order_options JSONB NOT NULL DEFAULT '[]'::jsonb;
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
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS inbox_hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS advisor_requested_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS advisor_media_started_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS advisor_previous_pause BOOLEAN;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS inbox_cleared_at TIMESTAMPTZ;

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
ALTER TABLE messages ADD COLUMN IF NOT EXISTS inbox_hidden BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS chat_voice_notes (
  message_id UUID PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('audio/mp4', 'audio/webm', 'audio/ogg')),
  bytes BYTEA NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_calls (
  session_id UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  caller TEXT NOT NULL CHECK (caller IN ('customer', 'human')),
  caller_device UUID NOT NULL,
  answer_device UUID,
  offer_sdp TEXT NOT NULL,
  answer_sdp TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE chat_calls ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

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

CREATE TABLE IF NOT EXISTS storefront_password_resets (
  account_id UUID PRIMARY KEY REFERENCES storefront_accounts(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_table_name ON restaurant_tables (business_id, lower(name));

CREATE TABLE IF NOT EXISTS staff_table_drafts (
  table_id UUID NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version BIGINT NOT NULL,
  payload JSONB,
  PRIMARY KEY (table_id, user_id)
);

CREATE TABLE IF NOT EXISTS restaurant_staff (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_restaurant_staff_business ON restaurant_staff (business_id);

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

CREATE TABLE IF NOT EXISTS delivery_drivers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  phone TEXT NOT NULL CHECK (phone ~ '^[+]?[0-9]{7,15}$'),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_driver_phone ON delivery_drivers (business_id, replace(phone, '+', ''));
ALTER TABLE restaurant_staff ADD COLUMN IF NOT EXISTS module TEXT NOT NULL DEFAULT 'waiter' CHECK (module IN ('waiter', 'kitchen', 'driver'));
ALTER TABLE restaurant_staff ADD COLUMN IF NOT EXISTS driver_id UUID REFERENCES delivery_drivers(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_staff_driver ON restaurant_staff (driver_id) WHERE driver_id IS NOT NULL;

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
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'preparing', 'ready', 'on_the_way', 'shipped', 'delivered', 'cancelled')),
  fulfillment_mode TEXT,
  customer_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_ref TEXT,
  payment_method TEXT CHECK (payment_method IN ('cash', 'transfer', 'wompi')),
  transfer_provider TEXT CHECK (
    transfer_provider IS NULL OR (transfer_provider IN ('nequi', 'bancolombia', 'davivienda') AND payment_method IS NOT DISTINCT FROM 'transfer')
  ),
  paid_at TIMESTAMPTZ,
  driver_name TEXT,
  driver_phone TEXT,
  status_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_name TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT CHECK (payment_method IN ('cash', 'transfer', 'wompi'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS transfer_provider TEXT CHECK (
  transfer_provider IS NULL OR (transfer_provider IN ('nequi', 'bancolombia', 'davivienda') AND payment_method IS NOT DISTINCT FROM 'transfer')
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_phone TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_driver_id UUID REFERENCES delivery_drivers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_orders_delivery_driver ON orders (business_id, delivery_driver_id, status_updated_at DESC) WHERE delivery_driver_id IS NOT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment_mode TEXT;
DO $$
DECLARE legacy_constraint TEXT;
BEGIN
  FOR legacy_constraint IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'orders'::regclass AND contype = 'c' AND conname ~ '^orders_check[0-9]*$'
      AND pg_get_constraintdef(oid) LIKE '%fulfillment_mode%ARRAY[''delivery''::text, ''dine_in''::text]%'
  LOOP
    EXECUTE format('ALTER TABLE orders DROP CONSTRAINT %I', legacy_constraint);
  END LOOP;
END
$$;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_fulfillment_mode_check;
ALTER TABLE orders ADD CONSTRAINT orders_fulfillment_mode_check CHECK (
  fulfillment_mode IS NULL OR (type = 'fisico' AND fulfillment_mode IN ('delivery', 'dine_in', 'pickup'))
);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending', 'paid', 'preparing', 'ready', 'on_the_way', 'shipped', 'delivered', 'cancelled'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS restaurant_table_id UUID REFERENCES restaurant_tables(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS table_request_id UUID;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS panel_alert_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS panel_reviewed_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS observations TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_table_bill BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS table_bill_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bill_requested_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_orders_open_panel_alerts ON orders (business_id, panel_alert_at DESC, id DESC)
  WHERE panel_alert_at IS NOT NULL AND panel_reviewed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_order_request ON orders (restaurant_table_id, table_request_id)
  WHERE restaurant_table_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_open_table_bill ON orders (restaurant_table_id)
  WHERE is_table_bill AND paid_at IS NULL AND status <> 'cancelled';

CREATE TABLE IF NOT EXISTS table_bill_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES restaurant_tables(id),
  request_id UUID NOT NULL,
  session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
  items JSONB NOT NULL,
  observations TEXT,
  ordered_by TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'preparing', 'ready', 'delivered', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (table_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_table_bill_rounds_order ON table_bill_rounds (order_id, created_at, id);
ALTER TABLE table_bill_rounds ADD COLUMN IF NOT EXISTS staff_user_id UUID REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_table_bill_rounds_staff ON table_bill_rounds (staff_user_id, order_id, created_at DESC)
  WHERE staff_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_table_bill_rounds_session ON table_bill_rounds (session_id, created_at DESC, id DESC)
  WHERE session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS table_bill_payments (
  id UUID NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  payer TEXT,
  method TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'card')),
  allocations JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (order_id, id)
);
CREATE INDEX IF NOT EXISTS idx_table_bill_payments_order ON table_bill_payments (order_id, created_at, id);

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

CREATE TABLE IF NOT EXISTS order_receipt_pdfs (
  order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  pdf BYTEA NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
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
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'serving', 'completed', 'cancelled', 'absent')),
  source TEXT NOT NULL DEFAULT 'whatsapp',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS turn_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check CHECK (status IN ('confirmed', 'serving', 'completed', 'cancelled', 'absent'));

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

ALTER TABLE customers ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_phone TEXT;

CREATE INDEX IF NOT EXISTS idx_businesses_phone_id ON businesses(phone_number_id);
CREATE INDEX IF NOT EXISTS idx_customers_biz_cedula ON customers(business_id, cedula);
CREATE INDEX IF NOT EXISTS idx_customers_birthday ON customers(business_id, EXTRACT(MONTH FROM birth_date), EXTRACT(DAY FROM birth_date))
  WHERE birth_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_business_active ON products(business_id, active);
CREATE INDEX IF NOT EXISTS idx_services_business_active ON services(business_id, active);
CREATE INDEX IF NOT EXISTS idx_appointments_business_date ON appointments(business_id, appointment_date);
DROP INDEX IF EXISTS idx_appointments_unique_slot;
CREATE INDEX IF NOT EXISTS idx_appointments_biz_date_status ON appointments(business_id, appointment_date, status);
CREATE INDEX IF NOT EXISTS idx_sessions_business_phone ON sessions(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_mensajes_session_created ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_business_created ON orders(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_session_created ON orders(session_id, created_at DESC, id DESC);
`;

export async function ensureSchema(): Promise<void> {
  if (!globalForPg.schemaReadyPromise) {
    globalForPg.schemaReadyPromise = (async () => {
      const pool = getPool();
      await pool.query(SCHEMA_SQL);

      const adminEmail = (process.env.ADMIN_EMAIL || "admin@appzplay.online").toLowerCase().trim();
      const adminPassword = process.env.ADMIN_PASSWORD || "Admin12345!";
      const existing = await pool.query("SELECT id FROM users WHERE email = $1", [adminEmail]);
      if (existing.rowCount === 0) {
        const hash = await bcrypt.hash(adminPassword, 10);
        await pool.query(
          "INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, 'superadmin')",
          [adminEmail, hash, "Super Admin"]
        );
      }

      // Asignar fotos demo y PDF demo a productos de ejemplo existentes sin imagen
      const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
        /\/$/,
        ""
      );
      await pool.query(
        `WITH target_businesses AS (
           UPDATE businesses b SET demo_food_extras_added = TRUE
           WHERE NOT b.demo_food_extras_added AND b.enable_physical
             AND (SELECT COUNT(DISTINCT p.name) FROM products p
                  WHERE p.business_id = b.id AND p.type = 'fisico' AND p.name = ANY($3::text[]))
                 = cardinality($3::text[])
           RETURNING b.id, b.currency
         )
         ${INSERT_DEMO_FOOD}`,
        [JSON.stringify(fastFoodExtraItems), baseUrl, fastFoodMainItems.map((item) => item.name)]
      );
      for (const [prodName, imagePath] of demoProductImages) {
        await pool.query(
          "UPDATE products SET image_url = $2 WHERE name = $1 AND (image_url IS NULL OR image_url = '')",
          [prodName, `${baseUrl}${imagePath}`]
        );
      }
      await pool.query(
        "UPDATE products SET delivery_url = $1 WHERE name = 'Guía Digital de Bienvenida' AND delivery_url = 'https://what.appzplay.online/ejemplo.pdf'",
        [`${baseUrl}/demo/guia-demo.pdf`]
      );

      // Migrar precios demo antiguos en USD a COP cuando la moneda del negocio es COP
      const copDemoPrices: Array<[string, number, number]> = [
        ["Perro Especial Julio", 16, 18000],
        ["Perro Sencillo Clásico", 10, 12000],
        ["Hamburguesa Doble Carne", 22, 26000],
        ["Salchipapa Mixta Grande", 24, 28000],
        ["Combo Perro + Papas + Gaseosa", 19.5, 23000],
        ["Guía Digital de Bienvenida", 10, 25000],
        ["Producto Físico Demo", 25, 45000],
      ];
      for (const [prodName, oldUsd, newCop] of copDemoPrices) {
        await pool.query(
          `UPDATE products p
           SET price = $3
           FROM businesses b
           WHERE p.business_id = b.id
             AND b.currency = 'COP'
             AND p.name = $1
             AND p.price = $2`,
          [prodName, oldUsd, newCop]
        );
      }
    })().catch((err) => {
      globalForPg.schemaReadyPromise = undefined;
      throw err;
    });
  }
  return globalForPg.schemaReadyPromise;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
) {
  await ensureSchema();
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function seedFastFoodDemo(businessId: string, baseUrl: string): Promise<number> {
  return withTransaction(async (client) => {
    // Serializa cargas simultáneas del mismo catálogo.
    await client.query("SELECT id FROM businesses WHERE id = $1 FOR UPDATE", [businessId]);
    const params = [JSON.stringify(fastFoodDemoItems), baseUrl, businessId];
    const added = await client.query(
      `WITH target_businesses AS (
         UPDATE businesses SET demo_food_extras_added = TRUE
         WHERE id = $3 AND enable_physical RETURNING id, currency
       )
       ${INSERT_DEMO_FOOD}`,
      params
    );
    await client.query(
      `UPDATE products p SET image_url = $2 || item."imagePath"
       FROM jsonb_to_recordset($1::jsonb) AS item(name text, "imagePath" text)
       WHERE p.business_id = $3 AND p.type = 'fisico' AND p.name = item.name
         AND (p.image_url IS NULL OR p.image_url = '')`,
      params
    );
    return added.rowCount ?? 0;
  });
}
