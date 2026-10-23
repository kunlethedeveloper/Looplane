// Client scheduler only. The database owns freshness, counters and all spending.
// A stopped/hidden page never starts the next paid chunk. The in-flight request
// may finish safely on the server and its saved cursor is resumed on return.
export function createTrackingRefresher({
  request,
  onUpdate,
  onError,
  isVisible,
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  let stopped = false,
    working = false,
    timer,
    refreshId;
  function later(ms) {
    if (timer !== undefined) cancel(timer);
    if (!stopped) timer = schedule(() => void check(), ms);
  }
  async function check() {
    if (stopped || working) return;
    if (!isVisible()) {
      later(60000);
      return;
    }
    if (timer !== undefined) {
      cancel(timer);
      timer = undefined;
    }
    working = true;
    try {
      const result = await request(refreshId ? { id: refreshId } : {});
      if (stopped) return;
      if (result.id) refreshId = result.id;
      onUpdate(result);
      if (["done", "fresh", "cancelled"].includes(result.status))
        refreshId = undefined;
      later(
        result.status === "pending"
          ? 1500
          : result.status === "busy"
            ? 10000
            : 900000,
      );
    } catch (error) {
      if (!stopped) {
        onError(error);
        later(900000);
      }
    } finally {
      working = false;
    }
  }
  return {
    start() {
      later(300);
    },
    check,
    stop() {
      stopped = true;
      if (timer !== undefined) cancel(timer);
    },
  };
}
