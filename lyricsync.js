/* DAWN SOGNI — automatic lyric sync (runs in the admin's browser).
 * 1. Whisper (transformers.js, in lyricsync-worker.js) listens in 30 s pieces and returns words with timestamps.
 * 2. The admin's own lyrics are aligned to those words (fuzzy, in order), so every
 *    lyric line gets the time its first word is sung. Lines the AI missed are
 *    interpolated between their neighbours.
 * window.DSLyricSync.auto(src, lyrics, onProgress) -> { text, matched, total }
 * window.DSLyricSync.align(lyrics, words)          -> same (pure, testable)
 */
(function () {
  const TS = /^\s*\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s?/;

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

    // line start: median of the starts implied by its *confidently* heard words
    const firstIdx = new Map(); L.forEach((x, i) => { if (!firstIdx.has(x.li)) firstIdx.set(x.li, i); });
    let matched = 0;
    const anchors = [];
    lines.forEach((ln, li) => {
      if (!ln.words.length) return;
      const s0 = firstIdx.get(li), est = [];
      for (let k = 0; k < ln.words.length; k++) {
        const j = match[s0 + k]; if (j < 0) continue; matched++;
        const w = ln.words[k], q = sim(w, W[j].w);
        if ((w.length >= 3 && q >= 0.75) || (w.length >= 2 && q === 1 && ln.words.length <= 3)) est.push(Math.max(0, W[j].t - k * 0.3));
      }
      if (est.length) { est.sort((x, y) => x - y); anchors.push({ li, t: est[Math.floor(est.length / 2)], n: est.length }); }
    });
    // keep the largest set of anchors that move forward in time (drops misheard outliers)
    const keep = new Set();
    if (anchors.length) {
      const len = anchors.map(() => 1), prv = anchors.map(() => -1);
      for (let i = 0; i < anchors.length; i++) for (let j = 0; j < i; j++)
        if (anchors[j].t + 0.4 * (firstIdx.get(anchors[i].li) - firstIdx.get(anchors[j].li) > 0 ? 1 : 0) <= anchors[i].t && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prv[i] = j; }
      let best = 0; len.forEach((v, i) => { if (v > len[best]) best = i; });
      for (let i = best; i >= 0; i = prv[i]) keep.add(i);
    }
    anchors.forEach((a, i) => { if (keep.has(i)) lines[a.li].t = a.t; });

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
    let dec; try { dec = await ctx.decodeAudioData(buf); } finally { ctx.close && ctx.close(); }
    const off = new OfflineAudioContext(1, Math.ceil(dec.duration * 16000), 16000);
    const s = off.createBufferSource(); s.buffer = dec;
    // keep the vocal range, tame kick/bass and hats so Whisper hears the voice
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 150;
    const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
    s.connect(hp); hp.connect(lp); lp.connect(off.destination); s.start();
    const out = await off.startRendering();
    return new Float32Array(out.getChannelData(0));
  }

  // phones / low-memory devices get the small model
  const small = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.deviceMemory && navigator.deviceMemory <= 4) || window.innerWidth < 760;

  let cur = null;
  function cancel() { if (cur) { cur.w.terminate(); cur.fail(new Error('Cancelled')); cur = null; } }
  function listen(audio, onProgress) {
    return new Promise((ok, fail) => {
      let w;
      try { w = new Worker('lyricsync-worker.js', { type: 'module' }); }
      catch (e) { fail(new Error('This browser cannot run the AI. Use Chrome or Edge on a computer, or Tap to sync.')); return; }
      cur = { w, fail };
      const end = (fn, v) => { w.terminate(); cur = null; fn(v); }; // terminate frees the model's memory
      w.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress && onProgress(data.p, data.m);
        else if (data.type === 'done') end(ok, data.words);
        else end(fail, new Error(data.message));
      };
      w.onerror = (e) => { e.preventDefault && e.preventDefault(); end(fail, new Error(e.message || 'The AI stopped (the device may be low on memory).')); };
      w.postMessage({ audio, small: small() }, [audio.buffer]);
    });
  }

  async function auto(src, lyrics, onProgress) {
    if (!String(lyrics || '').trim()) throw new Error('Add the lyrics first.');
    const audio = await pcm16k(src, onProgress);
    onProgress && onProgress(0.05, 'Starting AI');
    const words = await listen(audio, onProgress);
    onProgress && onProgress(0.99, 'Matching your lyrics');
    const out = align(lyrics, words);
    onProgress && onProgress(1, 'Done');
    return out;
  }

  window.DSLyricSync = { auto, align, stamp, cancel };
})();
