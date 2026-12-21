import { NextResponse } from "next/server";
import { verifyRequestAuth } from "@/lib/firebase/serverAuth";
import { sendWebPushBroadcast } from "@/lib/webPushServer";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const authUser = await verifyRequestAuth(req);
    if (!authUser || !authUser.isAdmin) {
      return NextResponse.json({ error: "Admin access required" }, { status: 403 });
    }

    const body = await req.json();
    const title = String(body?.title || "").trim();
    const message = String(body?.message || body?.body || "").trim();

    if (!title || !message) {
      return NextResponse.json(
        { error: "title and message are required" },
        { status: 400 }
      );
    }

    const result = await sendWebPushBroadcast({
      title,
      body: message,
      url: body?.href || body?.url || "/dashboard/notifications",
      tag: body?.tag,
      target: body?.target || "ALL",
      targetUid: body?.target_uid || body?.targetUid,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error("Push send error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to send push notifications" },
      { status: 500 }
    );
  }
}
