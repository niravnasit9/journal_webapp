import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/config";
import { collection, getDocs } from "firebase/firestore";
import { PropFirmDoc } from "@/lib/firebase/schema";
import { verifyRequestAuth } from "@/lib/firebase/serverAuth";

export async function GET(req: NextRequest) {
  try {
    const authUser = await verifyRequestAuth(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (!authUser.isAdmin) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const snap = await getDocs(collection(db, "prop_firms"));
    const firms = snap.docs.map(d => ({ ...d.data(), id: d.id } as PropFirmDoc));
    
    const audit = firms.map(firm => {
      return {
        id: firm.id,
        name: firm.name,
        totalPlans: firm.plans?.length || 0,
        totalRules: firm.rules?.length || 0,
        plans: firm.plans?.map(p => ({
          id: p.id,
          name: p.name,
          size: p.account_size,
          phase: p.phase_name
        }))
      };
    });
    
    return NextResponse.json({ success: true, audit, totalFirms: firms.length });
  } catch (e) {
    console.error("Audit route error:", e);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
