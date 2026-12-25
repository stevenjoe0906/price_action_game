import type { Game } from "./engine";

/** Engine fills are append-only within a game, including partial executions. */
export function hasNewFills(
  previous: Pick<Game, "fills"> | null,
  next: Pick<Game, "fills">,
): boolean {
  return previous !== null && next.fills.length > previous.fills.length;
}

function browserAudioContext(): AudioContext | undefined {
  const AudioContextClass =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  return AudioContextClass ? new AudioContextClass() : undefined;
}

/** A short local notification, unlocked by user interaction for autoplay policies. */
export function createFillSound(
  makeContext: () => AudioContext | undefined = browserAudioContext,
) {
  let context: AudioContext | undefined;
  let resuming: Promise<void> | undefined;

  const tone = (audio: AudioContext) => {
    try {
      const now = audio.currentTime;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.008);
      gain.gain.linearRampToValueAtTime(0, now + 0.13);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(now);
      oscillator.stop(now + 0.14);
    } catch {
      // Audio is optional; it must never interrupt a game.
    }
  };

  return {
    unlock() {
      try {
        context ??= makeContext();
        if (
          !context ||
          context.state === "running" ||
          context.state === "closed"
        )
          return;
        // Retry on each gesture, including browsers that unlock on pointerup.
        const pending = context.resume().catch(() => undefined);
        resuming = pending;
        void pending.then(() => {
          if (resuming === pending) resuming = undefined;
        });
      } catch {
        // Unsupported or blocked audio is silent.
      }
    },
    play() {
      const audio = context;
      if (!audio) return;
      if (audio.state === "running") {
        tone(audio);
      } else if (resuming) {
        const requestedAt = Date.now();
        void resuming.then(() => {
          // Don't play delayed notifications after a suspended tab wakes up.
          if (
            context === audio &&
            audio.state === "running" &&
            Date.now() - requestedAt < 500
          )
            tone(audio);
        });
      }
    },
    dispose() {
      const audio = context;
      context = undefined;
      resuming = undefined;
      try {
        if (audio && audio.state !== "closed")
          void audio.close().catch(() => {});
      } catch {
        // Already closed or unavailable.
      }
    },
  };
}
