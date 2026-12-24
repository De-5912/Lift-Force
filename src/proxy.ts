import { NextResponse, type NextRequest } from "next/server";
import {
  cookieName,
  cookieOptions,
  unseal,
  seal,
  refresh,
  now,
} from "@/lib/firebase/session";

// Refresh the encrypted token pair before rendering. The DAL independently
// verifies signatures, revocation and database ownership on the resulting request.
export async function proxy(request: NextRequest) {
  const value = request.cookies.get(cookieName)?.value;
  if (!value) return NextResponse.next();
  const session = await unseal(value);
  let next: string | undefined;
  if (session && session.tokenExpires - now() <= 180) {
    try {
      const pair = await refresh(session.refreshToken);
      if (pair.uid !== session.uid) throw new Error("User mismatch");
      next = await seal({ ...session, ...pair });
      request.cookies.set(cookieName, next);
    } catch {
      // Never extend the session on failure. Allow retry after transient outages.
      if (session.tokenExpires <= now()) request.cookies.delete(cookieName);
    }
  }
  const response = NextResponse.next({ request });
  if (next && session)
    response.cookies.set(cookieName, next, {
      ...cookieOptions,
      maxAge: Math.max(0, session.exp - now()),
    });
  if (!session)
    response.cookies.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = {
  matcher: [
    "/((?!api/session|_next/static|_next/image|favicon.ico|.*\\.svg$).*)",
  ],
};
