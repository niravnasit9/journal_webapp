import { NextResponse } from "next/server";
import ImageKit from "imagekit";
import { verifyRequestAuth } from "@/lib/firebase/serverAuth";
import { checkRateLimit } from "@/lib/security/rateLimit";

const ALLOWED_IMAGE_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
const MAX_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB decoded

export async function POST(request: Request) {
  try {
    const authUser = await verifyRequestAuth(request);
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`upload:${authUser.uid}`, 20, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many uploads. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { image } = await request.json();

    if (!image || typeof image !== "string") {
      return NextResponse.json({ error: "No image provided" }, { status: 400 });
    }

    if (!ALLOWED_IMAGE_PREFIX.test(image)) {
      return NextResponse.json(
        { error: "Unsupported file format. Only PNG, JPG, WEBP, and GIF images are allowed." },
        { status: 400 }
      );
    }

    if (image.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        { error: "Image payload too large (max 10MB)." },
        { status: 413 }
      );
    }

    const cleanEnv = (v?: string) => (v || "").trim().replace(/^['"]|['"]$/g, "").trim();
    const publicKey = cleanEnv(process.env.IMAGEKIT_PUBLIC_KEY);
    const privateKey = cleanEnv(process.env.IMAGEKIT_PRIVATE_KEY);
    const urlEndpoint = cleanEnv(process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT);

    if (!publicKey || !privateKey || !urlEndpoint) {
      return NextResponse.json(
        { error: "ImageKit credentials are not configured on the server." },
        { status: 500 }
      );
    }

    const imagekit = new ImageKit({
      publicKey,
      privateKey,
      urlEndpoint,
    });

    const uploadResponse = await imagekit.upload({
      file: image,
      fileName: `profitpulse_${authUser.uid}_${Date.now()}`,
      folder: "/profitpulse",
    });

    return NextResponse.json({ url: uploadResponse.url });
  } catch (error: any) {
    console.error("ImageKit Upload Error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to upload image" },
      { status: 500 }
    );
  }
}
