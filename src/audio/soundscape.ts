import { Vector3, type Camera } from 'three';
import type { Gardener } from '../game/gardener';
import { TURN_RATE, type Robot } from '../game/robot';
import { podHead } from '../render/podView';
import type { Payload } from '../sim/pods';
import type { Ecosystem } from '../sim/ecosystem';
import { Music } from './music';
import { burst, bell, fm, hz, impulse, noiseBuffer, sweep, type Out } from './synth';

// Levels are gains from 0 to 1.
const MASTER = 1;
const MUSIC = 0.6;
const EFFECTS = 0.7;
/** how much of each bus is sent to the shared reverb */
const MUSIC_REVERB = 0.8;
const EFFECTS_REVERB = 0.25;
const MOTOR = 0.05;
const TREADS = 0.03;
const BOOSTER = 0.22;
const BEAM = 0.03;
const FLUTTER = 0.05;
const HOP = 0.06;
const PAT = 0.12;
const WHISTLE = 0.18;

/** how far away animals can be heard, in metres */
const FAUNA_RANGE = 16;
/** distance at which a pod sounds half as loud as close up, in metres */
const POD_HALF = 20;
/** seconds for continuous sounds to follow what they track */
const GLIDE = 0.05;

interface Loop {
  readonly source: AudioBufferSourceNode;
  readonly filter: BiquadFilterNode;
  readonly level: GainNode;
  readonly pan: StereoPannerNode;
}

interface Tracked {
  readonly kind: Payload['kind'];
  landed: boolean;
  whistle: Loop | null;
}

export type Tally = Gardener['tally'];

/** the player's sound settings; volumes are from 0 to 1 */
export interface Levels {
  muted: boolean;
  music: number;
  effects: number;
}

/**
 * Music and sound effects. Like the views it reads the game's state each
 * frame and plays what has changed: the robot's motor, the animals near it,
 * pods falling and landing, and the gardening the player does. Sounds are
 * as loud as they are near the robot and panned to where they are on screen.
 */
export class Soundscape {
  private readonly noise: AudioBuffer;
  private readonly master: GainNode;
  private readonly musicLevel: GainNode;
  /** where the world's sounds go, so they can be silenced while the game is paused */
  private readonly effects: GainNode;
  private readonly effectsLevel: GainNode;
  private readonly reverb: ConvolverNode;
  private readonly music: Music;

  private readonly motor: OscillatorNode;
  private readonly motorLevel: GainNode;
  private readonly treads: Loop;
  private readonly treadPulse: OscillatorNode;
  private readonly booster: Loop;
  private readonly beam: OscillatorNode[];
  private readonly beamLevel: GainNode;
  private readonly flutter: Loop;

  private readonly seen: Tally;
  private readonly hops = new Map<number, number>();
  private readonly pods = new Map<number, Tracked>();
  private readonly listener = new Vector3();
  private readonly eye = new Vector3();
  private readonly right = new Vector3();

