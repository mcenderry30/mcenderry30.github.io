/* Runs on the audio thread: key change and vocal reduction for your own files. */
class KeyAndVocals extends AudioWorkletProcessor {
  constructor() {
    super();
    this.key = 0; this.cut = 0; this.mix = 0; this.ph = 0; this.w = 0;
    this.N = 16384; this.buf = [new Float32Array(this.N), new Float32Array(this.N)];
    this.lo = 0; this.lo2 = 0; this.hi = 0; this.hi2 = 0;
    const a = f => 1 - Math.exp(-2 * Math.PI * f / sampleRate);
    this.aLo = a(170); this.aHi = a(7500);
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  read(b, d) {
    const p = this.w - d + this.N * 2, i = Math.floor(p), f = p - i, m = this.N - 1;
    return b[i & m] * (1 - f) + b[(i + 1) & m] * f;
  }
  process(ins, outs) {
    const I = ins[0], O = outs[0];
    if (!I.length) return true;
    const L = I[0], R = I[1] || I[0], r = Math.pow(2, this.key / 12), W = sampleRate * 0.075, m = this.N - 1;
    for (let i = 0; i < L.length; i++) {
      this.mix += (this.cut - this.mix) * 0.0008;
      const mid = (L[i] + R[i]) / 2;
      this.lo += (mid - this.lo) * this.aLo; this.lo2 += (this.lo - this.lo2) * this.aLo;
      this.hi += (mid - this.hi) * this.aHi;
      const noVoc = (L[i] - R[i]) * 0.75 + this.lo2 * 1.1 + (mid - this.hi) * 0.6;
      const l = L[i] + (noVoc - L[i]) * this.mix, q = R[i] + (noVoc - R[i]) * this.mix;
      this.buf[0][this.w & m] = l; this.buf[1][this.w & m] = q;
      if (this.key === 0) { O[0][i] = l; if (O[1]) O[1][i] = q; }
      else {
        this.ph += (1 - r) / W; this.ph -= Math.floor(this.ph);
        const p2 = (this.ph + 0.5) % 1, g = Math.sin(Math.PI * this.ph) ** 2, d1 = 2 + this.ph * W, d2 = 2 + p2 * W;
        O[0][i] = this.read(this.buf[0], d1) * g + this.read(this.buf[0], d2) * (1 - g);
        if (O[1]) O[1][i] = this.read(this.buf[1], d1) * g + this.read(this.buf[1], d2) * (1 - g);
      }
      this.w = (this.w + 1) & m;
    }
    return true;
  }
}
registerProcessor('key-and-vocals', KeyAndVocals);
