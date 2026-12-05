import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: "This maintenance endpoint has been disabled for security.",
    },
    { status: 403 }
  );
}