  constructor(
    private readonly ctx: AudioContext,
    levels: Levels,
    private readonly eco: Ecosystem,
    private readonly robot: Robot,
    private readonly camera: Camera,
    private readonly tally: Tally,
  ) {
    this.seen = { ...tally };
    this.noise = noiseBuffer(ctx);
    this.master = ctx.createGain();
    this.effects = ctx.createGain();
    this.reverb = ctx.createConvolver();
    // only catches the odd pile-up of loud sounds
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 10;
    this.master.connect(limiter).connect(ctx.destination);
    this.reverb.buffer = impulse(ctx, 5, 3);
    this.reverb.connect(this.master);

    const music = this.bus(MUSIC, MUSIC_REVERB);
    this.musicLevel = music;
    // a slow echo for the bells to trail off into
    const echo = ctx.createDelay(2);
    echo.delayTime.value = 0.75;
    const feedback = this.gain(0.3);
    const tone = ctx.createBiquadFilter();
    tone.frequency.value = 2500;
    music.connect(echo).connect(tone).connect(feedback).connect(echo);
    tone.connect(this.reverb);
    this.music = new Music({ ctx, noise: this.noise, node: music });

    this.effectsLevel = this.gain(EFFECTS);
    this.effects.connect(this.effectsLevel).connect(this.master);
    this.effectsLevel.connect(this.gain(EFFECTS_REVERB)).connect(this.reverb);

    this.motorLevel = this.gain(0);
    this.motor = ctx.createOscillator();
    this.motor.type = 'sawtooth';
    const muffle = ctx.createBiquadFilter();
    muffle.frequency.value = 320;
    this.motor.connect(muffle).connect(this.motorLevel).connect(this.effects);
    this.motor.start();
    this.treads = this.loop('bandpass', 1100, 0.9);
    this.treadPulse = this.pulse(this.treads, 6);
    this.booster = this.loop('lowpass', 400, 0.7);

    this.beamLevel = this.gain(0);
    const tremolo = this.gain(0.6);
    this.pulse({ level: tremolo }, 5.5, 0.4);
    tremolo.connect(this.beamLevel).connect(this.effects);
    // the root and fifth, tuned each frame to the current chord
    this.beam = [0, 1].map(() => {
      const o = ctx.createOscillator();
      o.connect(tremolo);
      o.start();
      return o;
    });

    this.flutter = this.loop('bandpass', 500, 1.2);
    // a wing beat that wanders sounds like several moths rather than one machine
    const wingBeat = this.pulse(this.flutter, 16);
    const wander = ctx.createOscillator();
    wander.frequency.value = 0.37;
    wander.connect(this.gain(4)).connect(wingBeat.frequency);
    wander.start();
    this.setLevels(levels);
  }

  setLevels(levels: Levels): void {
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(levels.muted ? 0 : MASTER, now, 0.1);
    this.musicLevel.gain.setTargetAtTime(loudness(levels.music), now, 0.05);
    this.effectsLevel.gain.setTargetAtTime(EFFECTS * loudness(levels.effects), now, 0.05);
  }

