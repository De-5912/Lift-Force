import { attemptBudget } from "../src/lib/firebase/limits";
import assert from "node:assert/strict";
import test from "node:test";
import type { DecodedIdToken } from "firebase-admin/auth";
import { randomBytes, randomUUID } from "node:crypto";
import { validateIdentity } from "../src/lib/firebase/identity";
import {
  allowedOrigin,
  cookieOptions,
  now,
  seal,
  unseal,
  refresh,
} from "../src/lib/firebase/session";

test("Verified claims must match the project, provider, subject, verified email and authentication time", () => {
  const claims = {
    aud: "liftwork",
    iss: "https://securetoken.google.com/liftwork",
    uid: "user",
    sub: "user",
    email: "test@example.test",
    email_verified: true,
    auth_time: 990,
    exp: 1100,
    firebase: { sign_in_provider: "password" },
  } as DecodedIdToken;
  for (const invalid of [
    { iss: "other" },
    { aud: "other" },
    { sub: "other" },
    { email_verified: false },
    { exp: 999 },
    { auth_time: 640 },
    { firebase: { sign_in_provider: "anonymous" } },
    { firebase: { sign_in_provider: "password", tenant: "other" } },
  ])
    assert.throws(() =>
      validateIdentity(
        { ...claims, ...invalid } as DecodedIdToken,
        "liftwork",
        true,
        1000,
      ),
    );
  assert.equal(
    validateIdentity({ ...claims, auth_time: 640 }, "liftwork", false, 1000)
      .uid,
    "user",
  );
});

test("Cookie encryption, fixation resistance, tampering, key rotation and absolute expiry", async () => {
  const prior = process.env.SESSION_SECRET;
  try {
    process.env.SESSION_SECRET = randomBytes(32).toString("base64url");
    const session = {
      uid: "example",
      accountId: randomUUID(),
      idToken: "opaque-id-token",
      refreshToken: "opaque-refresh-token",
      tokenExpires: now() + 100,
      exp: now() + 3600,
    };
    const value = await seal(session);
    assert.equal(cookieOptions.httpOnly, true);
    assert.equal(cookieOptions.sameSite, "lax");
    assert.ok(!value.includes(session.refreshToken));
    assert.notEqual(await seal(session), value);
    assert.deepEqual(await unseal(value), session);
    assert.equal(await unseal("invalid"), null);
    const parts = value.split(".");
    parts[3] = (parts[3][0] === "a" ? "b" : "a") + parts[3].slice(1);
    assert.equal(await unseal(parts.join(".")), null);
    assert.equal(
      await unseal(await seal({ ...session, exp: now() - 1 })),
      null,
    );
    process.env.SESSION_SECRET = randomBytes(32).toString("base64url");
    assert.equal(await unseal(value), null);
  } finally {
    if (prior === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prior;
  }
});

test("Cross-site, missing-origin and form-based session submissions are rejected", () => {
  const origin = "https://site.example",
    prior = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    process.env.NEXT_PUBLIC_SITE_URL = origin;
    const check = (
      from: string,
      content = "application/json",
      host = "site.example",
    ) =>
      allowedOrigin(
        new Request(origin + "/api/session", {
          method: "POST",
          headers: { origin: from, "content-type": content, host },
        }),
      );
    assert.ok(check(origin));
    assert.ok(!check(""));
    assert.ok(!check("https://other.example"));
    assert.ok(!check(origin, "text/plain"));
    assert.ok(!check(origin, "application/json", "other.example"));
  } finally {
    if (prior === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = prior;
  }
});

test("Refresh uses the Firebase endpoint, rotates tokens and rejects an invalid grant (mock HTTP)", async (t) => {
  let valid = true;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).origin, "https://securetoken.googleapis.com");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    return valid
      ? Response.json({
          id_token: "second",
          refresh_token: "rotated",
          user_id: "uid",
          expires_in: "3600",
        })
      : new Response(null, { status: 400 });
  });
  const renewed = await refresh("first");
  assert.equal(renewed.refreshToken, "rotated");
  assert.equal(renewed.idToken, "second");
  valid = false;
  await assert.rejects(refresh("revoked"), /renewal failed/);
});
test("Account-linking attempts are bounded independently and recover after the interval", () => {
  const allow = attemptBudget(2);
  assert.ok(allow("alice", 1));
  assert.ok(allow("alice", 2));
  assert.ok(!allow("alice", 3));
  assert.ok(allow("bob", 3));
  assert.ok(allow("alice", 60001));
});
