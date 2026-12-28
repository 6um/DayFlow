import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";

const auth = "https://accounts.invalid";
process.env.VITE_SUPABASE_URL = auth;
process.env.VITE_SUPABASE_ANON_KEY = "fixture";
process.env.VITE_DAYFLOW_ACCESS_REQUESTS = "true";
const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 360, height: 740 },
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          if (!window.allowCopy) throw Error("not allowed");
          window.copied = value;
        },
      },
    });
  });
  const requests = [];
  const actions = [];
  await page.route(auth + "/**", async (route) => {
    const req = route.request();
    if (req.url().includes("/rpc/df_read"))
      return route.fulfill({ json: { records: [], history: [] } });
    const email = req.postDataJSON().email;
    return route.fulfill({
      json: {
        user: { id: "owner", email, role: "authenticated" },
        access_token: "test-owner",
        refresh_token: "fixture",
        expires_in: 3600,
        token_type: "bearer",
      },
    });
  });
  await page.route("**/api/access", async (route) => {
    const req = route.request();
    if (!req.headers().authorization) {
      const body = req.postDataJSON();
      assert.deepEqual(body, { email: "guest@example.org", note: "Hello" });
      requests.push({
        ...body,
        id: "guest",
        created_at: new Date().toISOString(),
      });
    } else {
      assert.equal(req.headers().authorization, "Bearer test-owner");
      if (req.method() === "GET")
        return route.fulfill({ json: { owner: true, requests, remaining: 1 } });
      const { id, action } = req.postDataJSON();
      actions.push([id, action]);
      requests.splice(
        requests.findIndex((r) => r.id === id),
        1,
      );
      if (action === "approve")
        return route.fulfill({
          json: { ok: true, token_hash: "test+token/=" },
        });
    }
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto(server.resolvedUrls.local[0]);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const language = button("Interface language");
  await expect(language).toHaveText("简体中文");
  await expect(page.getByRole("combobox")).toHaveCount(0);
  for (const width of [1280, 320, 360]) {
    await page.setViewportSize({ width, height: 740 });
    const title = await page
      .getByRole("heading", { name: "DayFlow" })
      .boundingBox();
    const toggle = await language.boundingBox();
    const email = await page.getByLabel("Email", { exact: true }).boundingBox();
    assert.ok(toggle.x > title.x + title.width);
    assert.ok(
      Math.abs(toggle.y + toggle.height / 2 - title.y - title.height / 2) < 2,
    );
    assert.ok(Math.abs(toggle.x + toggle.width - email.x - email.width) < 2);
    assert.ok(toggle.x + toggle.width <= width);
  }
  await page.getByText("Request an account", { exact: true }).click();
  await page.getByLabel("Email for the invitation").fill("guest@example.org");
  await page.getByLabel(/Introduction/).fill("Hello");
  await button("Submit request").click();
  await expect(page.getByRole("status")).toContainText("Request submitted");
  await language.click();
  await expect(button("界面语言")).toHaveText("English");
  await expect(page.getByRole("status")).toContainText("申请已提交");
  await page.getByLabel("邮箱", { exact: true }).fill("owner@example.org");
  await page.getByLabel("密码", { exact: true }).fill("fixture");
  await button("登录").click();
  await button("浏览").click();
  await button("账号申请 (1)").click();
  const dialog = page.locator("dialog.accessReview");
  await expect(dialog).toContainText("guest@example.org");
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  page.once("dialog", (d) => d.dismiss());
  await button("批准并生成链接").click();
  assert.equal(actions.length, 0);
  page.once("dialog", (d) => d.accept());
  await button("批准并生成链接").click();
  const link = dialog.getByLabel("一次性邀请链接");
  const expectedLink =
    new URL(page.url()).origin + "/auth/invite#token_hash=test%2Btoken%2F%3D";
  await expect(link).toHaveValue(expectedLink);
  assert.deepEqual(actions, [["guest", "approve"]]);
  await expect(button("关闭")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await button("复制链接").click();
  await expect(dialog).toContainText("请手动复制");
  assert.ok(
    await link.evaluate(
      (el) => el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  );
  await page.setViewportSize({ width: 1150, height: 850 });
  await expect(link).toHaveValue(expectedLink);
  await page.evaluate(() => (window.allowCopy = true));
  await button("复制链接").click();
  await expect(dialog).toContainText("链接已复制");
  assert.equal(await page.evaluate(() => window.copied), expectedLink);
  await button("已保存，返回").click();
  await expect(link).toHaveCount(0);
  await expect(dialog).toContainText("暂无待审核的申请");
  await button("关闭").click();
  await expect(button("账号申请 (0)")).toBeVisible();
  console.log("Account application and owner review passed");
} finally {
  await browser?.close();
  await server.close();
}
