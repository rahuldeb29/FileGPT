import { connection } from "next/server";
import { model } from "@/engines/model";
export async function GET() {
  await connection();
  try {
    const bytes = await model();
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bytes.length),
        "Cache-Control": "public, max-age=604800, immutable",
      },
    });
  } catch {
    return new Response("Model unavailable", { status: 503 });
  }
}
