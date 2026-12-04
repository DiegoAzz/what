import { getSessionUser, type SessionPayload } from "./auth";
import { query } from "./db";
import { BusinessRow } from "./funnel";

export async function requireSuperAdmin() {
  const user = await getSessionUser();
  if (!user || user.role !== "superadmin") return null;
  return user;
}

export async function requireClientBusiness(requestedBusinessId?: string | null) {
  const user = await getSessionUser();
  return user && user.role !== "staff" ? ownedBusiness(user, requestedBusinessId) : null;
}

async function ownedBusiness(user: SessionPayload, requestedBusinessId?: string | null) {

  if (user.role === "superadmin" && requestedBusinessId) {
    const res = await query<BusinessRow & { owner_email?: string }>(
      `SELECT b.*, u.email as owner_email
       FROM businesses b
       JOIN users u ON u.id = b.owner_id
       WHERE b.id = $1 LIMIT 1`,
      [requestedBusinessId]
    );
    return res.rows[0] ? { user, business: res.rows[0] } : null;
  }

  const res = await query<BusinessRow & { owner_email?: string }>(
    `SELECT b.*, u.email as owner_email
     FROM businesses b
     JOIN users u ON u.id = b.owner_id
     WHERE b.owner_id = $1 AND b.demo_profile IS NULL
     ORDER BY b.created_at ASC
     LIMIT 1`,
    [user.userId]
  );

  if (res.rowCount === 0) return null;
  return { user, business: res.rows[0] };
}

export async function activeDiningStaff(userId: string) {
  return (await query<BusinessRow>(
    `SELECT b.* FROM restaurant_staff s JOIN businesses b ON b.id = s.business_id
     WHERE s.user_id = $1 AND s.active AND b.enable_physical AND b.demo_profile IS NULL
       AND b.subscription_status IN ('active', 'trial') AND (b.expires_at IS NULL OR b.expires_at > NOW())`, [userId],
  )).rows[0];
}

export async function requireDiningBusiness(requestedBusinessId?: string | null) {
  const user = await getSessionUser();
  if (!user) return null;
  if (user.role !== "staff") return ownedBusiness(user, requestedBusinessId);
  const business = await activeDiningStaff(user.userId);
  if (!business || (requestedBusinessId && business.id !== requestedBusinessId)) return null;
  return { user, business };
}
