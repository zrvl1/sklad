import { NextResponse, type NextRequest } from "next/server";

/** Передає шлях сторінки в layout (там обмежуємо, куди може заходити механік) */
export function middleware(req: NextRequest) {
  const h = new Headers(req.headers);
  h.set("x-path", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers: h } });
}

export const config = {
  matcher: ["/((?!_next/|api/|img/|fitment-photo/|print/|login|favicon).*)"],
};
