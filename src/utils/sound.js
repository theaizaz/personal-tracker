export function playCompletionChime() {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    [[523.25, 0], [659.25, 0.14], [783.99, 0.28]].forEach(([freq, delay]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.3, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.55);
      osc.start(now + delay);
      osc.stop(now + delay + 0.6);
    });
  } catch {
    // AudioContext unavailable
  }
}
