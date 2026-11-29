import test from "node:test";
import assert from "node:assert/strict";
import { instant, localTime, shift } from "../src/model.ts";
test("Berlin date-only, seasonal offsets and missing spring-forward hour", () => {
  const z = "Europe/Berlin";
  assert.equal(instant("2026-03-29", z), "2026-03-29");
  assert.throws(() => instant("2026-03-29T02:30", z), /invalidTime/);
  assert.equal(instant("2026-03-29T09:00", z), "2026-03-29T07:00:00.000Z");
  assert.equal(localTime("2026-12-01T08:00:00Z", z), "2026-12-01T09:00");
  assert.equal(shift("2026-03-29", 1), "2026-03-30");
});
