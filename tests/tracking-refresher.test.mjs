import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrackingRefresher } from "../lib/tracking-refresher.mjs";
function fixture(responses = [{ status: "done" }]) {
  let visible = true,
    id = 0;
  const timers = new Map(),
    calls = [],
    updates = [],
    errors = [];
  const worker = createTrackingRefresher({
    request: async (payload) => {
      calls.push(payload);
      const v = responses.shift() || { status: "fresh" };
      if (v instanceof Error) throw v;
      return v;
    },
    onUpdate: (v) => updates.push(v),
    onError: (e) => errors.push(e.message),
    isVisible: () => visible,
    schedule: (fn, ms) => {
      timers.set(++id, { fn, ms });
      return id;
    },
    cancel: (id) => timers.delete(id),
  });
  return {
    worker,
    calls,
    updates,
    errors,
    timers,
    setVisible: (v) => {
      visible = v;
    },
  };
}
test("automatic refresh resumes the same job and returns to a new check after completing it", async () => {
  const f = fixture([
    { status: "pending", id: "job-1" },
    { status: "done", id: "job-1" },
    { status: "fresh" },
  ]);
  f.worker.start();
  assert.equal(f.calls.length, 0);
  await f.worker.check();
  await f.worker.check();
  await f.worker.check();
  assert.deepEqual(f.calls, [{}, { id: "job-1" }, {}]);
  assert.equal(f.timers.size, 1);
  assert.equal([...f.timers.values()][0].ms, 900000);
});
test("hidden and stopped pages cannot start another chunk or poll in the background", async () => {
  const f = fixture();
  f.setVisible(false);
  await f.worker.check();
  assert.equal(f.calls.length, 0);
  f.setVisible(true);
  await f.worker.check();
  assert.equal(f.calls.length, 1);
  f.worker.stop();
  await f.worker.check();
  assert.equal(f.calls.length, 1);
  assert.equal(f.timers.size, 0);
});
test("focus and manual refresh coalesce while a request is in flight; stopping ignores late results", async () => {
  let finish;
  const updates = [],
    calls = [];
  const worker = createTrackingRefresher({
    request: (p) => {
      calls.push(p);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    onUpdate: (x) => updates.push(x),
    onError: () => {},
    isVisible: () => true,
    schedule: () => 1,
    cancel: () => {},
  });
  const pending = worker.check();
  await worker.check();
  assert.equal(calls.length, 1);
  worker.stop();
  finish({ status: "pending", id: "job-1" });
  await pending;
  assert.equal(updates.length, 0);
});
test("busy workers preserve the job for a bounded retry and failures cannot create a request loop", async () => {
  const f = fixture([
    { status: "busy", id: "job-1" },
    new Error("Try again later"),
  ]);
  await f.worker.check();
  assert.equal([...f.timers.values()][0].ms, 10000);
  await f.worker.check();
  assert.deepEqual(f.calls, [{}, { id: "job-1" }]);
  assert.equal([...f.timers.values()][0].ms, 900000);
  assert.equal(f.errors.length, 1);
});
