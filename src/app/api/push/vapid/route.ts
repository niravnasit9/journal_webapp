import { NextResponse } from "next/server";
import { getVapidKeys } from "@/lib/webPushServer";

export const dynamic = "force-dynamic";

export async function GET() {
  const keys = await getVapidKeys();
  if (!keys?.publicKey) {
    return NextResponse.json(
      { error: "Web Push VAPID key not configured" },
      { status: 503 }
    );
  }
  return NextResponse.json({ publicKey: keys.publicKey });
}
