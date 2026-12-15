import { burst, envelope, fm, hz, oscillator, play, type Out } from './synth';

/** seconds per beat, an easy lift-music shuffle */
const BEAT = 0.5;
/** where the second of a pair of swung eighths falls, as a fraction of the beat */
const SWING = 2 / 3;
/** how far ahead notes are scheduled, in seconds; covers a slow frame */
const LOOKAHEAD = 0.3;
const LOOP_BEATS = 32;
/** peak gains of each vibraphone note, each note of a piano chord, each bass note and each tap of the ride cymbal */
const VIBES = 0.1;
const COMP = 0.025;
const BASS = 0.12;
const RIDE = 0.02;
/** how fast the vibraphone's motor makes its notes throb, in hertz, and how deeply */
const VIBRATO_RATE = 5.5;
const VIBRATO_DEPTH = 0.35;

interface Chord {
  /** in the middle of the keyboard, as MIDI notes */
  voicing: number[];
  /** the bass's root, and the third and fifth above it, as MIDI notes */
  root: number;
  third: number;
}
const CHORDS: Record<string, Chord> = {
  C: { voicing: [64, 67, 71, 74], root: 36, third: 40 },
  Am: { voicing: [64, 67, 69, 72], root: 45, third: 48 },
  Dm: { voicing: [65, 69, 72, 76], root: 38, third: 41 },
  G: { voicing: [65, 67, 71, 74], root: 43, third: 47 },
  Em: { voicing: [62, 67, 71, 74], root: 40, third: 43 },
  A: { voicing: [61, 64, 67, 71], root: 45, third: 49 },
  C6: { voicing: [64, 67, 69, 72], root: 36, third: 40 },
};
/** which chord starts on which beat of the loop */
const CHANGES: [beat: number, chord: string][] = [
  [0, 'C'],
  [4, 'Am'],
  [8, 'Dm'],
  [12, 'G'],
  [16, 'Em'],
  [20, 'A'],
  [24, 'Dm'],
  [26, 'G'],
  [28, 'C6'],
];
/** the vibraphone's tune; a beat ending in .67 is the swung second eighth */
const TUNE: [beat: number, note: number, beats: number][] = [
  [0, 79, 1.5], [1.67, 76, 0.33], [2, 74, 0.67], [2.67, 72, 1.33],
  [4, 72, 0.67], [4.67, 69, 0.33], [5, 72, 1], [6, 76, 2],
  [8, 77, 1.5], [9.67, 76, 0.33], [10, 74, 0.67], [10.67, 72, 0.33], [11, 69, 1],
  [12, 71, 2], [14, 74, 0.67], [14.67, 77, 1.33],
  [16, 79, 1.5], [17.67, 76, 0.33], [18, 71, 2],
  [20, 73, 0.67], [20.67, 76, 0.33], [21, 79, 1], [22, 81, 2],
  [24, 77, 1], [25, 76, 0.67], [25.67, 74, 0.33], [26, 71, 1], [27, 74, 1],
  [28, 72, 3],
];

interface Event {
  beat: number;
  play: (out: Out, t: number) => void;
}

function chordAt(beat: number): Chord {
  let chord = 'C';
  for (const [from, c] of CHANGES) if (from <= beat % LOOP_BEATS) chord = c;
  return CHORDS[chord] as Chord;
}

/** a soft mallet on a metal bar, throbbing with the vibraphone's motor */
function vibes(out: Out, t: number, note: number, length: number): void {
  const { ctx } = out;
  const decay = length + 0.8;
  const tremolo = ctx.createGain();
  tremolo.gain.value = 1 - VIBRATO_DEPTH;
  const lfo = oscillator(ctx, 'sine', VIBRATO_RATE);
  const depth = ctx.createGain();
  depth.gain.value = VIBRATO_DEPTH;
  lfo.connect(depth).connect(tremolo.gain);
  tremolo.connect(envelope(out, t, 0.004, VIBES, decay));
  const body = oscillator(ctx, 'sine', hz(note));
  // the bar's bright overtone, four times the pitch, dies away first
  const ring = oscillator(ctx, 'sine', hz(note) * 4);
  const ringLevel = ctx.createGain();
  ringLevel.gain.setValueAtTime(0.25, t);
  ringLevel.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  body.connect(tremolo);
  ring.connect(ringLevel).connect(tremolo);
  play([body, ring, lfo], t, t + decay + 0.05);
}

/** one loop of the tune: vibraphone, piano on the off beats, a walking bass and a ride cymbal, all swung */
function score(): Event[] {
  const events: Event[] = [];
  for (const [beat, note, beats] of TUNE) {
    events.push({ beat, play: (out, t) => vibes(out, t, note, beats * BEAT) });
  }
  for (let beat = 0; beat < LOOP_BEATS; beat++) {
    const chord = chordAt(beat);
    const next = chordAt(beat + 1);
    if (beat % 2 === 1) {
      events.push({ beat, play: (out, t) => chord.voicing.forEach((n) => fm(out, t, hz(n), COMP, 0.25, 1, 1.2)) });
    }
    // root, third, fifth, sixth, and a semitone below the next chord's root to walk into it
    const step = beat - CHANGES.filter(([from]) => from <= beat).at(-1)![0];
    const walk = next !== chord ? next.root - 1 : [chord.root, chord.third, chord.root + 7, chord.root + 9][step % 4]!;
    events.push({ beat, play: (out, t) => fm(out, t, hz(walk), BASS, 0.4, 1, 0.9) });
    events.push({ beat, play: (out, t) => burst(out, t, 'highpass', 7000, 0.7, RIDE, 0.12) });
    if (beat % 2 === 1) events.push({ beat: beat + SWING, play: (out, t) => burst(out, t, 'highpass', 7000, 0.7, RIDE * 0.7, 0.08) });
  }
  return events.sort((a, b) => a.beat - b.beat);
}

const SCORE = score();

/**
 * Lift music for the ship's speakers: a cheesy vibraphone shuffle on a loop.
 * It's meant to sound like a cheap radio, so whoever plays it should filter
 * it to suit.
 */
export class Muzak {
  /** the audio time the current loop began, or -1 before it starts */
  private loopStart = -1;
  private next = 0;

  constructor(private readonly out: Out) {}

  /** schedules whatever falls due before the next frame; `now` is the audio clock */
  update(now: number): void {
    if (this.loopStart < 0) this.loopStart = now + 0.1;
    // after a long stall (the tab hidden) carry on from now rather than catching up
    if (this.timeOf(this.next) < now - 1) this.reset(now);
    while (this.timeOf(this.next) < now + LOOKAHEAD) {
      (SCORE[this.next] as Event).play(this.out, this.timeOf(this.next));
      if (++this.next === SCORE.length) {
        this.next = 0;
        this.loopStart += LOOP_BEATS * BEAT;
      }
    }
  }

  /** starts from the top of the tune next time it plays */
  reset(now = -1): void {
    this.loopStart = now;
    this.next = 0;
  }

  private timeOf(i: number): number {
    return this.loopStart + (SCORE[i] as Event).beat * BEAT;
  }
}
