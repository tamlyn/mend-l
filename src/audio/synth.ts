/** where an instrument plays into, and the shared noise it can slice */
export interface Out {
  readonly ctx: AudioContext;
  readonly noise: AudioBuffer;
  readonly node: AudioNode;
}

/** MIDI note number to frequency in hertz */
export function hz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/** two seconds of white noise, to loop or slice */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** a reverb tail: stereo noise fading out over `seconds` */
export function impulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
  }
  return buffer;
}

/** a gain envelope into `out`: rise, hold, then an exponential fade */
export function envelope(out: Out, t: number, attack: number, peak: number, decay: number, hold = 0): GainNode {
  const g = out.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(1e-4, t + attack + hold + decay);
  g.connect(out.node);
  return g;
}

export function oscillator(ctx: AudioContext, type: OscillatorType, frequency: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = frequency;
  return o;
}

export function play(sources: AudioScheduledSourceNode[], start: number, stop: number): void {
  for (const s of sources) {
    s.start(start);
    s.stop(stop);
  }
}

/**
 * Two-operator FM: a struck tone whose brightness dies away faster than its
 * body. A ratio of 2 sounds like a soft bell; inharmonic ratios sound metallic.
 */
export function fm(out: Out, t: number, frequency: number, peak: number, decay: number, ratio = 2, index = 0.8): void {
  const { ctx } = out;
  const carrier = oscillator(ctx, 'sine', frequency);
  const mod = oscillator(ctx, 'sine', frequency * ratio);
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(frequency * index, t);
  depth.gain.exponentialRampToValueAtTime(frequency * index * 0.01, t + Math.min(0.6, decay));
  mod.connect(depth).connect(carrier.frequency);
  carrier.connect(envelope(out, t, 0.004, peak, decay));
  play([carrier, mod], t, t + decay + 0.05);
}

export function bell(out: Out, t: number, note: number, peak: number, decay: number): void {
  fm(out, t, hz(note), peak, decay);
}

/** a slow swell of two detuned triangles through a low-pass filter */
export function pad(out: Out, t: number, note: number, peak: number, attack: number, hold: number, release: number, cutoff: number): void {
  const { ctx } = out;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.Q.value = 0.5;
  filter.connect(envelope(out, t, attack, peak, release, hold));
  const voices = [-7, 7].map((cents) => {
    const o = oscillator(ctx, 'triangle', hz(note));
    o.detune.value = cents;
    o.connect(filter);
    return o;
  });
  play(voices, t, t + attack + hold + release + 0.1);
}

/** a sine gliding from one pitch to another: a thump going down, a chirp going up */
export function sweep(out: Out, t: number, from: number, to: number, duration: number, peak: number): void {
  const o = oscillator(out.ctx, 'sine', from);
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + duration);
  o.connect(envelope(out, t, 0.004, peak, duration));
  play([o], t, t + duration + 0.05);
}

/** a filtered slice of noise, its filter optionally gliding to `toFrequency` */
export function burst(
  out: Out,
  t: number,
  type: BiquadFilterType,
  frequency: number,
  q: number,
  peak: number,
  duration: number,
  toFrequency = frequency,
): void {
  const { ctx } = out;
  const src = ctx.createBufferSource();
  src.buffer = out.noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(frequency, t);
  if (toFrequency !== frequency) filter.frequency.exponentialRampToValueAtTime(toFrequency, t + duration);
  src.connect(filter).connect(envelope(out, t, 0.003, peak, duration));
  // a different stretch of the noise each time, so repeats don't sound identical
  src.start(t, Math.random() * Math.max(0, out.noise.duration - duration - 0.1));
  src.stop(t + duration + 0.05);
}

/** a heavy landing: a falling thud and a roar of dust, duller the further away `near` (0 to 1) puts it */
export function boom(out: Out, t: number, size: number, near: number): void {
  sweep(out, t, 90, 30, 1.6, 0.5 * size);
  burst(out, t, 'lowpass', 300 + 3500 * near * near, 0.7, 0.3 * size, 1.2 * size, 120);
}
