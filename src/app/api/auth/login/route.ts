import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { setSessionCookie, type SessionPayload } from "@/lib/auth";
import { activeDiningStaff } from "@/lib/tenant";
import { staffModules } from "@/lib/staff-modules";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || "").toLowerCase().trim();
    const password = String(body.password || "");

    if (!email || !password) {
      return NextResponse.json({ error: "Ingresa correo y contraseña." }, { status: 400 });
    }

    const res = await query<{
      id: string;
      email: string;
      password_hash: string;
      name: string;
      role: SessionPayload["role"];
    }>("SELECT id, email, password_hash, name, role FROM users WHERE email = $1", [email]);

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Credenciales inválidas." }, { status: 401 });
    }

    const user = res.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return NextResponse.json({ error: "Credenciales inválidas." }, { status: 401 });
    }
    const staff = user.role === "staff" ? await activeDiningStaff(user.id) : null;
    if (user.role === "staff" && !staff) {
      return NextResponse.json({ error: "El acceso del equipo está desactivado." }, { status: 403 });
    }

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return NextResponse.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      ...(staff && { staffHome: staffModules[staff.staffModule].href }),
    });
  } catch (err) {
    console.error("[Login Error]", err);
    return NextResponse.json({ error: "Error interno al iniciar sesión." }, { status: 500 });
  }
}
