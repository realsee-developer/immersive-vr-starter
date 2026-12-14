/**
 * Background music + real-time analysis.
 * Produces three smoothed values in 0..1: level (loudness), low (bass / beat)
 * and high (treble). Swap the music by replacing the file passed to start().
 */
export class AudioReactive {
  audio;
  ctx: AudioContext | null;
  analyser!: AnalyserNode;
  gain!: GainNode;
  bins!: Uint8Array<ArrayBuffer>;
  level;
  low;
  high;
  lowAvg;

  constructor(src: string) {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.src = src;
    this.audio.loop = true;
    this.ctx = null;
    this.level = 0;
    this.low = 0;
    this.high = 0;
    this.lowAvg = 0;
  }

  get playing() {
    return !this.audio.paused;
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  async start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const source = this.ctx.createMediaElementSource(this.audio);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.75;
      this.analyser.minDecibels = -85;
      this.analyser.maxDecibels = -15;
      this.gain = this.ctx.createGain();
      source.connect(this.analyser);
      this.analyser.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    }
    await this.ctx.resume();
    this.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gain.gain.setValueAtTime(0, this.ctx.currentTime);
    this.gain.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 1.5);
    await this.audio.play();
  }

  pause() {
    this.audio.pause();
  }

  async toggle() {
    if (this.playing) this.pause();
    else await this.start();
    return this.playing;
  }

  /** Call once per frame. dt in seconds. */
  update(dt: number) {
    let level = 0;
    let low = 0;
    let high = 0;
    if (this.analyser && this.playing) {
      const b = this.bins;
      this.analyser.getByteFrequencyData(b);
      const hzPerBin = this.ctx!.sampleRate / this.analyser.fftSize;
      const band = (f0: number, f1: number) => {
        const i0 = Math.max(0, Math.floor(f0 / hzPerBin));
        const i1 = Math.min(b.length - 1, Math.ceil(f1 / hzPerBin));
        let s = 0;
        for (let i = i0; i <= i1; i++) s += b[i];
        return s / ((i1 - i0 + 1) * 255);
      };
      level = band(40, 6000);
      const lowNow = band(30, 160);
      // Beat emphasis: how far the bass is above its recent average.
      this.lowAvg += (lowNow - this.lowAvg) * Math.min(1, dt * 1.5);
      low = Math.min(1, Math.max(0, lowNow - this.lowAvg) * 3 + lowNow * 0.35);
      high = Math.min(1, band(3000, 10000) * 2.2);
    }
    // Fast attack, slow release.
    const ease = (cur: number, target: number, up: number, down: number) => cur + (target - cur) * Math.min(1, dt * (target > cur ? up : down));
    this.level = ease(this.level, level, 10, 2.5);
    this.low = ease(this.low, low, 18, 5);
    this.high = ease(this.high, high, 14, 4);
  }
}
