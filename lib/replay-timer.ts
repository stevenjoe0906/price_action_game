/** Both autoplay and held stepping use one candle per second at 1×. */
export function createReplayTimer(step: () => void, initialSpeed: number) {
  let speed = initialSpeed;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const arm = () => {
    timer = setInterval(step, 1000 / speed);
  };
  return {
    get running() {
      return timer !== null;
    },
    start(immediate = false) {
      if (timer !== null) return;
      // Register the interval before the immediate step. That step may close
      // a position and synchronously stop the hold; never arm it afterwards.
      arm();
      if (immediate) {
        try {
          step();
        } catch (error) {
          stop();
          throw error;
        }
      }
    },
    setSpeed(next: number) {
      speed = next;
      if (timer !== null) {
        stop();
        arm();
      }
    },
    stop,
  };
}
