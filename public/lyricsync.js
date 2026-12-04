/* DAWN SOGNI — automatic lyric sync (runs in the admin's browser).
 * 1. Whisper (transformers.js) listens to the song and returns words with timestamps.
 * 2. The admin's own lyrics are aligned to those words (fuzzy, in order), so every
 *    lyric line gets the time its first word is sung. Lines the AI missed are
 *    interpolated between their neighbours.
 * window.DSLyricSync.auto(src, lyrics, onProgress) -> { text, matched, total }
 * window.DSLyricSync.align(lyrics, words)          -> same (pure, testable)
 */
(function () {
  const TFJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
  const MODELS = ['onnx-community/whisper-base_timestamped', 'Xenova/whisper-base'];
  const TS = /^\s*\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s?/;
  let asr = null;

  const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const stamp = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return `[${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}]`; };

  function lev(a, b) {
    if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const sim = (a, b) => (!a || !b ? 0 : 1 - lev(a, b) / Math.max(a.length, b.length));

  /** Align lyric lines to recognised words [{ w, t }]. */
  function align(lyrics, words) {
    const src = String(lyrics || '').replace(/\r/g, '').split('\n').map((l) => l.replace(TS, '').trimEnd());
    const lines = src.map((text) => {
      const s = text.trim(), tag = /^\[.*\]$/.test(s) || /^\(.*\)$/.test(s);
      return { text: s, tag, blank: !s, words: !s || tag ? [] : s.split(/\s+/).map(norm).filter(Boolean), t: null };
    });
    const L = []; lines.forEach((ln, li) => ln.words.forEach((w, k) => L.push({ w, li, k })));
    const W = words.map((x) => ({ w: norm(x.w), t: x.t })).filter((x) => x.w);
    const n = L.length, m = W.length;
    if (!n) throw new Error('Add the lyrics first.');
    if (!m) throw new Error('No vocals could be recognised in this audio.');

    // Needleman–Wunsch with fuzzy word similarity
    const GAP = -0.6, S = new Float32Array((n + 1) * (m + 1)), B = new Uint8Array((n + 1) * (m + 1)), at = (i, j) => i * (m + 1) + j;
    for (let i = 1; i <= n; i++) { S[at(i, 0)] = i * GAP; B[at(i, 0)] = 1; }
    for (let j = 1; j <= m; j++) { S[at(0, j)] = j * GAP * 0.3; B[at(0, j)] = 2; } // ad-libs/intro words are cheap to skip
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const s = sim(L[i - 1].w, W[j - 1].w), diag = S[at(i - 1, j - 1)] + (s >= 0.5 ? 2 * s : -1);
      const up = S[at(i - 1, j)] + GAP, left = S[at(i, j - 1)] + GAP * 0.3;
      if (diag >= up && diag >= left) { S[at(i, j)] = diag; B[at(i, j)] = 0; }
      else if (up >= left) { S[at(i, j)] = up; B[at(i, j)] = 1; }
      else { S[at(i, j)] = left; B[at(i, j)] = 2; }
    }
    const match = new Array(n).fill(-1);
    for (let i = n, j = m; i > 0 || j > 0;) {
      const b = i && j ? B[at(i, j)] : i ? 1 : 2;
      if (b === 0) { if (sim(L[i - 1].w, W[j - 1].w) >= 0.5) match[i - 1] = j - 1; i--; j--; }
      else if (b === 1) i--; else j--;
    }

    // line start = first matched word, pulled back by the words sung before it
    const firstIdx = new Map(); L.forEach((x, i) => { if (!firstIdx.has(x.li)) firstIdx.set(x.li, i); });
    let matched = 0;
    lines.forEach((ln, li) => {
      if (!ln.words.length) return;
      const s = firstIdx.get(li);
      for (let k = 0; k < ln.words.length; k++) {
        const j = match[s + k]; if (j < 0) continue;
        ln.t = Math.max(0, W[j].t - k * 0.28); break;
      }
      for (let k = 0; k < ln.words.length; k++) if (match[s + k] >= 0) matched++;
    });

    // interpolate lines without anchors (by lyric word position)
    const content = lines.map((l, i) => ({ l, i })).filter((x) => x.l.words.length);
    const end = W[W.length - 1].t + 2;
    content.forEach((x, ci) => {
      if (x.l.t !== null) return;
      let a = ci - 1; while (a >= 0 && content[a].l.t === null) a--;
      let b = ci + 1; while (b < content.length && content[b].l.t === null) b++;
      const ta = a >= 0 ? content[a].l.t : Math.max(0, W[0].t - 1), tb = b < content.length ? content[b].l.t : end;
      const ia = a >= 0 ? firstIdx.get(content[a].i) : 0, ib = b < content.length ? firstIdx.get(content[b].i) : n;
      x.l.t = ta + (tb - ta) * ((firstIdx.get(x.i) - ia) / Math.max(1, ib - ia));
    });
    // keep strictly increasing
    let last = -1; content.forEach((x) => { if (x.l.t <= last) x.l.t = last + 0.3; last = x.l.t; });
    // section tags take the time of the next sung line
    lines.forEach((ln, i) => { if (ln.tag) { const nx = lines.slice(i + 1).find((x) => x.words.length); ln.t = nx ? Math.max(0, nx.t - 0.05) : last; } });

    const text = lines.filter((l) => !l.blank).map((l) => `${stamp(l.t)} ${l.text}`).join('\n');
    return { text, matched, total: n };
  }

  async function pcm16k(src, onProgress) {
    onProgress && onProgress(0.02, 'Reading audio');
    const buf = await (await fetch(src)).arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const dec = await ctx.decodeAudioData(buf); ctx.close && ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(dec.duration * 16000), 16000);
    const s = off.createBufferSource(); s.buffer = dec;
    // keep the vocal range, tame kick/bass and hats so Whisper hears the voice
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 150;
    const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
    s.connect(hp); hp.connect(lp); lp.connect(off.destination); s.start();
    const out = await off.startRendering();
    return out.getChannelData(0);
  }

  async function load(onProgress) {
    if (asr) return asr;
    onProgress && onProgress(0.05, 'Loading AI model (first time ~80 MB)');
    const T = await import(TFJS);
    T.env.allowLocalModels = false;
    const gpu = !!(navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null)));
    const files = new Map();
    const progress_callback = (p) => {
      if (p.status === 'progress' && p.total) {
        files.set(p.file, [p.loaded, p.total]);
        let a = 0, b = 0; files.forEach(([x, y]) => { a += x; b += y; });
        onProgress && onProgress(0.05 + 0.35 * (a / b), `Downloading AI model ${(a / 1048576).toFixed(0)}/${(b / 1048576).toFixed(0)} MB`);
      }
    };
    let err;
    for (const id of MODELS) {
      for (const opt of gpu ? [{ device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } }, { dtype: 'q8' }] : [{ dtype: 'q8' }]) {
        try { asr = await T.pipeline('automatic-speech-recognition', id, { ...opt, progress_callback }); return asr; }
        catch (e) { err = e; console.warn('[lyricsync]', id, opt, e); }
      }
    }
    throw new Error('Could not load the AI model: ' + (err && err.message || err));
  }

  async function auto(src, lyrics, onProgress) {
    if (!String(lyrics || '').trim()) throw new Error('Add the lyrics first.');
    const audio = await pcm16k(src, onProgress);
    const p = await load(onProgress);
    onProgress && onProgress(0.45, 'Listening to the song');
    const secs = audio.length / 16000;
    let tick = setInterval(() => { if (onProgress) { tick.p = Math.min(0.95, (tick.p || 0.45) + 0.5 / Math.max(10, secs / 2)); onProgress(tick.p, 'Listening to the song'); } }, 1000);
    let words = [];
    try {
      try {
        const r = await p(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
        words = (r.chunks || []).map((c) => ({ w: c.text, t: c.timestamp[0] }));
      } catch (e) {
        console.warn('[lyricsync] word timestamps failed, using segments', e);
        const r = await p(audio, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
        (r.chunks || []).forEach((c) => {
          const ws = String(c.text).trim().split(/\s+/).filter(Boolean), a = c.timestamp[0] || 0, b = c.timestamp[1] ?? a + ws.length * 0.35;
          ws.forEach((w, i) => words.push({ w, t: a + ((b - a) * i) / Math.max(1, ws.length) }));
        });
      }
    } finally { clearInterval(tick); }
    onProgress && onProgress(0.97, 'Matching your lyrics');
    const out = align(lyrics, words);
    onProgress && onProgress(1, 'Done');
    return out;
  }

  window.DSLyricSync = { auto, align, stamp };
})();
