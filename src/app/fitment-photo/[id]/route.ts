import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

// Фото з бази сумісності — лише для своїх (потрібен вхід у додаток)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getUser())) return new Response("forbidden", { status: 403 });
  const id = (await params).id;
  const img = /^[a-z0-9]{10,40}$/i.test(id) ? await db.fitmentPhoto.findUnique({ where: { id } }) : null;
  if (!img) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Robots-Tag": "noindex" },
  });
}
