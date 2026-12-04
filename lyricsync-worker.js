/* DAWN SOGNI — Whisper worker. Keeps the heavy AI off the page so the site can't freeze or crash.
 * in:  { audio: Float32Array (16 kHz mono), small: boolean }
 * out: { type: 'progress', p, m } | { type: 'done', words: [{ w, t }] } | { type: 'error', message }
 */
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

env.allowLocalModels = false;
const SR = 16000, WIN = 30, HOP = 27; // 30 s windows, 3 s overlap

self.onmessage = async ({ data }) => {
  const post = (p, m) => self.postMessage({ type: 'progress', p, m });
  try {
    // graphics card (WebGPU) is ~10x faster; otherwise the small model keeps CPU time reasonable
    const gpu = !data.small && self.navigator && navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null));
    const tries = [];
    if (gpu) tries.push(['onnx-community/whisper-base_timestamped', { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } }]);
    tries.push(['onnx-community/whisper-tiny_timestamped', { device: 'wasm', dtype: 'q8' }], ['Xenova/whisper-tiny', { device: 'wasm', dtype: 'q8' }]);
    const files = new Map();
    const progress_callback = (x) => {
      if (x.status === 'progress' && x.total) {
        files.set(x.file, [x.loaded, x.total]); let a = 0, b = 0; files.forEach(([u, v]) => { a += u; b += v; });
        post(0.05 + 0.25 * (a / b), `Downloading AI model ${(a / 1048576).toFixed(0)}/${(b / 1048576).toFixed(0)} MB (first time only)`);
      }
    };
    let asr = null, err;
    for (const [id, opt] of tries) {
      try { asr = await pipeline('automatic-speech-recognition', id, { ...opt, progress_callback }); break; }
      catch (e) { err = e; }
    }
    if (!asr) throw new Error('Could not load the AI model (' + (err && err.message || err) + ')');

    const audio = data.audio, total = audio.length / SR, words = [];
    let wordLevel = true;
    for (let s = 0; s < total; s += HOP) {
      post(0.3 + 0.68 * (s / total), `Listening ${fmt(s)} / ${fmt(total)}`);
      const piece = audio.subarray(Math.floor(s * SR), Math.min(audio.length, Math.floor((s + WIN) * SR)));
      if (piece.length < SR) break;
      let chunks = [];
      if (wordLevel) {
        try { chunks = (await asr(piece, { return_timestamps: 'word' })).chunks || []; }
        catch (e) { wordLevel = false; }
      }
      if (!wordLevel) { // segment timestamps → spread words evenly
        for (const c of (await asr(piece, { return_timestamps: true })).chunks || []) {
          const ws = String(c.text).trim().split(/\s+/).filter(Boolean), a = c.timestamp[0] || 0, b = c.timestamp[1] ?? a + ws.length * 0.35;
          ws.forEach((w, i) => chunks.push({ text: w, timestamp: [a + ((b - a) * i) / Math.max(1, ws.length)] }));
        }
      }
      for (const c of chunks) {
        const t = (c.timestamp[0] || 0);
        if (s > 0 && t < WIN - HOP - 0.5) continue;           // already heard in the previous window
        if (t + s > total + 1) continue;
        words.push({ w: c.text, t: s + t });
      }
    }
    self.postMessage({ type: 'done', words });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};

function fmt(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
