import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export async function GET() {
  try {
    await query("SELECT 1");
    return NextResponse.json({ ok: true, db: "connected" }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: true,
        db: "disconnected",
        error: err instanceof Error ? err.message : "DB error",
      },
      { status: 200 }
    );
  }
}
