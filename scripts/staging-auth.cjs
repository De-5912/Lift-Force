// Optional real-service test. Supply one verified staging-only WORKER.
// Never point this at production. May create the worker on its first run.
const { strict: assert } = require("node:assert");
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const env = process.env;
const site = "http://localhost:3000";
const firebase = "liftwork-auth-5912";
const staging = "https://cystqyjssjmnhvgyjkxw.supabase.co";
async function main() {
  assert.equal(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, firebase);
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, staging);
  const email = env.STAGING_EMAIL;
  assert.ok(
    email?.endsWith("@example.test") && env.STAGING_PASSWORD,
    "Provide the isolated, verified staging worker",
  );
  const login = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" +
      env.NEXT_PUBLIC_FIREBASE_API_KEY,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: env.STAGING_PASSWORD,
        returnSecureToken: true,
      }),
    },
  );
  assert.equal(login.status, 200);
  const { idToken, refreshToken } = await login.json();
  const session = async (body, origin = site) =>
    fetch(site + "/api/session", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const pair = { idToken, refreshToken };
  assert.equal((await session(pair, "https://example.test")).status, 403);
  assert.equal((await session({ ...pair, role: "ADMIN" })).status, 400);
  assert.equal(
    (await session({ ...pair, idToken: idToken.slice(0, -12) + "invalid" }))
      .status,
    401,
  );
  const logins = await Promise.all(
    Array.from({ length: 4 }, () =>
      session({ ...pair, role: "WORKER", name: "Staging QA worker" }),
    ),
  );
  const states = [];
  for (const r of logins) {
    assert.equal(r.status, 200);
    assert.match(r.headers.get("set-cookie") ?? "", /HttpOnly/i);
    states.push((await r.json()).state);
  }
  assert.ok(states.every((x) => x === "ready" || x === "created"));
  assert.ok(states.filter((x) => x === "created").length <= 1);
  const res = await fetch(
    "https://securetoken.googleapis.com/v1/token?key=" +
      env.NEXT_PUBLIC_FIREBASE_API_KEY,
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    },
  );
  assert.equal(res.status, 200);
  const { id_token } = await res.json();
  const db = createClient(staging, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    accessToken: async () => id_token,
  });
  const { data, error } = await db.from("accounts").select("id,role");
  assert.ifError(error);
  assert.equal(data.length, 1);
  assert.equal(data[0].role, "WORKER");
  assert.equal((await db.rpc("current_account_id")).data, data[0].id);
  assert.ok(
    (await db.rpc("run_command", { command: { op: "admin_stats" } })).error,
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 850 },
    });
    await page.goto(site + "/sign-in");
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(env.STAGING_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(site + "/dashboard");
    await page.reload();
    await page.goto(site + "/dashboard/admin");
    await page.waitForURL(site + "/dashboard");
    await page.getByLabel("Open navigation").click();
    await page.locator(".mobile-menu button").click();
    await page.waitForURL(site + "/");
    await page.goto(site + "/dashboard");
    await page.waitForURL(site + "/sign-in");
  } finally {
    await browser.close();
  }
  console.log(
    "Staging identity, concurrent callbacks, database role isolation and mobile logout passed.",
  );
}
main().catch((e) => {
  console.error("Staging check failed", e.name, e.code);
  process.exitCode = 1;
});
