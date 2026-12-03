export type ActiveTable = {
  id: string;
  name: string;
  business_id: string;
  business_name: string;
  currency: string;
  table_faq_text: string;
  demo_profile: string | null;
};

export const tableIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const activeTableQuery = `
  SELECT t.id, t.name, b.id AS business_id, b.name AS business_name, b.currency, b.table_faq_text, b.demo_profile
  FROM restaurant_tables t JOIN businesses b ON b.id = t.business_id
  WHERE t.id = $1 AND t.active AND b.enable_physical
    AND b.subscription_status IN ('active', 'trial') AND (b.expires_at IS NULL OR b.expires_at > NOW())`;
