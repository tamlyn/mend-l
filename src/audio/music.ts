import { bell, pad, type Out } from './synth';

/** the key's tonic as a MIDI note (D3) */
export const ROOT = 50;
/** chords in D major as semitones above ROOT, root first; all diatonic, so any can follow any */
const CHORDS = [
  [0, 4, 7, 11, 14], // Dmaj9
  [-3, 0, 4, 7, 11], // Bm9
  [5, 9, 12, 16, 23], // Gmaj7#11
  [2, 5, 9, 12, 16], // Em9
  [7, 9, 12, 14], // Asus4 add9
];
/** how long each chord lasts, in seconds */
const CHORD_TIME = [14, 22] as const;
/** how far ahead notes are scheduled, in seconds; covers a slow frame */
const LOOKAHEAD = 0.3;
/** the range the melody wanders in, as MIDI notes */
const MELODY_LOW = ROOT + 12;
const MELODY_HIGH = ROOT + 31;
/** mean seconds between melody notes on a barren planet and on a rewilded one */
const SPARSE_GAP = 6;
const DENSE_GAP = 2;
/** peak gains of each pad note, the bass and the loudest melody notes */
const PAD = 0.018;
const BASS = 0.07;
const BELL = 0.1;

/**
 * Generative ambient music: slow pads drifting between chords, a bell melody
 * that wanders nearby notes of the current chord, and an occasional deep
 * bass. It's sparse on a barren planet and grows fuller and brighter with
 * wildness: more pads, more notes, short phrases and octave sparkles.
 */
export class Music {
  private chord = CHORDS[0] as number[];
  private nextChord = -1;
  private nextNote = 0;
  private last = ROOT + 19;
  /** notes left in the current phrase */
  private phrase = 0;

  constructor(private readonly out: Out) {}

  /** schedules whatever falls due before the next frame; `now` is the audio clock */
  update(now: number, wildness: number): void {
    if (this.nextChord < 0) {
      this.nextChord = now + 0.5;
      this.nextNote = now + 4;
    }
    // after a long stall (the tab hidden) start afresh rather than catching up
    if (this.nextChord < now - 1) this.nextChord = now;
    if (this.nextNote < now - 1) this.nextNote = now + 1;
    while (this.nextChord < now + LOOKAHEAD) this.changeChord(this.nextChord, wildness);
    while (this.nextNote < now + LOOKAHEAD) this.nextNote += this.playNote(this.nextNote, wildness);
  }

  /** the current chord's root as a MIDI note in the octave above ROOT, for effects to play in tune */
  get root(): number {
    return ROOT + mod12(this.chord[0] as number);
  }

  /** the current chord's notes in the octave starting at `low`, rising */
  tonesFrom(low: number): number[] {
    return this.chord.map((c) => low + mod12(ROOT + c - low)).sort((a, b) => a - b);
  }

  private changeChord(t: number, wild: number): void {
    const others = CHORDS.filter((c) => c !== this.chord);
    this.chord = others[Math.floor(Math.random() * others.length)] as number[];
    const length = range(...CHORD_TIME);
    this.nextChord = t + length;

    // gaps with no pad leave room for the bells
    if (Math.random() < 0.55 + 0.45 * wild) {
      const cutoff = 500 + 1000 * wild;
      for (const note of this.tonesFrom(ROOT).slice(0, 3 + Math.round(wild))) {
        pad(this.out, t + Math.random() * 1.5, note, PAD, 5, length - 4, 7, cutoff);
      }
    }
    if (Math.random() < 0.35 + 0.5 * wild) {
      pad(this.out, t, ROOT - 12 + mod12(this.chord[0] as number), BASS, 3, length * 0.5, 6, 220);
    }
  }

  /** plays a melody note at `t` and returns the gap until the next */
  private playNote(t: number, wild: number): number {
    const note = this.pickNote();
    this.last = note;
    bell(this.out, t, note, BELL * range(0.6, 1), range(2.5, 4.5));
    if (Math.random() < wild - 0.4) bell(this.out, t + 0.12, note + 12, BELL * 0.25, 2);
    if (this.phrase > 0) {
      this.phrase--;
      return range(0.25, 0.55);
    }
    if (Math.random() < 0.12 + 0.35 * wild) this.phrase = 1 + Math.floor(Math.random() * 3);
    const mean = SPARSE_GAP + (DENSE_GAP - SPARSE_GAP) * wild;
    return Math.max(0.8, -Math.log(1 - Math.random()) * mean);
  }

  /** a chord note in the melody's range, favouring small steps from the last */
  private pickNote(): number {
    const candidates: number[] = [];
    for (let n = MELODY_LOW; n <= MELODY_HIGH; n++) {
      if (n !== this.last && this.chord.some((c) => mod12(ROOT + c - n) === 0)) candidates.push(n);
    }
    const weights = candidates.map((n) => 1 / (1 + Math.abs(n - this.last) / 3));
    let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (const [i, w] of weights.entries()) {
      pick -= w;
      if (pick <= 0) return candidates[i] as number;
    }
    return candidates.at(-1) ?? this.last;
  }
}

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

function range(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}
