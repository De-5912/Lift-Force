const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const output = process.env.SMOKE_OUTPUT_DIR ?? "artifacts";
const origin = process.env.SMOKE_ORIGIN ?? "http://127.0.0.1:3000";
const routes = [
  "/",
  "/requirements",
  "/requirements/00000000-0000-4000-8000-000000001000",
  "/manpower",
  "/workers",
  "/vendors",
  "/profiles/00000000-0000-4000-8000-000000000004",
  "/how-it-works",
  "/about",
  "/contact",
  "/register",
  "/sign-in",
  "/forgot-password",
];

async function smoke() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    page.on("console", (message) => {
      if (message.type() === "error")
        errors.push("console error on " + new URL(page.url()).pathname);
    });
    let profile;
    const open = async (route) => {
      if (route.startsWith("/profiles/") && profile) route = profile;
      const response = await page.goto(origin + route, { waitUntil: "load" });
      assert.ok(response?.ok(), route + " returned " + response?.status());
      await page
        .locator("main h1,main h2")
        .first()
        .waitFor({ timeout: 10000 })
        .catch(() => {
          throw Error("Missing content on " + route);
        });
      if (route === "/workers")
        profile = await page
          .locator('main a[href^="/profiles/"]')
          .first()
          .getAttribute("href", { timeout: 8000 })
          .catch(() => null);
      if (route.startsWith("/requirements") || route === "/dashboard")
        await page.waitForURL("**/sign-in");
    };
    mkdirSync(output, { recursive: true });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of routes) {
        await open(route);
        const state = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > innerWidth,
          content: document.body.innerText.length,
          overlay: !!document.querySelector("[data-nextjs-dialog]"),
        }));
        assert.equal(state.overflow, false, route + " overflows at " + width);
        assert.ok(state.content > 100, route + " is blank");
        assert.equal(state.overlay, false, route + " has an error overlay");
        if (route === "/" && width !== 768)
          await page.screenshot({
            path: join(output, width === 390 ? "home-mobile.png" : "home-desktop.png"),
            fullPage: true,
          });
        if (route === "/" && width === 390) {
          await page.getByLabel("Open navigation").click();
          await page.locator(".mobile-menu a[href='/manpower']").click();
          await page.waitForURL("**/manpower");
        }
      }
      console.log(
        "Public route and requirement checks passed at " + width + "px",
      );
    }
    await open("/dashboard");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
smoke().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
