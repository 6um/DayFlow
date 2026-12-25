import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
const exec = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), "dayflow-qa-"));
process.env.DAYFLOW_DB_DIR = join(root, "source");
let server = await createServer({
  server: { port: 0, host: "127.0.0.1", strictPort: false },
  logLevel: "error",
});
let browser;
async function start() {
  await server.listen();
  process.env.DAYFLOW_LOCAL_URL = server.resolvedUrls.local[0];
}
async function cli(...args) {
  return JSON.parse(
    (await exec(process.execPath, ["bin/dayflow.mjs", ...args])).stdout,
  );
}
try {
  await start();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ locale: "en-US" });
  const errors = [];
  const layoutButton = (name) =>
    page
      .getByRole("group", { name: "布局", exact: true })
      .getByRole("button", { name, exact: true });
  const chooseLayout = (name) => layoutButton(name).click();
  const phoneNav = page.getByRole("navigation", { name: "底部导航" });
  const phoneTab = (name) =>
    phoneNav.getByRole("button", { name, exact: true });
  const phoneDisplay = page.getByRole("button", { name: "显示", exact: true });
  const displaySheet = page.getByRole("dialog", { name: "显示", exact: true });
  const applyDisplay = async () => {
    await displaySheet
      .getByRole("button", { name: "应用", exact: true })
      .click();
    await page.locator("dialog.mobileSheet").waitFor({ state: "detached" });
  };
  const mobileLayout = (name) =>
    displaySheet.getByRole("button", { name, exact: true });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.DAYFLOW_LOCAL_URL);
  const theme = page.getByRole("combobox", { name: "Theme", exact: true });
  const canvas = () =>
    page.locator("html").evaluate((el) => getComputedStyle(el).backgroundColor);
  await theme.waitFor();
  await page.emulateMedia({ colorScheme: "dark" });
  const night = await canvas();
  await theme.selectOption("light");
  const day = await canvas();
  assert.notEqual(day, night);
  await page.emulateMedia({ colorScheme: "light" });
  await theme.selectOption("dark");
  await page.reload();
  await theme.waitFor();
  assert.equal(await theme.inputValue(), "dark");
  assert.equal(await canvas(), night);
  await theme.selectOption("system");
  assert.equal(await canvas(), day);
  await page.emulateMedia({ colorScheme: "dark" });
  assert.equal(await canvas(), night);
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByLabel("Interface language").click();
  // Navigation can resize by drag/keyboard and remembers desktop collapse and width.
  const separator = page.getByRole("separator", { name: "调整侧边栏宽度" });
  const grip = await separator.boundingBox();
  await page.mouse.move(grip.x + 3, 100);
  await page.mouse.down();
  await page.mouse.move(300, 100, { steps: 5 });
  await page.mouse.up();
  assert.equal(await separator.getAttribute("aria-valuenow"), "300");
  await separator.press("ArrowLeft");
  assert.equal(await separator.getAttribute("aria-valuenow"), "290");
  await page.getByRole("button", { name: "关闭侧边栏", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "打开侧边栏", exact: true }).waitFor();
  assert.equal(await page.locator("aside").isVisible(), false);
  await page.getByRole("button", { name: "打开侧边栏", exact: true }).click();
  assert.equal(await separator.getAttribute("aria-valuenow"), "290");
  await separator.press("Home");
  await separator.press("ArrowRight");
  await separator.press("ArrowRight");
  await separator.press("ArrowRight");
  await page.locator(".toolbarSearch").waitFor();
  await page.keyboard.press("/");
  await page.locator(".toolbarSearch:focus").waitFor();
  await page.getByRole("button", { name: "今天", exact: true }).first().click();
  for (const file of [
    "/favicon.svg",
    "/favicon-32.png",
    "/apple-touch-icon.png",
  ]) {
    const response = await page.request.get(
      new URL(file, process.env.DAYFLOW_LOCAL_URL).href,
    );
    assert.equal(response.status(), 200);
    assert.match(response.headers()["content-type"], /image/);
  }
  await page.getByRole("button", { name: "新建任务" }).click();
  assert.equal(
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "English" })
      .count(),
    0,
  );
  await page.getByLabel("名称", { exact: true }).fill("Review report 13:45");
  await page.getByLabel("持续时长（分钟）").fill("45");
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Berlin",
  }).format(new Date());
  await page.getByLabel("计划日期", { exact: true }).fill(today);
  const timeTrigger = page.getByRole("button", {
    name: "选择时间",
    exact: true,
  });
  await timeTrigger.click();
  await page
    .getByRole("group", { name: "时", exact: true })
    .getByRole("button", { name: "14", exact: true })
    .click();
  await page
    .getByRole("group", { name: "分", exact: true })
    .getByRole("button", { name: "00", exact: true })
    .click();
  assert.equal(await page.locator(".timePopover").count(), 0);
  assert.equal(
    await page.getByLabel("开始时间", { exact: true }).inputValue(),
    "14:00",
  );
  await timeTrigger.click();
  await timeTrigger.press("Escape");
  assert.equal(await page.locator(".timePopover").count(), 0);
  assert.equal(await page.getByRole("dialog").count(), 1);
  await timeTrigger.click();
  await page.getByLabel("名称", { exact: true }).click();
  assert.equal(await page.locator(".timePopover").count(), 0);
  await timeTrigger.click();
  await page
    .locator(".timePopover")
    .getByRole("button", { name: "完成", exact: true })
    .click();
  assert.equal(await page.locator(".timePopover").count(), 0);
  await page.getByLabel("截止日期").fill(today);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "添加任务", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const [task] = await cli("list", "task");
  assert.equal(task.data.title, "Review report");
  await page.getByRole("button", { name: "日历" }).first().click();
  await page
    .locator(".slot")
    .filter({ hasText: "14:00 – 14:45" })
    .getByText("Review report")
    .waitFor();
  await page
    .locator(".slot")
    .filter({ hasText: "截止" })
    .getByText("Review report")
    .waitFor();
  await cli(
    "create",
    JSON.stringify({
      kind: "block",
      task: task.id,
      start: "2026-12-01T08:00:00Z",
      end: "2026-12-01T09:00:00Z",
    }),
  );
  assert.equal(
    (await cli("agenda", "2026-12-01")).filter(
      (r) => r.data.start === "2026-12-01T08:00:00Z",
    ).length,
    1,
  );
  const edit = await cli(
    "update",
    task.id,
    String(task.revision),
    '{"title":"Reviewed"}',
  );
  await cli("undo", String(edit));
  assert.equal((await cli("list", "task"))[0].data.title, "Review report");
  await page.reload();
  await page.getByRole("button", { name: "修改记录" }).click();
  assert.equal(await page.getByRole("button", { name: "新建任务" }).count(), 0);
  await page.getByRole("button", { name: "已撤销" }).waitFor();
  assert.equal(
    await page.locator("article .taskline").count(),
    (await cli("history")).filter((h) => !h.reverses).length,
  );
  await cli("idea", "Phone capture");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await phoneTab("收件箱").click();
  assert.equal(await page.locator("aside").isVisible(), false);
  await page.getByText("Phone capture").waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1360, height: 860 });
  const project = await cli(
    "create",
    JSON.stringify({ kind: "project", title: "Release", status: "doing" }),
  );
  const [current] = await cli("list", "task");
  await cli(
    "update",
    task.id,
    String(current.revision),
    JSON.stringify({ project: project.id, status: "doing", priority: "high" }),
  );
  const child = await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Proofread",
      parent: task.id,
      project: project.id,
      status: "done",
    }),
  );
  const [progress] = await cli("progress", project.id);
  assert.equal(progress.total, 1);
  assert.equal(progress.done, 1);
  await page.reload();
  await page.getByRole("button", { name: "所有任务" }).click();
  await page.getByText("Proofread", { exact: true }).waitFor();
  const other = await cli(
    "create",
    JSON.stringify({
      kind: "project",
      title: "Other project",
      color: "#087e83",
      status: "doing",
    }),
  );
  await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Other task",
      project: other.id,
      status: "done",
      planDate: today,
    }),
  );
  await page.reload();
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await page.getByText("Other task", { exact: true }).waitFor();
  await chooseLayout("表格");
  await page.getByRole("button", { name: "项目", exact: true }).click();
  await page
    .locator(".projectCard")
    .filter({ hasText: "Release" })
    .locator(".projectCardOpen")
    .click();
  await page.setViewportSize({ width: 1360, height: 860 });
  const projectLayout = layoutButton;
  assert.equal(
    await projectLayout("列表").getAttribute("aria-pressed"),
    "true",
  );
  await page.locator(".sectionManager summary").click();
  const nameInput = page.getByLabel("添加版块", { exact: true });
  for (const name of ["Planning", "Delivery"]) {
    await nameInput.fill(name);
    await nameInput.press("Enter");
    await page
      .locator(".sectionManagerRow strong")
      .getByText(name, { exact: true })
      .waitFor();
  }
  const managerRow = (name) =>
    page
      .locator(".sectionManagerRow")
      .filter({ has: page.getByText(name, { exact: true }) });
  await managerRow("Delivery")
    .getByRole("button", { name: "版块前移" })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".sectionManagerRow strong")?.textContent ===
      "Delivery",
  );
  await projectLayout("看板").click();
  const column = (name) =>
    page
      .locator(".kanban article")
      .filter({ has: page.getByRole("heading", { name }) });
  await page
    .locator(".kanban .taskline")
    .filter({ has: page.getByText("Review report", { exact: true }) })
    .dragTo(column(/Planning/), { targetPosition: { x: 90, y: 15 } });
  await column(/Planning/)
    .getByText("Review report", { exact: true })
    .waitFor();
  await managerRow("Planning").getByRole("button", { name: "重命名" }).click();
  await page.getByLabel("重命名", { exact: true }).fill("Ready to ship");
  await page.getByLabel("重命名", { exact: true }).press("Enter");
  await column(/Ready to ship/)
    .getByText("Review report", { exact: true })
    .waitFor();
  await managerRow("Ready to ship")
    .getByRole("button", { name: "移除版块" })
    .click();
  await column(/未分版块/)
    .getByText("Review report", { exact: true })
    .waitFor();
  assert.equal(await page.getByText("Proofread", { exact: true }).count(), 1);
  assert.equal(
    await page.getByRole("button", { name: /筛选与显示/ }).count(),
    0,
  );
  await page.getByRole("group", { name: "筛选与显示", exact: true }).waitFor();
  await page.getByText("Proofread", { exact: true }).waitFor();
  assert.equal(await page.locator(".projectSummary, progress").count(), 0);
  const toolbar = await page.locator(".toolbar").boundingBox();
  const searchBox = await page
    .getByLabel("搜索任务", { exact: true })
    .boundingBox();
  assert.ok(searchBox.x + searchBox.width > toolbar.x + toolbar.width - 2);
  const filterControls = page.getByRole("group", {
    name: "筛选与显示",
    exact: true,
  });
  const controlTops = await filterControls
    .locator("select, input, button")
    .evaluateAll((es) => es.map((el) => el.getBoundingClientRect().top));
  assert.ok(Math.max(...controlTops) - Math.min(...controlTops) < 1);
  await filterControls.getByLabel("状态", { exact: true }).selectOption("todo");
  await page
    .getByRole("heading", { name: "没有匹配的任务", exact: true })
    .waitFor();
  await page
    .locator(".taskline")
    .filter({ hasText: "Review report" })
    .waitFor({ state: "hidden" });
  assert.equal(
    await page
      .locator(".taskline")
      .filter({ hasText: "Review report" })
      .count(),
    0,
  );
  await filterControls.getByLabel("状态", { exact: true }).selectOption("");
  await page
    .getByRole("button", { name: "编辑项目 · Release", exact: true })
    .click();
  await page.getByLabel("项目颜色").selectOption("#7549a9");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await projectLayout("日历").click();
  for (const selector of [".timedEvent .slot", ".deadlineChip"]) {
    const event = page
      .locator(selector)
      .filter({ hasText: "Review report" })
      .first();
    assert.equal(
      await event.evaluate((el) => getComputedStyle(el).borderLeftColor),
      "rgb(117, 73, 169)",
    );
  }
  await page
    .locator(".planner .slot")
    .filter({ hasText: "Review report" })
    .first()
    .waitFor();
  assert.equal(
    await page
      .locator(".planner .slot")
      .filter({ hasText: "Other task" })
      .count(),
    0,
  );
  const colorDot = page
    .locator(".sideProjectRow")
    .filter({ hasText: "Release" })
    .locator(".projectDot");
  await separator.press("Home");
  assert.ok(
    await page
      .locator(".sideProjectRow")
      .filter({ hasText: "Release" })
      .locator(".projectName")
      .evaluate((el) => el.getBoundingClientRect().width > 40),
  );
  assert.ok(
    await page
      .locator("aside")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await separator.press("ArrowRight");
  await separator.press("ArrowRight");
  await separator.press("ArrowRight");
  assert.equal(
    await colorDot.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(117, 73, 169)",
  );
  // Project administration lives in Projects and keeps archive confirmation.
  await page.getByRole("button", { name: "项目", exact: true }).click();
  page.once("dialog", (d) => d.accept());
  await page
    .locator(".projectCard")
    .filter({ hasText: "Release" })
    .getByRole("button", { name: "归档项目", exact: true })
    .click();
  await page
    .locator(".projectCard")
    .filter({ hasText: "Release" })
    .waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  assert.equal(await layoutButton("表格").getAttribute("aria-pressed"), "true");
  await page.getByText("Other task", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Review report", { exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "项目", exact: true }).click();
  await page.getByLabel("已归档项目").check();
  await page
    .locator(".projectCard")
    .filter({ hasText: "Release" })
    .locator(".projectCardOpen")
    .click();
  await page.getByRole("button", { name: "恢复项目", exact: true }).click();
  await page
    .getByRole("button", { name: "编辑项目 · Release", exact: true })
    .waitFor();
  assert.equal(
    await projectLayout("日历").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(await page.getByLabel("显示已完成").count(), 0);
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await chooseLayout("列表");
  await page.getByLabel("优先级", { exact: true }).selectOption("high");
  await page.getByRole("button", { name: "保存视图", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("Focus");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("button", { name: "Focus" }).click();
  await page.getByText("Review report", { exact: true }).waitFor();
  assert.equal(await page.getByText("Proofread", { exact: true }).count(), 0);
  await page
    .getByRole("button", { name: "日历", exact: false })
    .first()
    .click();
  const otherEvent = page
    .locator(".planner .slot")
    .filter({ hasText: "Other task" })
    .first();
  assert.equal(
    await otherEvent.evaluate((el) => getComputedStyle(el).borderLeftColor),
    "rgb(8, 126, 131)",
  );
  await page.getByRole("button", { name: "安排时间" }).first().click();
  await page.getByLabel("开始", { exact: true }).fill("2026-12-03T09:00");
  await page.getByLabel("结束", { exact: true }).fill("2026-12-03T10:00");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(
    (await cli("agenda", "2026-12-03")).filter(
      (row) =>
        Date.parse(row.data.start) === Date.parse("2026-12-03T08:00:00Z") &&
        Date.parse(row.data.end) === Date.parse("2026-12-03T09:00:00Z"),
    ).length,
    1,
  );
  assert.equal(
    (await cli("agenda", "2026-12-01")).filter(
      (r) => r.data.start === "2026-12-01T08:00:00Z",
    ).length,
    1,
  );
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("名称", { exact: true })
    .fill("Prototype 每天 明天 14:15 45分钟 #Release @desk p2");
  await dialog.getByLabel("版块", { exact: true }).fill("Build");
  await dialog.getByRole("textbox", { name: "添加子任务" }).fill("Check draft");
  await dialog.getByRole("button", { name: "添加任务", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const [prototype] = await cli("list", "task", "Prototype");
  assert.equal(prototype.data.project, project.id);
  assert.equal(prototype.data.rank, "p2");
  assert.equal(
    (await cli("list", "task", "Check draft"))[0].data.parent,
    prototype.id,
  );
  await chooseLayout("看板");
  await page.getByLabel("分组", { exact: true }).selectOption("status");
  const source = page
    .locator(".kanban .taskline")
    .filter({ has: page.getByText("Prototype", { exact: true }) });
  await source.dragTo(
    page
      .locator(".kanban article")
      .filter({ has: page.getByRole("heading", { name: /进行中/ }) }),
  );
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".kanban article")].some(
      (a) =>
        a.querySelector("h2")?.textContent.includes("进行中") &&
        a.textContent.includes("Prototype"),
    ),
  );
  await chooseLayout("表格");
  await page.locator("tbody tr").filter({ hasText: "Prototype" }).waitFor();
  await chooseLayout("日历");
  await page.locator(".planner select").selectOption("week");
  await page.locator(".planner input[type=date]").fill(prototype.data.planDate);
  const timed = page.locator(".timedEvent").filter({ hasText: "Prototype" });
  await timed.waitFor();
  const box = await timed.boundingBox();
  assert.ok(box.height >= 46 && box.height <= 50);
  await page.getByRole("button", { name: "今天", exact: true }).first().click();
  await chooseLayout("看板");
  await page.locator(".kanban").waitFor();
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await chooseLayout("表格");
  await page
    .locator("tbody tr")
    .filter({ hasText: "Prototype" })
    .locator("td")
    .nth(2)
    .click();
  assert.equal(
    await page
      .getByRole("dialog")
      .getByLabel("名称", { exact: true })
      .inputValue(),
    "Prototype",
  );
  await page.getByRole("button", { name: "复制任务", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const copies = await cli("list", "task", "Prototype");
  assert.equal(copies.length, 2);
  const copy = copies.find((r) => r.id !== prototype.id);
  assert.ok(
    (await cli("list", "task", "Check draft")).some(
      (r) => r.data.parent === copy.id,
    ),
  );
  const [copyHistory] = await cli("history");
  await cli("undo", String(copyHistory.id));
  await chooseLayout("日历");
  const quick2 = await cli(
    "quick",
    "Overlap " + prototype.data.planDate + " 14:30 30m",
  );
  await page.reload();
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await page.locator(".planner input[type=date]").fill(prototype.data.planDate);
  const widths = await page
    .locator(".timedEvent")
    .filter({ hasText: /Prototype|Overlap/ })
    .evaluateAll((es) => es.map((el) => el.style.width));
  assert.deepEqual(widths.sort(), ["50%", "50%"]);
  const overlap = page.locator(".timedEvent").filter({ hasText: "Overlap" });
  await overlap
    .locator(".slot")
    .dragTo(
      page
        .locator(
          `.plannerDays article[data-date="${prototype.data.planDate}"] .timeGrid`,
        )
        .getByRole("button", { name: "10:00", exact: true }),
      { targetPosition: { x: 10, y: 3 } },
    );
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".timedEvent .slot")].some(
      (e) =>
        e.textContent.includes("Overlap") &&
        e.textContent.includes("10:00 – 10:30"),
    ),
  );
  const resize = overlap.locator(".resize");
  await resize.scrollIntoViewIfNeeded();
  const handle = await resize.boundingBox();
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2 + 32,
    { steps: 4 },
  );
  await page.mouse.up();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".timedEvent .slot")].some(
      (e) =>
        e.textContent.includes("Overlap") &&
        e.textContent.includes("10:00 – 11:00"),
    ),
  );
  const latest = (await cli("list", "task", "Prototype"))[0];
  const change = await cli("complete", latest.id, String(latest.revision));
  assert.ok(
    (await cli("list", "task", "Prototype"))[0].data.planDate >
      prototype.data.planDate,
  );
  await cli("undo", String(change));
  assert.equal(
    (await cli("list", "task", "Prototype"))[0].data.planDate,
    prototype.data.planDate,
  );
  await page.getByLabel("未来重复日期").check();
  await page.locator(".planner select").selectOption("month");
  await page
    .locator(".forecast")
    .filter({ hasText: "Prototype" })
    .first()
    .waitFor();
  const alertTask = await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Reminder QA",
      reminder: "15",
      status: "todo",
    }),
  );
  const ms = Date.now();
  await cli(
    "create",
    JSON.stringify({
      kind: "block",
      task: alertTask.id,
      start: new Date(ms + 300000).toISOString(),
      end: new Date(ms + 3600000).toISOString(),
    }),
  );
  await page.reload();
  await page
    .locator(".reminders")
    .getByRole("button", { name: "Reminder QA" })
    .waitFor();
  await page.getByRole("button", { name: "知道了" }).click();
  await page.locator(".reminders").waitFor({ state: "hidden" });
  const yesterday = new Date(Date.parse(today + "T12:00:00Z") - 86400000)
    .toISOString()
    .slice(0, 10);
  await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Overdue UX QA",
      planDate: yesterday,
      status: "todo",
    }),
  );
  await page.reload();
  await chooseLayout("列表");
  await page
    .locator(".taskGroups article")
    .filter({ has: page.getByRole("heading", { name: /逾期/ }) })
    .getByText("Overdue UX QA", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "即将到来", exact: true }).click();
  assert.match(
    await page.locator(".taskGroups h2").first().textContent(),
    /逾期/,
  );
  await page.getByText("Overdue UX QA", { exact: true }).waitFor();
  // Tasks completed on an earlier day leave Today and Upcoming instead of piling up as overdue.
  await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Done yesterday QA",
      planDate: yesterday,
      status: "done",
      completedAt: yesterday + "T10:00:00Z",
    }),
  );
  await page.reload();
  await page.getByRole("button", { name: "即将到来", exact: true }).click();
  await page.getByText("Overdue UX QA", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Done yesterday QA", { exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "今天", exact: true }).first().click();
  await page.getByText("Overdue UX QA", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Done yesterday QA", { exact: true }).count(),
    0,
  );
  // Overdue work can be moved to today in one step, like Todoist's "Reschedule".
  await page.getByRole("button", { name: "全部改到今天", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "改到今天" }).waitFor();
  assert.equal(
    (await cli("list", "task", "Overdue UX QA"))[0].data.planDate,
    today,
  );
  // Daily capture → future plan → completion → undo, with an isolated database.
  await page.getByRole("button", { name: "今天", exact: true }).first().click();
  await chooseLayout("列表");
  await page
    .getByLabel("快速记录", { exact: true })
    .fill("Flow QA 明天 10:00 45分钟 p1");
  await page.locator(".capturePreview").filter({ hasText: "P1" }).waitFor();
  await page.locator(".capture button").click();
  await page.getByRole("status").filter({ hasText: "已添加到" }).waitFor();
  const [flowTask] = await cli("list", "task", "Flow QA");
  assert.equal(flowTask.data.duration, "45");
  assert.equal(flowTask.data.rank, "p1");
  assert.equal(
    (await cli("list", "block")).filter((r) => r.data.task === flowTask.id)
      .length,
    1,
  );
  await page.getByRole("button", { name: "即将到来", exact: true }).click();
  const flowRow = page.locator(".taskline").filter({ hasText: "Flow QA" });
  await flowRow.getByRole("button", { name: "完成任务", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "任务已完成" }).waitFor();
  await flowRow
    .getByRole("button", { name: "重新打开任务", exact: true })
    .waitFor();
  assert.equal(await flowRow.count(), 1);
  await page
    .getByRole("status")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await flowRow.waitFor();
  assert.equal((await cli("list", "task", "Flow QA"))[0].data.status, "todo");
  await page.getByLabel("搜索任务", { exact: true }).fill("no-match-qa");
  await page.getByRole("heading", { name: "没有匹配的任务" }).waitFor();
  await page
    .locator(".emptyState")
    .getByRole("button", { name: "清除筛选" })
    .click();
  await flowRow.waitFor();
  // Project calendar completes the task, retains every block and opens task details.
  const [flowCurrent] = await cli("list", "task", "Flow QA");
  await cli(
    "update",
    flowCurrent.id,
    String(flowCurrent.revision),
    JSON.stringify({
      project: project.id,
      due: flowCurrent.data.planDate + "T17:00:00Z",
    }),
  );
  await cli(
    "create",
    JSON.stringify({
      kind: "block",
      task: flowCurrent.id,
      start: flowCurrent.data.planDate + "T12:00:00Z",
      end: flowCurrent.data.planDate + "T12:30:00Z",
    }),
  );
  await page.evaluate(
    (projectId) =>
      localStorage.setItem(
        "dayflow-display",
        JSON.stringify({ [projectId]: { showDone: false } }),
      ),
    project.id,
  );
  await page.reload();
  await page.locator(".sideProjectLink").filter({ hasText: "Release" }).click();
  await projectLayout("日历").click();
  await page.getByLabel("日历范围").selectOption("week");
  await page
    .locator(".planner input[type=date]")
    .fill(flowCurrent.data.planDate);
  const calendarViewport = page.locator(".plannerDays");
  const datePicker = page.locator(".planner input[type=date]");
  await datePicker.fill("2026-12-07"); // Monday, solely for checking the Sunday/Monday join.
  await calendarViewport.hover();
  const metrics = await calendarViewport.evaluate((el) => ({
    left: el.scrollLeft,
    top: el.scrollTop,
    stride: el.querySelector("article").getBoundingClientRect().width + 1,
  }));
  await page.mouse.wheel(metrics.stride / 2, 0);
  await page.waitForFunction(
    (left) =>
      Math.abs(document.querySelector(".plannerDays").scrollLeft - left) < 2,
    metrics.left + metrics.stride / 2,
  );
  assert.equal(await datePicker.inputValue(), "2026-12-07");
  await page.mouse.wheel(metrics.stride, 0);
  await page.waitForFunction(
    () =>
      document.querySelector(".planner input[type=date]").value ===
      "2026-12-08",
  );
  // The view can stop mid-column on Tuesday, with no gesture threshold or snapping.
  const fraction = await calendarViewport.evaluate((el) => {
    const day = el.querySelector('article[data-date="2026-12-08"]');
    return day.getBoundingClientRect().left - el.getBoundingClientRect().left;
  });
  assert.ok(fraction < 52 && fraction > 52 - metrics.stride);
  await page.mouse.wheel(5 * metrics.stride, 0);
  await page.waitForFunction(
    () =>
      document.querySelector(".planner input[type=date]").value ===
      "2026-12-13",
  );
  const columnGap = await calendarViewport.evaluate((el) => {
    const sunday = el
      .querySelector('article[data-date="2026-12-13"]')
      .getBoundingClientRect();
    const monday = el
      .querySelector('article[data-date="2026-12-14"]')
      .getBoundingClientRect();
    return monday.left - sunday.right;
  });
  assert.ok(Math.abs(columnGap - 1) < 1);
  // Refill the bounded strip without moving the visible day, fractional position or vertical time.
  const startBeforeExtend = await calendarViewport.evaluate(
    (el) => el.querySelector("article").dataset.date,
  );
  await page.mouse.wheel(5 * metrics.stride, 0);
  await page.waitForFunction(
    () =>
      document.querySelector(".planner input[type=date]").value ===
      "2026-12-18",
  );
  const beforeRebase = await calendarViewport.evaluate((el) => ({
    left: el
      .querySelector('article[data-date="2026-12-18"]')
      .getBoundingClientRect().left,
    start: el.querySelector("article").dataset.date,
  }));
  await page.waitForFunction(
    (start) =>
      document.querySelector(".plannerDays article").dataset.date !== start,
    startBeforeExtend,
  );
  const afterRebase = await calendarViewport.evaluate((el) => ({
    left: el
      .querySelector('article[data-date="2026-12-18"]')
      .getBoundingClientRect().left,
    top: el.scrollTop,
    count: el.querySelectorAll("article").length,
  }));
  assert.ok(Math.abs(afterRebase.left - beforeRebase.left) < 2);
  assert.equal(afterRebase.top, metrics.top);
  assert.equal(afterRebase.count, 35);
  await page.mouse.wheel(-metrics.stride / 2, 0);
  await page.waitForFunction(
    () =>
      document.querySelector(".planner input[type=date]").value ===
      "2026-12-18",
  );
  const beforeVertical = await datePicker.inputValue();
  await page.mouse.wheel(0, -160);
  assert.equal(await datePicker.inputValue(), beforeVertical);
  await page.setViewportSize({ width: 390, height: 844 });
  await phoneDisplay.click();
  await mobileLayout("日历").click();
  await applyDisplay();
  await page.locator(".plannerDays.agenda").waitFor();
  await datePicker.fill(beforeVertical);
  await phoneDisplay.click();
  await displaySheet.getByLabel("日历范围").selectOption("week");
  await applyDisplay();
  await page.waitForFunction(
    () =>
      Math.abs(
        document.querySelector(".plannerDays article").getBoundingClientRect()
          .width - 95,
      ) < 0.1,
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.equal(await datePicker.inputValue(), beforeVertical);
  // Native touch/scrollbar scrolling follows the same scroll path on narrow screens.
  await calendarViewport.evaluate((el) => {
    el.scrollLeft += 95.5;
  });
  await page.waitForFunction(
    () =>
      document.querySelector(".planner input[type=date]").value ===
      "2026-12-19",
  );
  await page.setViewportSize({ width: 1360, height: 860 });
  await datePicker.fill(flowCurrent.data.planDate);
  assert.ok(
    Number.parseFloat(
      await page
        .locator(".calendarTaskCard")
        .first()
        .evaluate((el) => getComputedStyle(el).borderRadius),
    ) > 0,
  );
  const flowEvents = page
    .locator(".timedEvent .calendarTaskCard")
    .filter({ hasText: "Flow QA" });
  assert.equal(await flowEvents.count(), 2);
  await flowEvents
    .first()
    .getByRole("button", { name: "完成任务", exact: true })
    .click();
  await page.getByRole("status").filter({ hasText: "任务已完成" }).waitFor();
  assert.equal(await flowEvents.count(), 2);
  for (const card of await flowEvents.all()) {
    await card
      .getByRole("button", { name: "重新打开任务", exact: true })
      .waitFor();
    assert.match(
      await card
        .locator("strong")
        .evaluate((el) => getComputedStyle(el).textDecorationLine),
      /line-through/,
    );
  }
  assert.equal(await page.getByRole("dialog").count(), 0);
  await flowEvents
    .first()
    .getByRole("button", { name: /Flow QA/ })
    .click();
  await page.getByRole("dialog", { name: "任务", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("dialog")
      .getByLabel("名称", { exact: true })
      .inputValue(),
    "Flow QA",
  );
  assert.equal(
    await page.getByRole("dialog").locator(".slotEditor").count(),
    2,
  );
  const taskDialog = page.getByRole("dialog");
  const titleControl = taskDialog.getByLabel("名称", { exact: true });
  const descControl = taskDialog.getByLabel("描述", { exact: true });
  for (const field of [
    titleControl,
    descControl,
    taskDialog.getByLabel("版块", { exact: true }),
  ]) {
    assert.equal(
      await field.evaluate((el) => getComputedStyle(el).borderTopStyle),
      "solid",
    );
    assert.equal(
      await field.evaluate((el) => getComputedStyle(el).borderRadius),
      "7px",
    );
  }
  await titleControl.focus();
  const titleFocus = await titleControl.evaluate((el) => ({
    border: getComputedStyle(el).borderTopColor,
    shadow: getComputedStyle(el).boxShadow,
  }));
  await descControl.focus();
  assert.deepEqual(
    await descControl.evaluate((el) => ({
      border: getComputedStyle(el).borderTopColor,
      shadow: getComputedStyle(el).boxShadow,
    })),
    titleFocus,
  );

  await page
    .getByRole("dialog")
    .getByRole("button", { name: "取消", exact: true })
    .first()
    .click();
  for (const mode of ["three", "month", "agenda"]) {
    await page.getByLabel("日历范围").selectOption(mode);
    const cards = page
      .locator(".calendarTaskCard")
      .filter({ hasText: "Flow QA" });
    await cards
      .first()
      .getByRole("button", { name: "重新打开任务", exact: true })
      .waitFor();
    await cards
      .first()
      .getByRole("button", { name: /Flow QA/ })
      .click();
    await page.getByRole("dialog", { name: "任务", exact: true }).waitFor();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "取消", exact: true })
      .first()
      .click();
  }
  for (const layout of ["列表", "看板", "表格"]) {
    await projectLayout(layout).click();
    const item = page
      .locator(layout === "表格" ? "tbody tr" : ".taskline")
      .filter({ hasText: "Flow QA" });
    await item
      .getByRole("button", { name: "重新打开任务", exact: true })
      .waitFor();
    const title = item.locator(
      layout === "表格" ? ".taskTitleButton" : ".item strong",
    );
    assert.match(
      await title.evaluate((el) => getComputedStyle(el).textDecorationLine),
      /line-through/,
    );
  }
  await page.reload();
  await page.locator(".sideProjectLink").filter({ hasText: "Release" }).click();
  const retained = page.locator("tbody tr").filter({ hasText: "Flow QA" });
  await retained
    .getByRole("button", { name: "重新打开任务", exact: true })
    .click();
  await retained
    .getByRole("button", { name: "完成任务", exact: true })
    .waitFor();
  assert.equal((await cli("list", "task", "Flow QA"))[0].data.status, "todo");
  await page.getByRole("button", { name: "收件箱", exact: true }).click();
  await page.getByLabel("记录类型").selectOption("idea");
  await page.getByLabel("快速记录", { exact: true }).fill("UX idea QA");
  await page.locator(".capture button").click();
  await page
    .locator(".ideaList")
    .getByText("UX idea QA", { exact: true })
    .waitFor();
  assert.equal((await cli("list", "idea", "UX idea QA")).length, 1);
  const inboxDesktopLayout = await page
    .locator(".projectLayouts [aria-pressed=true]")
    .innerText();
  const inboxDesktopSort = await page
    .getByLabel("排序", { exact: true })
    .inputValue();
  const noPageOverflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.setViewportSize({ width: 390, height: 844 });
  await phoneNav.waitFor();
  assert.equal(
    await page.locator(".toolbar, .projectLayouts, .capture").count(),
    0,
  );
  assert.equal(await phoneTab("收件箱").getAttribute("aria-current"), "page");
  assert.ok(await noPageOverflow());

  // Stage view changes, cancel, then apply real filters against an inbox task.
  await page.locator(".fab").click();
  await page
    .getByRole("dialog", { name: "添加", exact: true })
    .getByRole("button", { name: "快速记录" })
    .click();
  const captureSheet = page.getByRole("dialog", { name: "快速记录" });
  await captureSheet.getByLabel("记录类型").selectOption("task");
  await captureSheet
    .getByLabel("快速记录", { exact: true })
    .fill("Phone followup tomorrow 14:30 45min p2 @mobile");
  await captureSheet.getByText("45 分钟", { exact: false }).waitFor();
  await captureSheet.getByRole("button", { name: /添加任务/ }).click();
  await captureSheet.waitFor({ state: "hidden" });
  const [phoneTask] = await cli("list", "task", "Phone followup");
  assert.equal(phoneTask.data.duration, "45");
  assert.equal(phoneTask.data.tags, "mobile");

  await phoneDisplay.click();
  await mobileLayout("表格").click();
  await displaySheet.getByLabel("状态", { exact: true }).selectOption("done");
  await page.keyboard.press("Escape");
  await displaySheet.waitFor({ state: "hidden" });
  await page.waitForFunction(() =>
    document.activeElement?.classList.contains("mobileDisplayTrigger"),
  );
  assert.equal(await phoneDisplay.getAttribute("data-filtered"), "false");
  assert.equal(await page.locator(".tableWrap").count(), 0);

  const nativeSheet = page.locator("dialog.mobileSheet");
  assert.equal(await phoneDisplay.locator("svg").count(), 1);
  await phoneDisplay.click();
  assert.equal(
    await nativeSheet.evaluate(
      (element) => getComputedStyle(element).animationName,
    ),
    "sheet-enter",
  );
  assert.ok(
    await nativeSheet.evaluate((element) => {
      element.querySelector(".sheetClose").click();
      return (
        element.open &&
        element.inert &&
        element.dataset.closing === "true" &&
        getComputedStyle(element).animationName === "sheet-exit"
      );
    }),
  );
  await nativeSheet.waitFor({ state: "detached" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await phoneDisplay.click();
  assert.equal(
    await nativeSheet.evaluate(
      (element) => getComputedStyle(element).animationName,
    ),
    "none",
  );
  await displaySheet.getByRole("button", { name: "取消" }).click();
  await nativeSheet.waitFor({ state: "detached" });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await phoneDisplay.click();
  assert.equal(
    await displaySheet.getByLabel("状态", { exact: true }).inputValue(),
    "",
  );
  await displaySheet
    .getByLabel("搜索任务", { exact: true })
    .fill("missing phonex");
  await applyDisplay();
  await page.getByText("没有匹配的任务", { exact: true }).waitFor();
  assert.equal(await phoneDisplay.getAttribute("data-filtered"), "true");
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.getByText("Phone followup", { exact: true }).waitFor();
  await phoneDisplay.click();
  await displaySheet.getByLabel("优先级", { exact: true }).selectOption("high");
  await displaySheet.getByRole("button", { name: "保存视图" }).click();
  const savedView = page.getByRole("dialog", { name: "保存视图" });
  assert.equal(await savedView.getByLabel("优先级").inputValue(), "high");
  await savedView.getByRole("button", { name: "取消" }).click();
  assert.equal(await phoneDisplay.getAttribute("data-filtered"), "false");

  for (const [label, target] of [
    ["看板", ".kanban"],
    ["日历", ".plannerDays.agenda"],
    ["列表", ".taskGroups"],
    ["表格", ".tableWrap"],
  ]) {
    await phoneDisplay.click();
    await mobileLayout(label).click();
    assert.equal(
      await displaySheet.getByLabel("分组", { exact: true }).count(),
      Number(label === "列表" || label === "看板"),
    );
    await displaySheet
      .getByLabel("排序", { exact: true })
      .selectOption("title");
    await applyDisplay();
    await page.locator(target).waitFor();
    assert.ok(await noPageOverflow());
    if (label === "看板" || label === "表格")
      assert.ok(
        await page
          .locator(target)
          .evaluate((el) => el.scrollWidth > el.clientWidth),
      );
  }
  await page.reload();
  await phoneTab("收件箱").click();
  await page.locator(".tableWrap").waitFor();
  await phoneDisplay.click();
  assert.equal(await mobileLayout("表格").getAttribute("aria-pressed"), "true");
  assert.equal(
    await displaySheet.getByLabel("排序", { exact: true }).inputValue(),
    "title",
  );
  await page.mouse.click(5, 5);
  await displaySheet.waitFor({ state: "hidden" });

  await page.setViewportSize({ width: 1360, height: 860 });
  await page.locator(".projectLayouts").waitFor();
  assert.equal(
    await page.locator(".projectLayouts [aria-pressed=true]").innerText(),
    inboxDesktopLayout,
  );
  assert.equal(
    await page.getByLabel("排序", { exact: true }).inputValue(),
    inboxDesktopSort,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".tableWrap").waitFor();

  // Check browse navigation, archives, calendar scope and bilingual layout widths.
  const mainBeforeDrawer = await page.locator("main").boundingBox();
  await phoneTab("浏览").click();
  await page.waitForFunction(() => {
    const drawer = document.querySelector("aside");
    return (
      getComputedStyle(drawer).position === "fixed" &&
      Math.abs(drawer.getBoundingClientRect().left) < 1
    );
  });
  const drawer = page.getByRole("dialog", { name: "浏览" });
  const mobileTheme = drawer.getByLabel("主题", { exact: true });
  await mobileTheme.selectOption("dark");
  assert.equal(await canvas(), night);
  await mobileTheme.selectOption("system");
  const drawerBounds = await drawer.boundingBox();
  assert.equal(drawerBounds.y, 0);
  assert.equal(drawerBounds.height, 844);
  assert.ok(drawerBounds.width <= 390 * 0.85);
  assert.deepEqual(await page.locator("main").boundingBox(), mainBeforeDrawer);
  await page
    .locator(".sidebarBackdrop")
    .click({ position: { x: 375, y: 400 } });
  await drawer.waitFor({ state: "hidden" });
  await phoneTab("浏览").click();
  await drawer.getByRole("button", { name: "项目", exact: true }).click();
  await phoneDisplay.click();
  assert.equal(
    await displaySheet.getByRole("group", { name: "布局" }).count(),
    0,
  );
  await displaySheet.getByLabel("已归档项目").check();
  await applyDisplay();
  assert.equal(await phoneDisplay.getAttribute("data-filtered"), "true");
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.locator(".fab").click();
  await page.getByRole("dialog", { name: "所属项目" }).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();
  await phoneTab("浏览").click();
  await drawer
    .locator(".sideProjectLink")
    .filter({ hasText: "Release" })
    .click();
  await page.locator(".plannerDays.week").waitFor();
  await phoneTab("日历").click();
  await page.locator(".plannerDays.agenda").waitFor();
  assert.equal(await page.locator(".planner select").count(), 0);
  await phoneDisplay.click();
  await displaySheet.getByLabel("日历范围").selectOption("three");
  await applyDisplay();
  await page.locator(".plannerDays.three").waitFor();
  await phoneTab("今天").click();
  await phoneDisplay.click();
  await mobileLayout("日历").click();
  assert.equal(await displaySheet.getByLabel("日历范围").count(), 0);
  await applyDisplay();
  await page.locator(".plannerDays.singleDay").waitFor();
  await phoneTab("日历").click();
  await page.locator(".plannerDays.three").waitFor();
  await page.locator(".fab").click();
  await page
    .getByRole("dialog", { name: "添加", exact: true })
    .getByRole("button", { name: "安排时间" })
    .click();
  await page
    .getByRole("dialog", { name: "时间块" })
    .getByRole("button", { name: "取消" })
    .click();

  for (const locale of ["zh", "en"]) {
    if (locale === "en") {
      await phoneTab("浏览").click();
      await drawer.getByRole("button", { name: "界面语言" }).click();
      await page
        .getByRole("dialog", { name: "Browse" })
        .getByRole("button", { name: "Close sidebar" })
        .click();
    }
    const nav = page.getByRole("navigation", {
      name: locale === "zh" ? "底部导航" : "Bottom navigation",
    });
    assert.equal(
      await page.locator("html").getAttribute("lang"),
      locale === "zh" ? "zh-CN" : "en",
    );
    await nav
      .getByRole("button", {
        name: locale === "zh" ? "日历" : "Calendar",
        exact: true,
      })
      .click();
    assert.match(
      await page.locator(".mobileCalendarDate span").innerText(),
      locale === "zh" ? /月.*日/ : /^[A-Za-z]+\s+\d/,
    );
    const display = page.getByRole("button", {
      name: locale === "zh" ? "显示" : "Display",
      exact: true,
    });
    const sheet = page.getByRole("dialog", {
      name: locale === "zh" ? "显示" : "Display",
    });
    const apply = sheet.getByRole("button", {
      name: locale === "zh" ? "应用" : "Apply",
    });
    for (const width of [320, 390, 430, 800]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await noPageOverflow());
      assert.equal(Math.round((await nav.boundingBox()).width), width);
      await display.click();
      await apply.waitFor();
      const bounds = await apply.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
      await apply.click();
      await nativeSheet.waitFor({ state: "detached" });
    }
    await page.setViewportSize({ width: 320, height: 844 });
    await page.keyboard.press("/");
    const field = sheet.getByRole("searchbox");
    await field.waitFor();
    await page.waitForFunction(() =>
      document.activeElement?.classList.contains("mobileSearchInput"),
    );
    // A reduced viewport models the space left by an onscreen keyboard.
    await page.setViewportSize({ width: 320, height: 370 });
    await field.fill("Flow QA");
    assert.ok(
      (await apply.boundingBox()).y + (await apply.boundingBox()).height <= 370,
    );
    await apply.click();
    await nativeSheet.waitFor({ state: "detached" });
    await page.getByText("Flow QA", { exact: true }).first().waitFor();
  }
  await page
    .getByRole("navigation", { name: "Bottom navigation" })
    .getByRole("button", { name: "Browse" })
    .click();
  await page
    .getByRole("dialog", { name: "Browse" })
    .getByRole("button", { name: "Interface language" })
    .click();
  await drawer.getByRole("button", { name: "关闭侧边栏", exact: true }).click();
  await page.setViewportSize({ width: 1360, height: 860 });
  assert.deepEqual(errors, []);
  // Persist a same-section reorder across board/list, reload, and undo.
  await page.setViewportSize({ width: 1360, height: 860 });
  const reorderProject = await cli(
    "create",
    JSON.stringify({
      kind: "project",
      title: "Reorder QA",
      sections: "Queue\nElsewhere",
    }),
  );
  const reorderRows = [];
  for (const name of ["A", "B", "C"])
    reorderRows.push(
      await cli(
        "create",
        JSON.stringify({
          kind: "task",
          title: "Reorder " + name,
          project: reorderProject.id,
          section: "Queue",
          status: "todo",
        }),
      ),
    );
  const reorderChild = await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Reorder child",
      project: reorderProject.id,
      section: "Queue",
      parent: reorderRows[1].id,
      status: "todo",
    }),
  );
  const outside = await cli(
    "create",
    JSON.stringify({
      kind: "task",
      title: "Reorder outside",
      project: reorderProject.id,
      section: "Elsewhere",
      status: "todo",
    }),
  );
  await page.reload();
  await page
    .locator(".sideProjectLink")
    .filter({ hasText: "Reorder QA" })
    .click();
  await chooseLayout("看板");
  const queue = page
    .locator(".kanban article")
    .filter({ has: page.getByRole("heading", { name: /^Queue/ }) });
  const taskRow = (i) => page.locator(`[data-task-id="${reorderRows[i].id}"]`);
  const assertOrder = async (ids) => {
    await page.waitForFunction(
      ({ ids }) =>
        JSON.stringify(
          [...document.querySelectorAll(".taskline[data-task-id]")]
            .map((r) => r.dataset.taskId)
            .filter((id) => ids.includes(id)),
        ) === JSON.stringify(ids),
      { ids },
    );
  };
  await taskRow(2).dragTo(taskRow(0), {
    sourcePosition: { x: 80, y: 20 },
    targetPosition: { x: 80, y: 3 },
  });
  await page
    .getByRole("status")
    .filter({ hasText: "任务顺序已保存" })
    .waitFor();
  await assertOrder([reorderRows[2].id, reorderRows[0].id, reorderRows[1].id]);
  assert.equal(
    await page.getByLabel("排序", { exact: true }).inputValue(),
    "manual",
  );
  const stored = await cli("list", "task");
  for (const [index, id] of [
    reorderRows[2].id,
    reorderRows[0].id,
    reorderRows[1].id,
  ].entries())
    assert.equal(
      stored.find((r) => r.id === id).data.position,
      String(index + 1),
    );
  assert.equal(
    stored.find((r) => r.id === reorderChild.id).data.parent,
    reorderRows[1].id,
  );
  assert.equal(
    stored.find((r) => r.id === outside.id).data.position,
    undefined,
  );
  const [orderChange] = await cli("history");
  await page.reload();
  await page
    .locator(".sideProjectLink")
    .filter({ hasText: "Reorder QA" })
    .click();
  await assertOrder([reorderRows[2].id, reorderRows[0].id, reorderRows[1].id]);
  await chooseLayout("列表");
  await assertOrder([reorderRows[2].id, reorderRows[0].id, reorderRows[1].id]);
  await cli("undo", String(orderChange.id));
  await page.reload();
  await page
    .locator(".sideProjectLink")
    .filter({ hasText: "Reorder QA" })
    .click();
  await assertOrder(reorderRows.map((r) => r.id));
  // Keyboard and touch handles perform the same revision-checked reorder.
  await taskRow(2).locator(".taskDragHandle").press("ArrowUp");
  await assertOrder([reorderRows[0].id, reorderRows[2].id, reorderRows[1].id]);
  await page.setViewportSize({ width: 390, height: 844 });
  await taskRow(1).locator(".taskDragHandle").scrollIntoViewIfNeeded();
  const touchGrip = await taskRow(1).locator(".taskDragHandle").boundingBox();
  const touchAnchor = await taskRow(0).boundingBox();
  const touch = await page.context().newCDPSession(page);
  await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: touchGrip.x + 8, y: touchGrip.y + 8 }],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: touchAnchor.x + 80, y: touchAnchor.y + 3 }],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await touch.detach();
  await assertOrder([reorderRows[1].id, reorderRows[0].id, reorderRows[2].id]);
  assert.equal(
    (await cli("list", "task")).find((r) => r.id === reorderRows[1].id).data
      .position,
    "1",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  const backup = await cli("backup");
  const file = join(root, "backup.json");
  await writeFile(file, JSON.stringify(backup));
  await server.close();
  process.env.DAYFLOW_DB_DIR = join(root, "restored");
  server = await createServer({
    server: { port: 0, host: "127.0.0.1", strictPort: false },
    logLevel: "error",
  });
  await start();
  await cli("restore", file);
  assert.deepEqual(
    (await cli("backup")).records.sort((a, b) => a.id.localeCompare(b.id)),
    backup.records.sort((a, b) => a.id.localeCompare(b.id)),
  );
  console.log(
    "Passed single language switch, history summaries, duration, persisted preference, mobile inbox, CLI write/undo, agenda and backup restore.",
  );
} finally {
  await browser?.close();
  await server.close();
}
