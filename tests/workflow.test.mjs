import test from "node:test";
import assert from "node:assert/strict";
import { quickParse, completion, agendaKey } from "../src/workflow.ts";
test("bilingual quick add keeps unknown projects and separates deadlines from planned dates", () => {
  const project = { id: "abc", data: { title: "Lab" } };
  for (const input of [
    "Draft tomorrow 14:30 for 45m #Lab @work p2 {2026-12-10}",
    "Draft 明天下午2点30分 45分钟 #Lab %work p2 {2026-12-10}",
  ]) {
    const p = quickParse(input, "2026-11-30", [project]);
    assert.equal(p.title, "Draft");
    assert.equal(p.clock, "14:30");
    assert.equal(p.fields.project, "abc");
    assert.equal(p.fields.rank, "p2");
    assert.equal(p.fields.duration, "45");
    assert.equal(p.fields.tags, "work");
    assert.equal(p.fields.planDate, "2026-12-01");
    assert.equal(p.fields.due, "2026-12-10");
  }
  assert.equal(
    quickParse("Review #missing", "2026-11-30", []).title,
    "Review #missing",
  );
});
test("recurrence retains wall clock through DST and preserves deadline", () => {
  const task = {
    id: "t",
    revision: 3,
    data: {
      kind: "task",
      repeat: "weekly",
      planDate: "2026-03-24",
      due: "2026-04-20",
    },
  };
  const block = {
    id: "b",
    revision: 4,
    data: {
      kind: "block",
      task: "t",
      start: "2026-03-24T08:00:00Z",
      end: "2026-03-24T08:45:00Z",
    },
  };
  const [next, slot] = completion(task, [block], "Europe/Berlin", "2026-03-25");
  assert.equal(next.row.data.planDate, "2026-03-31");
  assert.equal(next.row.data.due, task.data.due);
  assert.equal(slot.row.data.start, "2026-03-31T07:00:00.000Z");
  assert.equal(slot.row.data.end, "2026-03-31T07:45:00.000Z");
});
test("monthly recurrence returns to the original month day after February", () => {
  const row = {
    id: "t",
    data: { kind: "task", planDate: "2027-01-31", repeat: "monthly" },
  };
  const feb = completion(row, [], "Europe/Berlin", "2027-01-31")[0].row;
  assert.equal(feb.data.planDate, "2027-02-28");
  assert.equal(
    completion(feb, [], "Europe/Berlin", "2027-02-28")[0].row.data.planDate,
    "2027-03-31",
  );
});
test("quick add understands weekdays and month-day dates", () => {
  // 2026-11-29 is a Sunday.
  const sunday = "2026-11-29";
  const date = (text) => quickParse(text, sunday, []).fields.planDate;
  assert.equal(date("写周报 周五"), "2026-12-04");
  assert.equal(date("写周报 星期日"), "2026-11-29");
  assert.equal(date("下周一 开会"), "2026-11-30");
  assert.equal(date("下周 规划"), "2026-11-30");
  assert.equal(date("Review friday"), "2026-12-04");
  assert.equal(date("Review next tuesday"), "2026-12-01");
  assert.equal(date("12月10日交报告"), "2026-12-10");
  assert.equal(date("交报告 3/2"), "2027-03-02");
  assert.equal(date("交报告 2月30日"), undefined);
  // From a Wednesday, "next Monday" is in the following week and a bare weekday is this week.
  assert.equal(
    quickParse("周五", "2026-12-02", []).fields.planDate,
    "2026-12-04",
  );
  assert.equal(
    quickParse("下周五", "2026-12-02", []).fields.planDate,
    "2026-12-11",
  );
  const weekly = quickParse("站会 每周一 9点", sunday, []);
  assert.equal(weekly.fields.repeat, "weekly");
  assert.equal(weekly.fields.planDate, "2026-11-30");
  assert.equal(weekly.clock, "09:00");
  assert.equal(weekly.title, "站会");
  assert.equal(quickParse("周报整理", sunday, []).title, "周报整理");
  assert.equal(quickParse("周末采购", sunday, []).title, "周末采购");
});
test("agenda ordering puts timed work first, then dated tasks, then priority", () => {
  const zone = "Europe/Berlin";
  const task = (id, data) => ({
    id,
    revision: 1,
    data: { kind: "task", title: id, ...data },
  });
  const rows = [
    task("evening", { planDate: "2026-11-30", rank: "p3" }),
    task("late", { planDate: "2026-11-30" }),
    task("early", { planDate: "2026-11-30" }),
    task("urgent", { planDate: "2026-11-30", rank: "p1" }),
  ];
  const blocks = [
    {
      id: "b1",
      revision: 1,
      data: {
        kind: "block",
        task: "late",
        start: "2026-11-30T17:00:00Z",
        end: "2026-11-30T18:00:00Z",
      },
    },
    {
      id: "b2",
      revision: 1,
      data: {
        kind: "block",
        task: "early",
        start: "2026-11-30T08:00:00Z",
        end: "2026-11-30T09:00:00Z",
      },
    },
  ];
  const order = rows
    .map((r) => [agendaKey(r, blocks, zone), r.id])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, id]) => id);
  assert.deepEqual(order, ["early", "late", "urgent", "evening"]);
});
