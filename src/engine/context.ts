// Output chain shared by the live AudioContext and offline renders:
// master gain -> limiter -> output.

export interface Master {
  /** Every voice connects here. */
  input: GainNode;
}

export function buildMaster(ctx: BaseAudioContext, opts: { limiter: boolean } = { limiter: true }): Master {
  const input = ctx.createGain();
  if (opts.limiter) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    input.connect(limiter).connect(ctx.destination);
  } else {
    input.connect(ctx.destination);
  }
  return { input };
}
