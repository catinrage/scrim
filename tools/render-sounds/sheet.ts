/**
 * Contact sheet for the offline renders: per sound, the waveform (min / max
 * per pixel) over a log-frequency spectrogram, so sounds can be judged
 * without speakers.
 */

const W = 364;
const WAVE_H = 44;
const SPEC_H = 76;
const FFT = 1024;
const F_LO = 40;
const F_HI = 20000;

/** In-place iterative radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * wr - im[b]! * wi;
        const xi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
      }
    }
  }
}

function heat(v: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  return [Math.round(255 * Math.min(1, t * 1.8)), Math.round(255 * Math.max(0, Math.min(1, t * 1.6 - 0.35))), Math.round(255 * Math.max(0, t * 2 - 1.2))];
}

export function drawTile(name: string, info: string, mono: Float32Array, sampleRate: number): void {
  const tile = document.createElement("div");
  tile.className = "tile";
  tile.innerHTML = `<b></b><span></span>`;
  tile.querySelector("b")!.textContent = name;
  tile.querySelector("span")!.textContent = info;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = WAVE_H + SPEC_H;
  tile.appendChild(canvas);
  document.getElementById("sheet")!.appendChild(tile);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, WAVE_H + SPEC_H);
  // Waveform.
  const per = mono.length / W;
  g.fillStyle = "#f3b35f";
  for (let x = 0; x < W; x++) {
    let lo = 0;
    let hi = 0;
    for (let i = Math.floor(x * per); i < Math.floor((x + 1) * per); i++) {
      const s = mono[i]!;
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    const y0 = (WAVE_H / 2) * (1 - hi);
    const y1 = (WAVE_H / 2) * (1 - lo);
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
  g.fillStyle = "rgba(255,80,60,0.5)";
  g.fillRect(0, 0, W, 1);
  g.fillRect(0, WAVE_H - 1, W, 1);
  // Spectrogram (log frequency, dB).
  const img = g.createImageData(W, SPEC_H);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let x = 0; x < W; x++) {
    const start = Math.floor((x / W) * Math.max(0, mono.length - FFT));
    for (let i = 0; i < FFT; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT - 1));
      re[i] = (mono[start + i] ?? 0) * hann;
      im[i] = 0;
    }
    fft(re, im);
    for (let y = 0; y < SPEC_H; y++) {
      const f = F_LO * Math.pow(F_HI / F_LO, 1 - y / (SPEC_H - 1));
      const bin = Math.min(FFT / 2 - 1, Math.round((f / sampleRate) * FFT));
      const mag = Math.hypot(re[bin]!, im[bin]!) / (FFT / 4);
      const db = 20 * Math.log10(mag + 1e-9);
      const [r, gg, b] = heat((db + 90) / 80);
      const o = (y * W + x) * 4;
      img.data[o] = r;
      img.data[o + 1] = gg;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, WAVE_H);
}
