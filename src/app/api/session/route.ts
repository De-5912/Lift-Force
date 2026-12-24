import { NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, verify } from "@/lib/firebase/admin";
import { attemptBudget } from "@/lib/firebase/limits";
import {
  allowedOrigin,
  cookieName,
  cookieOptions,
  now,
  refresh,
  seal,
  sessionLifetime,
} from "@/lib/firebase/session";
import { getAuthAvailability, userClient } from "@/lib/supabase/server";
import {
  createTimedFetch,
  getSupabaseConfiguration,
  withTimeout,
} from "@/lib/supabase/config";

const allowRequest = attemptBudget(60);
const allowLink = attemptBudget(5);
const input = z
  .object({
    idToken: z.string().min(20).max(5000),
    refreshToken: z.string().min(20).max(2000),
    name: z.string().trim().min(2).max(180).optional(),
    role: z.enum(["COMPANY", "WORKER", "VENDOR"]).optional(),
    originalPassword: z.string().min(1).max(256).optional(),
  })
  .strict();

function reply(state: string, status = 200) {
  return NextResponse.json(
    { state },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

// One-time proof of control, never a web session. Don't persist a legacy JWT,
// expose it to the browser or invalidate any existing Android sessions.
async function legacyProof(email: string, password: string, uid: string) {
  const cfg = getSupabaseConfiguration();
  if (!cfg.ok) return null;
  const request = createTimedFetch(6500);
  const response = await request(
    cfg.url + "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      headers: { apikey: cfg.key, "Content-Type": "application/json" },
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify({ email, password }),
    },
  );
  if (!response.ok) return null;
  const legacy = await response.json();
  if (!legacy.access_token || !legacy.user?.email_confirmed_at) return null;
  try {
    const { data, error } = await userClient(legacy.access_token).rpc(
      "prepare_link",
      { target_uid: uid },
    );
    return error ? null : data;
  } finally {
    await request(cfg.url + "/auth/v1/logout?scope=local", {
      method: "POST",
      headers: {
        apikey: cfg.key,
        Authorization: "Bearer " + legacy.access_token,
      },
    }).catch(() => {});
  }
}
export async function POST(request: Request) {
  if (!allowedOrigin(request)) return reply("denied", 403);
  const ip = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for")
    : null;
  if (ip && !allowRequest(ip)) return reply("auth/too-many-requests", 429);
  if (!getAuthAvailability().enabled) return reply("unavailable", 503);
  if (Number(request.headers.get("content-length")) > 10000)
    return reply("invalid", 400);
  const payload = input.safeParse(await request.json().catch(() => null));
  if (!payload.success) return reply("invalid", 400);
  const { idToken, refreshToken, name, role, originalPassword } = payload.data;
  const claims = await verify(idToken, true).catch(() => null);
  if (!claims) return reply("expired", 401);
  if (originalPassword && !allowLink(claims.uid))
    return reply("auth/too-many-requests", 429);
  try {
    const admin = adminAuth();
    if (claims.role !== "authenticated") {
      const record = await admin.getUser(claims.uid);
      if (
        !record.emailVerified ||
        record.email !== claims.email ||
        record.disabled
      )
        return reply("denied", 403);
      if (record.customClaims?.role !== "authenticated")
        await withTimeout(
          admin.setCustomUserClaims(claims.uid, {
            ...record.customClaims,
            role: "authenticated",
          }),
          7000,
          "Claim update failed",
        );
    }
    // Exchange and verify the refresh token before binding it to this session.
    const pair = await refresh(refreshToken);
    if (pair.uid !== claims.uid) return reply("denied", 403);
    const renewed = await verify(pair.idToken, true);
    if (
      renewed.uid !== claims.uid ||
      renewed.email !== claims.email ||
      renewed.role !== "authenticated"
    )
      return reply("denied", 403);
    const proof = originalPassword
      ? await legacyProof(renewed.email, originalPassword, renewed.uid)
      : null;
    if (originalPassword && !proof) return reply("invalid-proof", 403);
    const { data, error } = await userClient(pair.idToken).rpc(
      "firebase_account",
      {
        chosen_role: role ?? null,
        display_name: name ?? null,
        link_proof: proof,
      },
    );
    if (error) {
      if (error.code === "42501")
        return reply(
          /suspended/i.test(error.message) ? "suspended" : "denied",
          403,
        );
      return reply("unavailable", 503);
    }
    if (["link", "conflict", "onboard"].includes(data?.state))
      return reply(data.state);
    if (!data?.id || !["created", "ready"].includes(data.state))
      return reply("unavailable", 503);
    const response = reply(data.state);
    response.cookies.set(
      cookieName,
      await seal({ ...pair, accountId: data.id, exp: now() + sessionLifetime }),
      { ...cookieOptions, maxAge: sessionLifetime },
    );
    return response;
  } catch {
    return reply("unavailable", 503);
  }
}
