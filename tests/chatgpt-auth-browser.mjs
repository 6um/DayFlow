import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { build, createServer, preview } from "vite";

const authOrigin = "https://dayflow-auth-fixture.invalid";
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const onDayFlowWebsite = process.argv.includes("--dayflow-website");
if (onDayFlowWebsite) {
  process.env.VITE_DAYFLOW_PLUGIN_SUPABASE_URL = "";
  process.env.VITE_SUPABASE_URL = authOrigin;
  process.env.VITE_SUPABASE_ANON_KEY = "test-publishable-key";
} else {
  process.env.VITE_DAYFLOW_PLUGIN_SUPABASE_URL = authOrigin;
  process.env.VITE_DAYFLOW_PLUGIN_PUBLISHABLE_KEY = "test-publishable-key";
}
process.env.VITE_DAYFLOW_PLUGIN_CLIENT_ID =
  "00000000-0000-4000-8000-000000000010";
process.env.VITE_DAYFLOW_PLUGIN_CALLBACK_URL = callback;

async function startPreview() {
  const server = await createServer({
    configFile: "chatgpt/vite.config.mjs",
    server: { host: "127.0.0.1", port: 0 },
  });
  return server.listen();
}

async function startWebsite(outDir) {
  const { rewrites } = JSON.parse(await readFile("vercel.json", "utf8"));
  await build({ build: { outDir } });
  return preview({
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "test-website-rewrites",
        configurePreviewServer(server) {
          server.middlewares.use((request, _response, next) => {
            const url = new URL(request.url, "http://localhost");
            const rewrite = rewrites.find(
              ({ source }) => source === url.pathname,
            );
            if (rewrite) request.url = rewrite.destination + url.search;
            next();
          });
        },
      },
    ],
  });
}

const websiteBuild = onDayFlowWebsite
  ? await mkdtemp(join(tmpdir(), "dayflow-auth-website-"))
  : null;
