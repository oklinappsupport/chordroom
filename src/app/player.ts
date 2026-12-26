// Minimal Web Audio player: a metronome click plus piano chords and a bass note (Salamander Grand Piano samples
// with a built-in synth fallback). Scheduling uses the audio clock with a short look-ahead, so it stays steady.
import { chordNotes, type PlayEvent, type Timeline } from '../engine';

export interface PlayOptions {
  timeline: Timeline;
  bpm: number;
  beatsPerBar: number;
  /** Read as notes are scheduled, so the Click / Chords switches work while playing. */
  live: { click: boolean; chords: boolean };
  /** Fired when a chord starts (index into timeline.events). */
  onEvent: (index: number) => void;
  onEnd: () => void;
}

/** Recorded piano notes (Salamander Grand Piano, CC BY 3.0, see README): MIDI note → file. Notes in between are these, re-pitched by up to 3 semitones. */
const PIANO: [number, string][] = [[36, 'C2'], [42, 'Fs2'], [48, 'C3'], [54, 'Fs3'], [60, 'C4'], [66, 'Fs4'], [72, 'C5'], [78, 'Fs5']];
let pianoLoad: Promise<Map<number, AudioBuffer> | null> | null = null;

function loadPiano(ctx: AudioContext): Promise<Map<number, AudioBuffer> | null> {
  pianoLoad ??= (async () => {
    try {
      const out = new Map<number, AudioBuffer>();
      await Promise.all(PIANO.map(async ([midi, name]) => {
        const res = await fetch(`/samples/piano/${name}.mp3`);
        if (!res.ok) throw new Error(name);
        out.set(midi, await ctx.decodeAudioData(await res.arrayBuffer()));
      }));
      return out;
    } catch { pianoLoad = null; return null; } // offline or blocked: the synthesised sound is used instead
  })();
  return pianoLoad;
}

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Player {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private fadeTimer: number | null = null;
  private pending = new Set<number>();
  private nodes = new Set<OscillatorNode | AudioBufferSourceNode>();
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private wave: PeriodicWave | null = null;
  private noise: AudioBuffer | null = null;
  private piano: Map<number, AudioBuffer> | null = null;
  private onEnd: (() => void) | null = null;
  private run = 0;
  private playing = false;

  get isPlaying() { return this.playing; }

  private setPlaybackSession() {
    try {
      const session = (navigator as any).audioSession;
      if (session) session.type = 'playback';
    } catch { /* unsupported or blocked */ }
  }

  private track(node: OscillatorNode | AudioBufferSourceNode) {
    this.nodes.add(node);
    node.onended = () => {
      this.nodes.delete(node);
      try { node.disconnect(); } catch { /* already disconnected */ }
    };
  }

  private ensure() {
    this.setPlaybackSession();
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      const ctx: AudioContext = new AC();
      this.ctx = ctx;
      ctx.onstatechange = () => {
        if (this.playing && ((ctx.state as string) === 'interrupted' || ctx.state === 'closed')) {
          const end = this.onEnd;
          this.stop();
          end?.();
        }
      };
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor(); // keeps a full chord from clipping
      comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
      this.master.connect(comp).connect(ctx.destination);
      // A small, soft room: decaying noise as an impulse response. Makes the chords sit together instead of sounding dry and electronic.
      const len = Math.floor(ctx.sampleRate * 1.8);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.14;
      this.reverb.connect(wet).connect(this.master);
      // A piano-like tone: a few harmonics, strong fundamental, quickly fading overtones.
      const imag = new Float32Array([0, 1, 0.5, 0.26, 0.14, 0.08, 0.04, 0.02]);
      this.wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag);
      // A tiny burst of noise for the hammer.
      this.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
      const nd = this.noise.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    }
    return this.ctx;
  }

  /** Must run from a tap/click (iOS only allows audio after a user gesture). */
  async start(o: PlayOptions) {
    this.stop();
    const run = this.run;
    this.setPlaybackSession();
    const ctx = this.ensure();
    if (!this.piano) {
      // Load real piano samples in the background so playback starts immediately with synth fallback until ready.
      loadPiano(ctx).then(p => { if (p && this.ctx === ctx) this.piano = p; });
    }
    await ctx.resume();
    if (run !== this.run) return; // stopped while resuming
    if (this.fadeTimer !== null) { clearTimeout(this.fadeTimer); this.fadeTimer = null; }
    if (this.master) {
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.01);
    }
    this.onEnd = o.onEnd;
    this.playing = true;
    const spb = 60 / o.bpm;
    const countIn = o.beatsPerBar; // one bar of clicks first
    const t0 = ctx.currentTime + 0.12;
    const at = (beat: number) => t0 + (beat + countIn) * spb;
    const totalBeats = o.timeline.totalBeats;
    let nextBeat = -countIn;
    let nextEv = 0;

    const tick = () => {
      if (!this.playing) return;
      const horizon = ctx.currentTime + 0.2;
      while (nextBeat < totalBeats && at(nextBeat) < horizon) {
        if (o.live.click || nextBeat < 0) this.click(at(nextBeat), ((nextBeat % o.beatsPerBar) + o.beatsPerBar) % o.beatsPerBar === 0);
        nextBeat++;
      }
      while (nextEv < o.timeline.events.length && at(o.timeline.events[nextEv].start) < horizon) {
        const ev = o.timeline.events[nextEv];
        const when = at(ev.start);
        if (o.live.chords) this.chord(ev, when, ev.beats * spb);
        const idx = nextEv;
        const id = window.setTimeout(() => { this.pending.delete(id); if (this.playing) o.onEvent(idx); }, Math.max(0, (when - ctx.currentTime) * 1000));
        this.pending.add(id);
        nextEv++;
      }
      if (nextBeat >= totalBeats && nextEv >= o.timeline.events.length) {
        // let the last chord ring out, then finish
        const endId = window.setTimeout(() => { this.pending.delete(endId); if (this.playing) { this.stop(); o.onEnd(); } }, Math.max(0, (at(totalBeats) - ctx.currentTime) * 1000) + 150);
        this.pending.add(endId);
        if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
      }
    };
    this.timer = window.setInterval(tick, 25);
    tick();
  }

  stop() {
    this.run++;
    this.playing = false;
    this.onEnd = null;
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    if (this.fadeTimer !== null) { clearTimeout(this.fadeTimer); this.fadeTimer = null; }
    this.pending.forEach(id => clearTimeout(id));
    this.pending.clear();
    for (const node of this.nodes) {
      node.onended = null;
      try { node.stop(); } catch { /* not started or already stopped */ }
      try { node.disconnect(); } catch { /* already disconnected */ }
    }
    this.nodes.clear();
    if (this.master && this.ctx) {
      // fade out whatever is still ringing, then restore the level
      const m = this.master, c = this.ctx;
      m.gain.cancelScheduledValues(c.currentTime);
      m.gain.setTargetAtTime(0, c.currentTime, 0.03);
      this.fadeTimer = window.setTimeout(() => {
        this.fadeTimer = null;
        if (this.master !== m || this.ctx !== c) return;
        m.gain.cancelScheduledValues(c.currentTime);
        m.gain.setValueAtTime(0.9, c.currentTime);
      }, 250);
    }
  }

  dispose() {
    this.stop();
    if (this.fadeTimer !== null) { clearTimeout(this.fadeTimer); this.fadeTimer = null; }
    const ctx = this.ctx;
    if (ctx) {
      ctx.onstatechange = null;
      ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.master = null;
    this.reverb = null;
    this.wave = null;
    this.noise = null;
  }

  private click(when: number, accent: boolean) {
    const ctx = this.ctx!, g = ctx.createGain(), o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.22, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    o.connect(g).connect(this.master!);
    this.track(o);
    o.start(when);
    o.stop(when + 0.06);
  }

  private chord(ev: PlayEvent, when: number, dur: number) {
    const n = chordNotes(ev.chord);
    if (!n) return;
    const ctx = this.ctx!;
    const end = when + Math.max(0.15, dur * 0.97);
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    lp.Q.value = 0.4;
    bus.connect(lp);
    lp.connect(this.master!);
    lp.connect(this.reverb!);
    if (this.piano) {
      const p = 0.5 / Math.sqrt(n.notes.length);
      n.notes.forEach((m, i) => this.sample(bus, m, when + 0.008 + i * 0.012, end, p * (0.85 + Math.random() * 0.3)));
      this.sample(bus, n.bass, when, end, 0.5);
      return;
    }
    const peak = 0.3 / Math.sqrt(n.notes.length);
    // Played like a hand on a piano: low to high with a few milliseconds between notes, each a little different in strength.
    n.notes.forEach((m, i) => this.tone(bus, midiHz(m), when + 0.012 + i * 0.011, end, peak * (0.88 + Math.random() * 0.24)));
    this.tone(bus, midiHz(n.bass), when, end, 0.26);
    this.tone(bus, midiHz(n.bass + 12), when + 0.004, end, 0.09); // octave above the bass: fuller low end
    this.thump(bus, when);
  }

  /** One recorded piano note, re-pitched from the nearest sample; it rings and is released softly when the chord ends. */
  private sample(dest: AudioNode, midi: number, when: number, end: number, peak: number) {
    let base = 36, best = 99;
    for (const m of this.piano!.keys()) if (Math.abs(m - midi) < best) { best = Math.abs(m - midi); base = m; }
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = this.piano!.get(base)!;
    src.playbackRate.value = Math.pow(2, (midi - base) / 12);
    g.gain.setValueAtTime(peak, when);
    g.gain.setTargetAtTime(0.0001, end, 0.12);
    src.connect(g).connect(dest);
    this.track(src);
    src.start(when);
    src.stop(end + 1);
  }

  /** One piano-like note: two slightly detuned oscillators, a fast attack and a natural decay that is longer for low notes. */
  private tone(dest: AudioNode, hz: number, when: number, end: number, peak: number) {
    const ctx = this.ctx!, g = ctx.createGain();
    peak *= 0.5; // two oscillators per note
    const decay = Math.max(0.3, 1.5 - (hz - 100) / 650); // seconds: low notes ring, high notes fade sooner
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + 0.008);
    g.gain.setTargetAtTime(peak * 0.12, when + 0.008, decay);
    g.gain.cancelScheduledValues(end);
    g.gain.setTargetAtTime(0.0001, end, 0.1); // soft release so chord changes do not click
    g.connect(dest);
    for (const cents of [-4, 4]) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.wave!);
      o.frequency.value = hz;
      o.detune.value = cents;
      o.connect(g);
      this.track(o);
      o.start(when);
      o.stop(end + 0.7);
    }
  }

  private thump(dest: AudioNode, when: number) {
    const ctx = this.ctx!, src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise!;
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    g.gain.value = 0.05;
    src.connect(bp).connect(g).connect(dest);
    this.track(src);
    src.start(when);
  }
}
