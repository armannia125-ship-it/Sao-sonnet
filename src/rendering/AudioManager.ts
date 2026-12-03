// Procedural ambience with the Web Audio API (no audio files): wind, rain, birds (day), crickets (night).
export class AudioManager {
  private ctx: AudioContext | null = null; private master!: GainNode; private wind!: GainNode; private rain!: GainNode; private cricket!: GainNode; private nextBird = 0; volume = 0.5; muted = false;
  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext; if (!Ctx) return;
    const c = (this.ctx = new Ctx()); this.master = c.createGain(); this.master.gain.value = this.volume * 0.5; this.master.connect(c.destination);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type: BiquadFilterType, freq: number) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return g; };
    this.wind = noise('lowpass', 420); this.rain = noise('highpass', 2600);
    const o = c.createOscillator(); o.frequency.value = 4300; const am = c.createOscillator(); am.frequency.value = 7; const ag = c.createGain(); ag.gain.value = 0.5; const base = c.createGain(); base.gain.value = 0.5; am.connect(ag); const amp = c.createGain(); amp.gain.value = 0; ag.connect(amp.gain); o.connect(amp); amp.connect(base); this.cricket = base; base.gain.value = 0; base.connect(this.master); o.start(); am.start();
  }
  update(w: { wind: number; rain: number; storm: number }, daylight: number, now: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.5, t, 0.1);
    this.wind.gain.setTargetAtTime(0.03 + w.wind * 0.18 + w.storm * 0.1, t, 0.5); this.rain.gain.setTargetAtTime(w.rain * 0.12, t, 0.5);
    this.cricket.gain.setTargetAtTime(daylight < 0.25 && w.rain < 0.3 ? 0.012 : 0, t, 1);
    if (daylight > 0.45 && w.rain < 0.4 && now > this.nextBird) {
      this.nextBird = now + 1.5 + Math.random() * 5; const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; const f0 = 2200 + Math.random() * 1800;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * (1.2 + Math.random() * 0.5), t + 0.12); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.25);
    }
  }
}
