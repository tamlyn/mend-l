import { Muzak } from './muzak';
import { bell, boom, burst, envelope, fm, oscillator, pad, play, sweep, type Out } from './synth';

/** what the intro wants playing continuously */
export interface IntroState {
  /** the ship's speakers playing muzak */
  muzak: boolean;
  /** the ship's alarm */
  alarm: boolean;
  /** whether the game's own music may play */
  music: boolean;
}

export type IntroCue = 'boot' | 'task' | 'beam' | 'tick' | 'breach' | 'thud' | 'crash' | 'static' | 'reboot' | 'scan' | 'glitch';

/** seconds from the start of one whoop of the alarm to the next */
const WHOOP_EVERY = 1.1;
const WHOOP = 0.09;
/** how loud the ship's speaker plays the muzak, after it's been driven into the speaker's crunch */
const MUZAK = 0.75;
/** seconds for the muzak to die when the power goes */
const POWER_DOWN = 0.7;
/** the band a cheap radio passes, in hertz */
const RADIO_LOW = 900;
const SPEAKER_TOP = 3200;

/**
 * The intro's sounds: muzak and an alarm from the ship's speakers, and
 * one-off cues for what happens on screen.
 */
export class IntroSounds {
  private readonly muzak: Muzak;
  /** the ship's speaker, which sounds like a cheap radio: everything outside about 1–3 kHz is lost */
  private readonly speaker: GainNode;
  private readonly speakerTop: BiquadFilterNode;
  private playing = false;
  private nextWhoop = 0;

  /**
   * @param music where music plays into, at the music volume
   * @param effects where sound effects play into
   */
  constructor(
    private readonly ctx: AudioContext,
    private readonly noise: AudioBuffer,
    music: AudioNode,
    private readonly effects: AudioNode,
  ) {
    const input = ctx.createGain();
    // two in a row, for a steep cut that leaves no bass at all
    const [low, lower] = [0, 1].map(() => {
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = RADIO_LOW;
      return f;
    }) as [BiquadFilterNode, BiquadFilterNode];
    const honk = ctx.createBiquadFilter();
    honk.type = 'peaking';
    honk.frequency.value = 1800;
    honk.gain.value = 6;
    this.speakerTop = ctx.createBiquadFilter();
    this.speakerTop.frequency.value = SPEAKER_TOP;
    const crunch = ctx.createWaveShaper();
    crunch.curve = softClip(2.5);
    this.speaker = ctx.createGain();
    this.speaker.gain.value = 0;
    input.connect(low).connect(lower).connect(honk).connect(this.speakerTop).connect(crunch).connect(this.speaker).connect(music);
    this.muzak = new Muzak({ ctx, noise, node: input });
  }

  sync(now: number, state: IntroState): void {
    if (state.muzak !== this.playing) {
      this.playing = state.muzak;
      const level = this.speaker.gain;
      const top = this.speakerTop.frequency;
      level.cancelScheduledValues(now);
      top.cancelScheduledValues(now);
      if (state.muzak) {
        this.muzak.reset();
        level.setValueAtTime(MUZAK, now);
        top.setValueAtTime(SPEAKER_TOP, now);
      } else {
        // the power going: the tune sags and dies
        top.setValueAtTime(SPEAKER_TOP, now);
        top.exponentialRampToValueAtTime(250, now + POWER_DOWN);
        level.setTargetAtTime(0, now, POWER_DOWN / 3);
      }
    }
    if (this.playing) this.muzak.update(now);
    if (!state.alarm) this.nextWhoop = 0;
    else {
      if (this.nextWhoop < now) this.nextWhoop = now;
      while (this.nextWhoop < now + 0.3) {
        this.whoop(this.nextWhoop);
        this.nextWhoop += WHOOP_EVERY;
      }
    }
  }

  cue(cue: IntroCue): void {
    const now = this.ctx.currentTime;
    const out = this.out();
    switch (cue) {
      case 'boot':
        [1046, 1318, 1568].forEach((f, i) => sweep(out, now + i * 0.09, f, f, 0.08, 0.04));
        break;
      case 'task':
        sweep(out, now, 1318, 1318, 0.06, 0.035);
        break;
      case 'beam':
        // the grow beam's hum, on the muzak's root and fifth
        for (const note of [72, 79]) pad(out, now, note, 0.03, 0.15, 2.3, 0.4, 3000);
        break;
      case 'tick':
        bell(out, now, 84, 0.06, 1.2);
        bell(out, now + 0.1, 91, 0.05, 1.5);
        break;
      case 'breach':
        boom(out, now, 1.3, 1);
        fm(out, now, 110, 0.15, 1.5, 2.76, 4);
        // air rushing out
        burst(out, now, 'bandpass', 2400, 0.6, 0.35, 2.2, 300);
        break;
      case 'thud':
        boom(out, now, 0.8, 0.3);
        break;
      case 'crash':
        boom(out, now, 1.4, 1);
        fm(out, now, 140, 0.12, 1, 2.76, 3);
        // the landing's bounces touch down at these times
        for (const [i, t] of [0.57, 1.14].entries()) {
          fm(out, now + t, 190 + i * 25, 0.08 / (i + 1), 0.5, 2.76, 2.5);
          burst(out, now + t, 'lowpass', 700, 0.7, 0.2 / (i + 1), 0.2);
        }
        break;
      case 'static':
        burst(out, now, 'bandpass', 3000, 0.4, 0.12, 1.2);
        for (let i = 0; i < 6; i++) burst(out, now + Math.random() * 1.1, 'highpass', 5000, 0.7, 0.08, 0.03);
        break;
      case 'reboot':
        sweep(out, now, 180, 900, 0.5, 0.05);
        [0.6, 0.75, 0.9].forEach((t) => sweep(out, now + t, 1046, 1046, 0.07, 0.035));
        break;
      case 'scan':
        burst(out, now, 'bandpass', 400, 3, 0.1, 2.4, 5000);
        // in the key of the game's music, which comes in next
        [62, 66, 69, 74, 78].forEach((n, i) => bell(out, now + 0.3 + i * 0.32, n + 12, 0.05, 2.5));
        break;
      case 'glitch':
        for (let i = 0; i < 5; i++) this.blip(now + Math.random() * 0.4, 200 + Math.random() * 1800);
        break;
    }
  }

  /** one rising whoop of the alarm, from the ship's speakers */
  private whoop(t: number): void {
    const o = oscillator(this.ctx, 'sawtooth', 420);
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(780, t + 0.75);
    const tone = this.ctx.createBiquadFilter();
    tone.frequency.value = 2200;
    o.connect(tone).connect(envelope(this.out(), t, 0.02, WHOOP, 0.2, 0.6));
    play([o], t, t + 0.9);
  }

  private blip(t: number, frequency: number): void {
    const o = oscillator(this.ctx, 'square', frequency);
    o.connect(envelope(this.out(), t, 0.002, 0.025, 0.04));
    play([o], t, t + 0.06);
  }

  private out(): Out {
    return { ctx: this.ctx, noise: this.noise, node: this.effects };
  }
}

/** a gentle saturation curve, like a cheap speaker pushed a little too hard */
function softClip(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}
