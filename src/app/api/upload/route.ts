import { NextResponse } from "next/server";
import ImageKit from "imagekit";

const ALLOWED_IMAGE_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
const MAX_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB decoded

export async function POST(request: Request) {
  try {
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

    const imagekit = new ImageKit({
      publicKey: process.env.IMAGEKIT_PUBLIC_KEY || "",
      privateKey: process.env.IMAGEKIT_PRIVATE_KEY || "",
      urlEndpoint: process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT || "",
    });

    const uploadResponse = await imagekit.upload({
      file: image,
      fileName: `profitpulse_${Date.now()}`,
      folder: "/profitpulse",
    });

    return NextResponse.json({ url: uploadResponse.url });
  } catch (error) {
    console.error("ImageKit Upload Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to upload image" },
      { status: 500 }
    );
  }
}