let server;
let browser;
try {
  server = websiteBuild
    ? await startWebsite(websiteBuild)
    : await startPreview();
  const previewOrigin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 760 },
    locale: "en-US",
  });
  const tests = {
    "alpha@example.invalid": "00000000-0000-4000-8000-000000000001",
    "bravo@example.invalid": "00000000-0000-4000-8000-000000000002",
  };
  const makeUser = (email) => ({
    id: tests[email],
    email,
    aud: "authenticated",
    role: "authenticated",
  });
  const session = (email) => ({
    user: makeUser(email),
    access_token: "fixture-" + email,
    refresh_token: "refresh-" + email,
    expires_in: 3600,
    token_type: "bearer",
  });
  const authorizationId = "oauthfixture6t4gu4kw9xjyv1nkwq3h";
  let activeEmail = null;
  let approvedEmail = null;
  let passwordAttempts = 0;
  let inviteVerifications = 0;

  await page.route(authOrigin + "/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = {
      "access-control-allow-origin": previewOrigin,
      "access-control-allow-headers":
        "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    };
    const respond = (json, status = 200) =>
      route.fulfill({ json, status, headers });

    if (req.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/v1/token") {
      const { email, password } = req.postDataJSON();
      if (!(email in tests) || password !== "fixture-password") {
        return respond(
          { message: "Invalid login credentials", code: "invalid_credentials" },
          400,
        );
      }
      activeEmail = email;
      return respond(session(email));
    }
    if (url.pathname === "/auth/v1/logout") {
      activeEmail = null;
      return route.fulfill({ status: 204, headers });
    }
    if (url.pathname === "/auth/v1/verify") {
      ++inviteVerifications;
      assert.equal(req.postDataJSON().token_hash, "fixture-invite");
      assert.equal(req.postDataJSON().type, "invite");
      activeEmail = "alpha@example.invalid";
      return respond(session(activeEmail));
    }
    if (url.pathname === "/auth/v1/user") {
      if (!activeEmail) return respond({ message: "No session" }, 401);
      assert.equal(
        req.headers().authorization,
        "Bearer fixture-" + activeEmail,
      );
      if (req.method() === "PUT" && ++passwordAttempts === 1) {
        return respond({ message: "Weak fixture password" }, 422);
      }
      return respond(makeUser(activeEmail));
    }
    if (url.pathname === "/auth/v1/oauth/authorizations/" + authorizationId) {
      return respond({
        authorization_id: authorizationId,
        redirect_uri: callback,
        client: {
          id: process.env.VITE_DAYFLOW_PLUGIN_CLIENT_ID,
          name: "ChatGPT",
        },
        scope: "openid email",
      });
    }
    if (url.pathname.endsWith("/" + authorizationId + "/consent")) {
      assert.equal(req.postDataJSON().action, "approve");
      assert.equal(
        req.headers().authorization,
        "Bearer fixture-" + activeEmail,
      );
      approvedEmail = activeEmail;
      return respond({
        redirect_url: callback + "?code=fixture-code&state=fixture-state",
      });
    }
    return route.fulfill({ status: 404, headers });
  });

  // Prevent a real network call to the ChatGPT callback during the fixture check.
  await page.route(callback + "**", (route) =>
    route.fulfill({
      contentType: "text/plain",
      body: "Fixture callback received",
    }),
  );
  const screenshots = process.env.DAYFLOW_PLUGIN_PREVIEW_IMAGES;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const screenshot = (name) =>
    screenshots
      ? page.screenshot({ path: resolve(screenshots, name) })
      : Promise.resolve();

  await page.goto(previewOrigin + "/auth/consent");
  await expect(page.getByRole("status")).toContainText("choose Connect");
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
  await page.goto(
    previewOrigin + "/auth/consent?authorization_id=not%2Fan%2Fid",
  );
  await expect(page.getByRole("status")).toContainText("invalid or expired");
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);

  await page.goto(
    previewOrigin + "/auth/consent?authorization_id=" + authorizationId,
  );
  await expect(
    page.getByRole("heading", { name: "Connect DayFlow" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  async function login(email, password = "fixture-password") {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await login("alpha@example.invalid", "wrong-password");
  await expect(page.getByRole("alert")).toContainText("Sign-in failed");
  await page.getByRole("button", { name: "中文" }).click();
  await expect(
    page.getByRole("heading", { name: "连接 DayFlow" }),
  ).toBeVisible();
  await screenshot("login-zh.png");
  await page.getByRole("button", { name: "English" }).click();
  await login("alpha@example.invalid");
  await expect(page.getByText("alpha@example.invalid")).toBeVisible();
  await page.getByRole("button", { name: "Use a different account" }).click();
  await login("bravo@example.invalid");
  await expect(page.getByText("bravo@example.invalid")).toBeVisible();
  await expect(page.getByText("alpha@example.invalid")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Continue with this account" })
    .click();
  await expect(page.getByText(/ChatGPT will be able to read/)).toBeVisible();
  await screenshot("consent-en.png");
  await page
    .getByRole("button", { name: "Allow and return to ChatGPT" })
    .click();
  await expect(page.getByText("Fixture callback received")).toBeVisible();
  assert.equal(approvedEmail, "bravo@example.invalid");

  await page.goto(previewOrigin + "/auth/invite#token_hash=fixture-invite");
  await expect(
    page.getByRole("heading", { name: "Set your DayFlow password" }),
  ).toBeVisible();
  assert.equal(new URL(page.url()).hash, "");
  await expect(
    page.getByRole("button", { name: "Set password", exact: true }),
  ).toBeVisible();
  await screenshot("invite-en.png");
  await page.getByLabel("New password").fill("fixture-password");
  await page.getByLabel("Confirm password").fill("another-password");
  await page.getByRole("button", { name: "Set password", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("do not match");
  assert.equal(inviteVerifications, 0);
  await page.getByLabel("Confirm password").fill("fixture-password");
  await page.getByRole("button", { name: "Set password", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("could not be saved");
  await page.getByRole("button", { name: "Set password", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(
    "Your password is ready",
  );
  if (onDayFlowWebsite)
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/",
    );
  assert.equal(inviteVerifications, 1);
  console.log(
    "Chrome passed bilingual sign-in, account switching, consent, and invite setup against an isolated Auth fixture.",
  );
} finally {
  await browser?.close();
  await server?.close();
  if (websiteBuild) await rm(websiteBuild, { recursive: true, force: true });
}
