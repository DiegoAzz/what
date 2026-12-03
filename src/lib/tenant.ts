import { getSessionUser } from "./auth";
import { query } from "./db";
import { BusinessRow } from "./funnel";

export async function requireSuperAdmin() {
  const user = await getSessionUser();
  if (!user || user.role !== "superadmin") return null;
  return user;
}

export async function requireClientBusiness(requestedBusinessId?: string | null) {
  const user = await getSessionUser();
  if (!user) return null;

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