  /** silences the world while the game is paused, or its moths and pods would drone on */
  hold(paused: boolean): void {
    this.effects.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, 0.1);
  }

  /** a chime at the effects volume, so it can be heard while it's being set */
  chime(): void {
    bell(this.out(this.effectsLevel), this.ctx.currentTime, this.music.tonesFrom(79)[0] as number, 0.07, 1.5);
  }

  /** @param wildness how wild it is round the robot, from 0 to 1 */
  sync(wildness: number): void {
    const now = this.ctx.currentTime;
    this.listener.copy(this.robot.position);
    this.eye.setFromMatrixPosition(this.camera.matrixWorld);
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.music.update(now, wildness);
    this.syncRobot(now);
    this.syncGardening(now);
    this.syncMoths(now);
    this.syncHoppers(now);
    this.syncPods(now);
  }

  /** the robot hitting the ground in the intro and bouncing twice */
  crash(): void {
    const now = this.ctx.currentTime;
    const out = this.out(this.effects);
    boom(out, now, 1.4, 1);
    fm(out, now, 140, 0.12, 1, 2.76, 3);
    // the intro's bounces touch down at these times
    for (const [i, t] of [0.57, 1.14].entries()) {
      fm(out, now + t, 190 + i * 25, 0.08 / (i + 1), 0.5, 2.76, 2.5);
      burst(out, now + t, 'lowpass', 700, 0.7, 0.2 / (i + 1), 0.2);
    }
  }

  /** something heavy coming down a long way off, as the lab does in the intro */
  thud(): void {
    boom(this.out(this.effects), this.ctx.currentTime, 0.8, 0.3);
  }

  private syncRobot(now: number): void {
    const r = this.robot;
    const drive = Math.max(r.moving, 0.6 * Math.min(1, Math.abs(r.turnRate) / TURN_RATE));
    const pace = r.moving * (1 + r.thrust * 1.5);
    glide(this.motor.frequency, 50 + 40 * pace, now);
    glide(this.motorLevel.gain, MOTOR * drive, now);
    // treads spinning on loose ground grind louder and higher
    const slip = r.slipping;
    glide(this.treadPulse.frequency, 5 + 9 * pace + 8 * slip, now);
    glide(this.treads.level.gain, TREADS * Math.max(drive, 2 * slip), now);
    glide(this.treads.filter.frequency, 1100 + 900 * slip, now);
    glide(this.booster.filter.frequency, 400 + 1200 * r.thrust, now);
    glide(this.booster.level.gain, BOOSTER * r.thrust, now);
  }

  private syncGardening(now: number): void {
    const done = this.tally;
    const seen = this.seen;
    const out = this.out(this.effects);
    if (done.planted > seen.planted) {
      sweep(out, now, 240, 90, 0.12, 0.25);
      burst(out, now, 'bandpass', 1800, 1, 0.06, 0.05);
    }
    if (done.harvested > seen.harvested) {
      // seeds rattling into the pouch
      let t = now;
      for (let i = 0; i < 5; i++, t += 0.03 + Math.random() * 0.05) burst(out, t, 'bandpass', 3500, 2, 0.1, 0.03);
      bell(out, t, this.music.tonesFrom(74)[0] as number, 0.05, 1.5);
    }
    if (done.gathered > seen.gathered) burst(out, now, 'highpass', 4000, 0.7, 0.04, 0.4);
    if (done.scanned > seen.scanned) bell(out, now, this.music.tonesFrom(86)[0] as number, 0.04, 1.5);
    if (done.crossed > seen.crossed) {
      // crossing happens on the lab's screen, which holds the world's sounds
      const lab = this.out(this.effectsLevel);
      const tones = this.music.tonesFrom(81);
      bell(lab, now, tones[1] as number, 0.05, 2);
      bell(lab, now + 0.12, tones[3] as number, 0.04, 2.5);
    }
    const beaming = done.beamed > seen.beamed;
    Object.assign(seen, done);
    glide(this.beamLevel.gain, beaming ? BEAM : 0, now);
    const root = this.music.root + 12;
    this.beam.forEach((o, i) => glide(o.frequency, hz(root + i * 7), now));
  }

  private syncMoths(now: number): void {
    let sum = 0;
    let pan = 0;
    for (const m of this.eco.fauna.moths) {
      this.eco.planet.surfacePoint(m.dir, _p).addScaledVector(m.dir, m.altitude);
      // feeding moths have settled on a flower
      const w = falloff(_p.distanceTo(this.listener), FAUNA_RANGE) * (m.feeding > 0 ? 0.3 : 1) * Math.min(1, Math.max(0, m.emerged));
      sum += w;
      pan += w * this.panOf(_p);
    }
    glide(this.flutter.level.gain, FLUTTER * Math.min(1, sum), now);
    if (sum > 0) glide(this.flutter.pan.pan, pan / sum, now);
  }

  private syncHoppers(now: number): void {
    for (const h of this.eco.fauna.hoppers) {
      const prev = this.hops.get(h.id);
      this.hops.set(h.id, h.hop);
      if (prev === undefined) continue;
      const takeoff = h.hop < prev;
      if (!takeoff && !(prev < 1 && h.hop === 1)) continue;
      this.eco.planet.surfacePoint(h.dir, _p);
      const level = falloff(_p.distanceTo(this.listener), FAUNA_RANGE);
      if (level <= 0) continue;
      const out = this.at(_p, level);
      // each hopper has a voice of its own
      const pitch = 1 + (h.id % 5) * 0.07;
      if (takeoff) sweep(out, now, 340 * pitch, 600 * pitch, 0.1, HOP);
      else burst(out, now, 'lowpass', 380, 0.8, PAT, 0.07);
    }
  }

  private syncPods(now: number): void {
    const pods = this.eco.pods;
    const live = new Set<number>();
    for (const c of pods.pods) {
      live.add(c.id);
      const landed = pods.landed(c);
      let tracked = this.pods.get(c.id);
      if (!tracked) {
        tracked = { kind: c.payload.kind, landed, whistle: landed ? null : this.loop('bandpass', 2600, 2) };
        this.pods.set(c.id, tracked);
      }
      if (tracked.whistle && !landed) {
        const progress = Math.min(1, c.age / c.flight);
        podHead(c, c.age, _p);
        glide(tracked.whistle.filter.frequency, 2600 - 2200 * progress, now);
        glide(tracked.whistle.level.gain, WHISTLE * Math.min(1, progress * 4) * this.podLevel(_p), now);
        glide(tracked.whistle.pan.pan, this.panOf(_p), now);
      }
      if (landed && !tracked.landed) {
        tracked.landed = true;
        this.stop(tracked.whistle, now);
        tracked.whistle = null;
        const d = c.target.distanceTo(this.listener);
        // the far side of the planet is muffled as well as quieter
        boom(this.at(c.target, this.podLevel(c.target)), now, 1, Math.max(0, 1 - d / (2 * this.eco.planet.radius)));
      }
    }
    for (const [id, tracked] of this.pods) {
      if (live.has(id)) continue;
      this.pods.delete(id);
      this.stop(tracked.whistle, now);
      if (tracked.landed) this.collect(tracked.kind, now);
    }
  }

  /** a rising arpeggio from the current chord as the robot opens a pod */
  private collect(kind: Payload['kind'], now: number): void {
    const out = this.out(this.effects);
    const seeds = kind === 'seeds';
    const tones = [...this.music.tonesFrom(seeds ? 74 : 79), ...this.music.tonesFrom(seeds ? 86 : 91)];
    const notes = seeds ? tones.slice(0, 4) : tones.slice(0, 7);
    notes.forEach((n, i) => bell(out, now + i * (seeds ? 0.11 : 0.06), n, 0.07, 2.5));
    if (!seeds) sweep(out, now, 300, 1200, 0.5, 0.04);
  }

  private podLevel(pos: Vector3): number {
    return 1 / (1 + pos.distanceTo(this.listener) / POD_HALF);
  }

  /** -1 to 1, how far to the right of the camera's view `pos` is */
  private panOf(pos: Vector3): number {
    return _d.subVectors(pos, this.eye).normalize().dot(this.right) * 0.8;
  }

  private out(node: AudioNode): Out {
    return { ctx: this.ctx, noise: this.noise, node };
  }

  /** somewhere for a one-off sound at `pos` to play into */
  private at(pos: Vector3, level: number): Out {
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = this.panOf(pos);
    const g = this.gain(level);
    g.connect(pan).connect(this.effects);
    return this.out(g);
  }

  private gain(value: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return g;
  }

  private bus(level: number, reverb: number): GainNode {
    const input = this.gain(1);
    input.connect(this.gain(level)).connect(this.master);
    input.connect(this.gain(reverb * level)).connect(this.reverb);
    return input;
  }

  /** endless filtered noise into the effects, silent until its level is raised */
  private loop(type: BiquadFilterType, frequency: number, q: number): Loop {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = this.gain(0);
    const pan = ctx.createStereoPanner();
    source.connect(filter).connect(level).connect(pan).connect(this.effects);
    source.start(0, Math.random() * this.noise.duration);
    return { source, filter, level, pan };
  }

  /** makes a voice throb at `rate` hertz by putting a gain between its filter and its level */
  private pulse(voice: { filter?: BiquadFilterNode; level: GainNode }, rate: number, depth = 0.5): OscillatorNode {
    const lfo = this.ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = rate;
    const amount = this.gain(depth);
    if (voice.filter) {
      const throb = this.gain(1 - depth);
      voice.filter.disconnect();
      voice.filter.connect(throb).connect(voice.level);
      lfo.connect(amount).connect(throb.gain);
    } else {
      lfo.connect(amount).connect(voice.level.gain);
    }
    lfo.start();
    return lfo;
  }

  private stop(loop: Loop | null, now: number): void {
    if (!loop) return;
    loop.level.gain.setTargetAtTime(0, now, 0.05);
    loop.source.stop(now + 0.4);
  }
}

/** a heavy landing: a falling thud and a roar of dust, duller the further away `near` (0 to 1) puts it */
function boom(out: Out, t: number, size: number, near: number): void {
  sweep(out, t, 90, 30, 1.6, 0.5 * size);
  burst(out, t, 'lowpass', 300 + 3500 * near * near, 0.7, 0.3 * size, 1.2 * size, 120);
}

/** a volume slider's position as a gain; squared because loudness isn't linear in gain */
function loudness(volume: number): number {
  return volume * volume;
}

function falloff(distance: number, range: number): number {
  const k = Math.max(0, 1 - distance / range);
  return k * k;
}

function glide(param: AudioParam, value: number, now: number): void {
  param.setTargetAtTime(value, now, GLIDE);
}

const _p = new Vector3();
const _d = new Vector3();
