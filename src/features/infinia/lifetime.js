// Each visit owns its canvas loops, timers, observers and window subscriptions.
// Do not monkey-patch the browser or stop any effects belonging to the branch dock.
export function lifetime(signal) {
  const loops = new Set(),
    timers = new Set(),
    observers = new Set();
  function schedule(callback) {
    if (signal.aborted) return 0;
    const id = requestAnimationFrame((t) => {
      loops.delete(id);
      callback(t);
    });
    loops.add(id);
    return id;
  }
  function unschedule(id) {
    loops.delete(id);
    cancelAnimationFrame(id);
  }
  function after(callback, delay) {
    const id = setTimeout(() => {
      timers.delete(id);
      callback();
    }, delay);
    timers.add(id);
    return id;
  }
  function track(observer) {
    observers.add(observer);
    return observer;
  }
  function listen(source, name, fn, options) {
    source.addEventListener(name, fn, { ...options, signal });
  }
  signal.addEventListener(
    "abort",
    () => {
      for (const id of loops) cancelAnimationFrame(id);
      for (const id of timers) clearTimeout(id);
      for (const observer of observers) observer.disconnect();
    },
    { once: true },
  );
  return { schedule, unschedule, after, track, listen };
}
