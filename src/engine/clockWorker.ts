// Posts a tick every 25 ms. Lives in a worker so a busy or hidden page does not slow it down.
// It only wakes the scheduler; it never decides when a sound plays.
setInterval(() => postMessage(0), 25);
export {};
