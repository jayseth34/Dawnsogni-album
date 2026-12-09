import { CommentsService, SongComment, ago } from '../core/comments.service';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BRANCH, OWNER, REPO, sha256 } from '../core/content.service';
import { Release, ReleaseStatus, ReleaseType, SiteContent, Track } from '../core/models';
import { buildSharePages } from '../core/share-pages.mjs';

declare const DSMedia: any;
const MAXB = 45 * 1024 * 1024;
const TS = /^\s*\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s?/;
const uid = (p: string) => p + '-' + Math.random().toString(36).slice(2, 8);
const TYPES: ReleaseType[] = ['Album', 'EP', 'Single', 'Deluxe'];
const STATUSES: [ReleaseStatus, string][] = [['teaser', 'Teaser — mystery art, previews, tracklist hidden'], ['announced', 'Announced — title, artwork, date, credits, pre-save'],
  ['upcoming', 'Upcoming — tracklist revealed, previews, countdown'], ['released', 'Released — OUT NOW, everything playable']];

@Component({
  selector: 'ds-admin', standalone: true, imports: [RouterLink],
  template: `
  <div class="adm">
    <header class="adm-bar">
      <a routerLink="/" class="adm-logo"><img src="assets/ds-logo-dark.png" alt="" /><span>Admin</span></a>
      <span class="adm-status" [class.dirty]="dirty()">{{ busy().size ? 'Processing files…' : dirty() ? 'Unsaved changes' : connected() ? 'All changes published' : '' }}</span>
      <a href="#/" target="_blank" class="abtn ghost">View site ↗</a>
      <button class="abtn red" [disabled]="!dirty() || busy().size > 0 || publishing()" (click)="publish()">{{ publishing() ? 'Publishing…' : 'Publish' }}</button>
    </header>

    @if (!connected()) {
      <section class="acard connect">
        <h2>Connect to GitHub</h2>
        <p class="hint">Publishing writes to your repository and the site updates instantly. Create a
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token</a>
          with access to <b>only {{ repo }}</b> and <b>Contents: Read and write</b>. It's stored only in this browser.</p>
        <form class="arow" (submit)="connect($event)"><input name="tok" type="password" placeholder="github_pat_…" autocomplete="off" [value]="token" /><button class="abtn red">Connect</button></form>
        @if (err()) { <p class="aerr">{{ err() }}</p> }
      </section>
    } @else {
    <div class="adm-grid">
      <aside class="adm-side">
        <button class="abtn red full" (click)="newRelease()">+ New release</button>
        <button class="rel-item" [class.on]="sel() === 'settings'" (click)="sel.set('settings')"><b>Artist & settings</b><small>Name, tagline, links</small></button>
        <button class="rel-item" [class.on]="sel() === 'comments'" (click)="openComments()"><b>Comments</b><small>{{ d().commentsUrl ? 'Read & delete' : 'Not set up yet' }}</small></button>
        @for (r of d().releases; track r.id) {
          <button class="rel-item" [class.on]="sel() === r.id" (click)="sel.set(r.id)">
            <img [src]="src(r.cover || r.teaserArt)" alt="" onerror="this.style.visibility='hidden'" />
            <div><b>{{ r.title || 'Untitled' }}</b><small>{{ r.type }} · {{ statusLabel(r.status) }}{{ r.published ? '' : ' · hidden' }}{{ r.featured ? ' · ★' : '' }}</small></div>
          </button>
        }
        <p class="hint small">Signed in to {{ owner }}/{{ repo }} · <a href="javascript:void 0" (click)="copyToken()">{{ copied() ? 'token copied ✓' : 'copy token' }}</a> · <a href="javascript:void 0" (click)="forget()">sign out</a></p>
      </aside>

      <main class="adm-main">
        @if (sel() === 'settings') {
          <section class="acard">
            <h2>Artist & settings</h2>
            <div class="g2">
              <label>Artist name<input [value]="d().artist.name" (input)="d().artist.name = v($event); touch()" /></label>
              <label>Tagline<input [value]="d().artist.tagline || ''" (input)="d().artist.tagline = v($event); touch()" placeholder="A different frequency" /></label>
              <label>Shop link<input [value]="d().shopUrl || ''" (input)="d().shopUrl = v($event); touch()" /></label>
              <label>Instagram link<input [value]="d().instagram || ''" (input)="d().instagram = v($event); touch()" /></label>
            </div>
          </section>
          <section class="acard">
            <h2>Song comments</h2>
            <p class="hint">Paste the Google Apps Script Web app link (ends with <b>/exec</b>), then Publish. Leave empty to hide comments.</p>
            <label>Comments link<input [value]="d().commentsUrl || ''" (input)="d().commentsUrl = v($event).trim(); touch()" placeholder="https://script.google.com/macros/s/…/exec" /></label>
          </section>
        } @else if (sel() === 'comments') {
          <section class="acard">
            <div class="ahead"><h2>Comments</h2>@if (d().commentsUrl) { <button class="abtn ghost" (click)="loadComments()">Refresh</button> }</div>
            @if (!d().commentsUrl) { <p class="hint">Add the Comments link in Artist & settings first.</p> }
            @else {
              <div class="arow"><input type="password" placeholder="Admin key (ADMIN_KEY from the script)" [value]="ckey()" (input)="ckey.set(v($event))" /><button class="abtn" (click)="saveKey()">{{ keyOk() ? 'Saved ✓' : 'Save key' }}</button></div>
              @if (cmErr()) { <p class="aerr">{{ cmErr() }}</p> }
              @if (cms() === null) { <p class="hint">Loading…</p> }
              @else {
                <p class="hint">{{ cms()!.length }} comments</p>
                <ul class="acm">@for (x of cms(); track x.id) {
                  <li><div><b>{{ x.name }}</b> <small>on {{ trackName(x.track) }} · {{ ago(x.time) }}</small><p>{{ x.text }}</p></div>
                    <button class="abtn ghost sm" (click)="delComment(x)">Delete</button></li>
                } @empty { <li class="hint">No comments yet.</li> }</ul>
              }
            }
          </section>
        } @else if (rel(); as r) {
          <section class="acard">
            <div class="ahead"><h2>{{ r.title || 'New release' }}</h2>
              <label class="sw"><input type="checkbox" [checked]="r.published" (change)="r.published = c($event); touch()" /><i></i>{{ r.published ? 'Published' : 'Hidden' }}</label>
              <label class="sw"><input type="checkbox" [checked]="!!r.featured" (change)="setFeatured(r, c($event))" /><i></i>Featured on Home</label>
            </div>
            <div class="g3">
              <label>Title<input [value]="r.title" (input)="r.title = v($event); touch()" placeholder="Album / EP / single name" /></label>
              <label>Type<select (change)="r.type = $any(v($event)); touch()">@for (t of types; track t) { <option [value]="t" [selected]="r.type === t">{{ t === 'Deluxe' ? 'Deluxe edition' : t }}</option> }</select></label>
              <label>Release date & time<input type="datetime-local" [value]="r.releaseDate || ''" (input)="r.releaseDate = v($event); touch()" /></label>
            </div>
            <label>Release status<select (change)="r.status = $any(v($event)); touch()">@for (s of statuses; track s[0]) { <option [value]="s[0]" [selected]="r.status === s[0]">{{ s[1] }}</option> }</select></label>
            <p class="hint small">Announced and Upcoming releases switch to <b>Out now</b> automatically when the release date arrives.</p>
            <label>Description<textarea rows="3" (input)="r.description = v($event); touch()">{{ r.description || '' }}</textarea></label>
            <label>Teaser text (shown during the Teaser stage)<input [value]="r.teaserText || ''" (input)="r.teaserText = v($event); touch()" placeholder="Something is coming…" /></label>
            <div class="g2">
              <div class="upl"><span>Album artwork</span>
                <div class="upl-row">@if (r.cover) { <img [src]="src(r.cover)" alt="" /> }
                  <label class="abtn ghost sm">{{ r.cover ? 'Replace' : 'Upload' }}<input type="file" accept="image/*" hidden (change)="pick($event, r, 'cover')" /></label>
                  @if (r.cover) { <button class="abtn ghost sm" (click)="r.cover = ''; touch()">Remove</button> }
                  <small>{{ note(r.id + '.cover', r.cover) }}</small></div></div>
              <div class="upl"><span>Teaser artwork</span>
                <div class="upl-row">@if (r.teaserArt) { <img [src]="src(r.teaserArt)" alt="" /> }
                  <label class="abtn ghost sm">{{ r.teaserArt ? 'Replace' : 'Upload' }}<input type="file" accept="image/*" hidden (change)="pick($event, r, 'teaserArt')" /></label>
                  @if (r.teaserArt) { <button class="abtn ghost sm" (click)="r.teaserArt = ''; touch()">Remove</button> }
                  <small>{{ note(r.id + '.teaserArt', r.teaserArt) }}</small></div></div>
            </div>

            <h3>Credits</h3>
            @for (cr of r.credits; track $index; let i = $index) {
              <div class="arow"><input [value]="cr.role" (input)="cr.role = v($event); touch()" placeholder="Role (Producer, Mixing, Feat…)" />
                <input [value]="cr.name" (input)="cr.name = v($event); touch()" placeholder="Name" />
                <button class="abtn ghost sm" (click)="r.credits!.splice(i, 1); touch()">✕</button></div>
            }
            <button class="abtn ghost sm" (click)="r.credits!.push({ role: '', name: '' }); touch()">+ Add credit</button>

            <h3>Exclusive</h3>
            <label class="sw"><input type="checkbox" [checked]="!!r.exclusive" (change)="r.exclusive = c($event); touch()" /><i></i>Locked with an access code</label>
            @if (r.exclusive) {
              <label>Access code {{ r.accessHash ? '(set — type a new one to change)' : '' }}<input (change)="setCode(r, v($event))" placeholder="e.g. NIGHTSHIFT" /></label>
            }
          </section>

          <section class="acard">
            <div class="ahead"><h2>Tracks</h2><button class="abtn red sm" (click)="addTrack(r)">+ Add track</button></div>
            <p class="hint small">Drag order with ↑ ↓. Audio is compressed automatically (a video dropped in becomes audio). Duration is read from the file.</p>
            @for (t of r.tracks; track t.id; let i = $index) {
              <details class="tcard" [open]="openTrack() === t.id" (toggle)="onToggle($event, t.id)">
                <summary><span class="tn">{{ i + 1 }}</span>@if (t.cover) { <img class="tthumb" [src]="src(t.cover)" alt="" /> }<b>{{ t.title || 'Untitled track' }}</b>
                  @if (t.explicit) { <span class="exp">E</span> }<small>{{ fmt(t.duration) }}{{ t.audio ? '' : ' · no audio' }}</small>
                  <span class="spacer"></span>
                  <button class="abtn ghost xs" (click)="move(r, i, -1, $event)">↑</button><button class="abtn ghost xs" (click)="move(r, i, 1, $event)">↓</button>
                  <button class="abtn ghost xs" (click)="delTrack(r, i, $event)">✕</button></summary>
                <div class="tbody">
                  <label>Title<input [value]="t.title" (input)="t.title = v($event); touch()" /></label>
                  <div class="upl"><span>Audio</span>
                    <div class="upl-row">@if (t.audio && !busy().has(t.id + '.audio')) { <audio controls preload="none" [src]="src(t.audio)"></audio> }
                      @if (!busy().has(t.id + '.audio')) { <label class="abtn ghost sm">{{ t.audio ? 'Replace' : 'Upload audio' }}<input type="file" accept="audio/*,video/*" hidden (change)="pick($event, t, 'audio')" /></label> }
                      <small>{{ note(t.id + '.audio', t.audio) }}</small></div></div>
                  <div class="upl"><span>Song image <em class="hint">(optional — shown in the player for this song; the album artwork stays the album's cover)</em></span>
                    <div class="upl-row">@if (t.cover) { <img [src]="src(t.cover)" alt="" /> } @else if (r.cover) { <img class="fallback" [src]="src(r.cover)" alt="" title="Using the album artwork" /> }
                      <label class="abtn ghost sm">{{ t.cover ? 'Replace' : 'Upload image' }}<input type="file" accept="image/*" hidden (change)="pick($event, t, 'cover')" /></label>
                      @if (t.cover) { <button class="abtn ghost sm" (click)="t.cover = ''; touch()">Use album artwork</button> }
                      <small>{{ t.cover ? note(t.id + '.cover', t.cover) : 'Using the album artwork' }}</small></div></div>
                  <div class="upl"><span>Song video <em class="hint">(optional — a short loop, 3–8 seconds, plays silently behind the song in the full-screen player)</em></span>
                    <div class="upl-row">@if (t.canvas && !busy().has(t.id + '.canvas')) { <video class="canvas-prev" [src]="src(t.canvas)" [muted]="true" loop autoplay playsinline></video> }
                      @if (!busy().has(t.id + '.canvas')) { <label class="abtn ghost sm">{{ t.canvas ? 'Replace' : 'Upload video' }}<input type="file" accept="video/*" hidden (change)="pick($event, t, 'canvas')" /></label> }
                      @if (t.canvas && !busy().has(t.id + '.canvas')) { <button class="abtn ghost sm" (click)="t.canvas = ''; touch()">Remove</button> }
                      <small>{{ t.canvas || busy().has(t.id + '.canvas') ? note(t.id + '.canvas', t.canvas) : 'No video — the song image shows instead' }}</small></div></div>
                  <div class="g3">
                    <label class="sw"><input type="checkbox" [checked]="!!t.explicit" (change)="t.explicit = c($event); touch()" /><i></i>Explicit</label>
                    <label class="sw"><input type="checkbox" [checked]="!!t.unlocked" (change)="t.unlocked = c($event); touch()" /><i></i>Out before release (single)</label>
                    <label class="sw"><input type="checkbox" [checked]="!!t.featured" (change)="t.featured = c($event); touch()" /><i></i>Featured track</label>
                  </div>
                  <div class="g2">
                    <label>Preview starts at (seconds)<input type="number" min="0" [value]="t.previewStart ?? ''" (input)="t.previewStart = num($event); touch()" placeholder="e.g. 45" /></label>
                    <label>Credits<input [value]="t.credits || ''" (input)="t.credits = v($event); touch()" placeholder="Prod. … · Written by …" /></label>
                  </div>
                  <label>Lyrics <small class="hint">— paste plain lyrics, then sync them to the song</small><textarea rows="8" [value]="t.lyrics || ''" (input)="t.lyrics = v($event); touch()"></textarea></label>
                  <div class="lsync">
                    @if (lsync().get(t.id); as st) {
                      <div class="lsync-prog"><i [style.width.%]="st.p * 100"></i></div><small>{{ st.m }}</small><button type="button" class="abtn ghost xs" (click)="cancelSync()">Cancel</button>
                    } @else {
                      <span class="lsync-state" [class.on]="isSynced(t.lyrics)">{{ isSynced(t.lyrics) ? '● Synced' : '○ Not synced' }}</span>
                      <button type="button" class="abtn ghost sm" [disabled]="!t.audio || !t.lyrics?.trim()" (click)="autoSync(t)">✨ Auto-sync</button>
                      <button type="button" class="abtn ghost sm" [disabled]="!t.audio || !t.lyrics?.trim()" (click)="openTap(t)">Tap to sync / fix</button>
                      @if (syncNote().get(t.id); as n) { <small class="lsync-note">{{ n }}</small> }
                    }
                  </div>
                </div>
              </details>
            } @empty { <p class="hint">No tracks yet.</p> }
          </section>

          <button class="abtn ghost danger" (click)="delRelease(r)">Delete this release</button>
        }

        @if (log().length) {
          <section class="acard log"><h3>Publishing</h3><ol>@for (l of log(); track $index) { <li [class]="l.c">{{ l.m }}</li> }</ol></section>
        }
      </main>
    </div>
    }

    @if (tap(); as tp) {
      <div class="tap-scrim" (click)="closeTap()"></div>
      <section class="tap" role="dialog" aria-label="Sync lyrics" (keydown)="tapKey($event)" tabindex="-1" #tapBox>
        <header class="tap-h">
          <div><h2>Sync lyrics</h2><small>{{ tp.title || 'Untitled track' }}</small></div>
          <button class="abtn ghost sm" (click)="closeTap()">Cancel</button>
          <button class="abtn red sm" (click)="saveTap()">Save</button>
        </header>
        <audio #tapAudio [src]="src(tp.audio)" preload="auto" (timeupdate)="tapT.set(tapAudio.currentTime)" (play)="tapPlaying.set(true)" (pause)="tapPlaying.set(false)" (loadedmetadata)="tapDur.set(tapAudio.duration)"></audio>
        <div class="tap-player">
          <button class="tap-pp" (click)="tapAudio.paused ? tapAudio.play() : tapAudio.pause()">{{ tapPlaying() ? '❚❚' : '▶' }}</button>
          <span>{{ clock(tapT()) }}</span>
          <input type="range" min="0" [max]="tapDur() || 0" step="0.05" [value]="tapT()" (input)="tapAudio.currentTime = +v($event)" />
          <span>{{ clock(tapDur()) }}</span>
        </div>
        <ol class="tap-lines" #tapList>
          @for (l of tapLines(); track $index) {
            <li [class.cur]="$index === tapCur()" [class.live]="$index === tapLive()" [class.tag]="l.tag" (click)="tapPick($index, tapAudio)">
              <span class="tap-ts">{{ l.t === null ? '––:––' : clock(l.t, true) }}</span><span class="tap-tx">{{ l.text }}</span>
            </li>
          }
        </ol>
        <footer class="tap-f">
          <button class="abtn ghost sm" (click)="tapUndo(tapAudio)" [disabled]="tapCur() === 0">↶ Back</button>
          <button class="abtn ghost sm" (click)="tapNudge(-0.2)">−0.2s</button>
          <button class="tap-btn" (click)="tapStamp(tapAudio)" [disabled]="tapCur() >= tapLines().length">
            {{ tapCur() >= tapLines().length ? 'All lines synced ✓' : 'TAP — this line starts now' }}<small>Space / Enter</small></button>
          <button class="abtn ghost sm" (click)="tapNudge(0.2)">+0.2s</button>
          <button class="abtn ghost sm" (click)="tapRestart(tapAudio)">Restart</button>
        </footer>
        <p class="hint tap-help">Press play, then tap as each highlighted line begins. Click any line to jump there and re-tap from it.</p>
      </section>
    }
  </div>`
})
export class Admin {
  owner = OWNER; repo = REPO; types = TYPES; statuses = STATUSES;
  token = localStorage.getItem('dsadmin_token') || '';
  connected = signal(false); err = signal(''); dirty = signal(false); publishing = signal(false);
  rev = signal(0); sel = signal<string>('settings'); openTrack = signal('');
  busy = signal(new Map<string, string>());
  log = signal<{ m: string; c: string }[]>([]);
  private data: SiteContent = { artist: { name: 'Dawn Sogni', tagline: 'A different frequency' }, releases: [] };
  private pending = new Map<string, File>(); private previews = new Map<string, string>(); private blobs = new Map<string, { path: string; sha: string }>();
  d = computed(() => { this.rev(); return this.data; });
  rel = computed(() => this.d().releases.find((r) => r.id === this.sel()) || null);

  constructor() {
    if (this.token) this.connect();
    addEventListener('beforeunload', (e) => { if (this.dirty()) { e.preventDefault(); (e as any).returnValue = ''; } });
    if (!(window as any).DSMedia) { const s = document.createElement('script'); s.src = 'media.js'; document.head.append(s); }
    if (!(window as any).DSLyricSync) { const s = document.createElement('script'); s.src = 'lyricsync.js'; document.head.append(s); }
  }

  /* ---------- Lyrics sync ---------- */
  lsync = signal(new Map<string, { p: number; m: string }>()); syncNote = signal(new Map<string, string>());
  isSynced = (l?: string) => { const ls = String(l || '').split('\n').filter((x) => x.trim()); return ls.length > 0 && ls.filter((x) => TS.test(x)).length >= ls.length * 0.6; };
  clock = (s: number, cs = false) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${cs ? r.toFixed(2).padStart(5, '0') : String(Math.floor(r)).padStart(2, '0')}`; };
  private setNote(id: string, m: string | null) { const x = new Map(this.syncNote()); m == null ? x.delete(id) : x.set(id, m); this.syncNote.set(x); }
  private async audioUrl(t: Track) {
    const u = this.src(t.audio); if (!u || u.startsWith('blob:')) return u;
    try { if ((await fetch(u, { method: 'HEAD', cache: 'no-store' })).ok) return u; } catch {}
    return `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/${t.audio}`;
  }
  cancelSync() { (window as any).DSLyricSync?.cancel(); }
  async autoSync(t: Track) {
    const L = (window as any).DSLyricSync; if (!L) { alert('Lyric sync is still loading — try again in a moment.'); return; }
    const set = (p: number, m: string) => { const x = new Map(this.lsync()); x.set(t.id, { p, m }); this.lsync.set(x); };
    this.setNote(t.id, null); set(0.01, 'Starting…');
    try {
      const r = await L.auto(await this.audioUrl(t), t.lyrics, set);
      t.lyrics = r.text; this.touch();
      const pct = Math.round((r.matched / r.total) * 100);
      this.setNote(t.id, pct >= 60 ? `Synced — ${pct}% of words heard clearly. Play it in “Tap to sync / fix” to check.`
        : `Synced, but the AI only heard ${pct}% of the words, so some lines are estimated. Check with “Tap to sync / fix”.`);
    } catch (e: any) { if (e?.message === 'Cancelled') { this.setNote(t.id, 'Auto-sync cancelled.'); return; } this.setNote(t.id, 'Auto-sync failed: ' + (e?.message || e) + ' — use “Tap to sync / fix” instead.'); }
    finally { const x = new Map(this.lsync()); x.delete(t.id); this.lsync.set(x); this.rev.update((n) => n + 1); }
  }

  // tap-to-sync editor
  tap = signal<Track | null>(null);
  tapLines = signal<{ t: number | null; text: string; tag: boolean }[]>([]);
  tapCur = signal(0); tapT = signal(0); tapDur = signal(0); tapPlaying = signal(false);
  tapLive = computed(() => { const t = this.tapT(); let k = -1; this.tapLines().forEach((l, i) => { if (l.t !== null && l.t <= t + 0.05) k = i; }); return k; });
  tapBox = viewChild<ElementRef<HTMLElement>>('tapBox'); tapList = viewChild<ElementRef<HTMLElement>>('tapList');
  openTap(t: Track) {
    const lines = String(t.lyrics || '').replace(/\r/g, '').split('\n').filter((x) => x.trim()).map((x) => {
      const m = x.match(TS), text = (m ? x.slice(m[0].length) : x).trim();
      return { t: m ? +m[1] * 60 + +m[2] : null, text, tag: /^\[.*\]$/.test(text) || /^\(.*\)$/.test(text) };
    });
    this.tapLines.set(lines); const first = lines.findIndex((l) => l.t === null);
    this.tapCur.set(first < 0 ? 0 : first); this.tapT.set(0); this.tapDur.set(0); this.tap.set(t);
    setTimeout(() => this.tapBox()?.nativeElement.focus(), 50);
  }
  closeTap() { this.tap.set(null); }
  private tapScroll() { setTimeout(() => this.tapList()?.nativeElement.querySelector('.cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0); }
  private setLine(i: number, t: number | null) { const ls = [...this.tapLines()]; ls[i] = { ...ls[i], t }; this.tapLines.set(ls); }
  tapStamp(a: HTMLAudioElement) {
    const i = this.tapCur(); if (i >= this.tapLines().length) return;
    if (a.paused) a.play();
    this.setLine(i, Math.max(0, a.currentTime - 0.15)); // allow for reaction time
    let n = i + 1; this.tapCur.set(n); this.tapScroll();
  }
  tapUndo(a: HTMLAudioElement) {
    const i = Math.max(0, this.tapCur() - 1); this.setLine(i, null); this.tapCur.set(i);
    const prev = this.tapLines().slice(0, i).reverse().find((l) => l.t !== null); a.currentTime = Math.max(0, (prev?.t ?? 0) - 0.5); this.tapScroll();
  }
  tapNudge(d: number) { const i = Math.max(0, this.tapCur() - 1), l = this.tapLines()[i]; if (l?.t != null) this.setLine(i, Math.max(0, +(l.t + d).toFixed(2))); }
  tapPick(i: number, a: HTMLAudioElement) {
    this.tapCur.set(i); const l = this.tapLines()[i], prev = this.tapLines().slice(0, i).reverse().find((x) => x.t !== null);
    a.currentTime = Math.max(0, (l.t ?? prev?.t ?? 0) - 1); this.tapScroll();
  }
  tapRestart(a: HTMLAudioElement) {
    if (!confirm('Clear all timings and start again?')) return;
    this.tapLines.set(this.tapLines().map((l) => ({ ...l, t: null }))); this.tapCur.set(0); a.currentTime = 0; this.tapScroll();
  }
  tapKey(e: KeyboardEvent) {
    const a = this.tapBox()?.nativeElement.querySelector('audio') as HTMLAudioElement; if (!a) return;
    if ((e.target as HTMLElement).tagName === 'INPUT' && e.key !== ' ' && e.key !== 'Enter') return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.tapStamp(a); }
    else if (e.key === 'Backspace') { e.preventDefault(); this.tapUndo(a); }
    else if (e.key === 'Escape') this.closeTap();
  }
  saveTap() {
    const t = this.tap(); if (!t) return;
    const ls = this.tapLines().map((l) => ({ ...l }));
    if (!ls.some((l) => l.t !== null)) { alert('Tap at least a few lines first.'); return; }
    // fill untapped lines between their neighbours
    ls.forEach((l, i) => {
      if (l.t !== null) return;
      let a = i - 1; while (a >= 0 && ls[a].t === null) a--;
      let b = i + 1; while (b < ls.length && ls[b].t === null) b++;
      const ta = a >= 0 ? ls[a].t! : 0, tb = b < ls.length ? ls[b].t! : Math.max(ta + 3, this.tapDur() || ta + 3);
      l.t = ta + ((tb - ta) * (i - a)) / (b - a);
    });
    let last = -1; ls.forEach((l) => { if (l.t! <= last) l.t = last + 0.1; last = l.t!; });
    const st = (s: number) => { const m = Math.floor(s / 60), r = s - m * 60; return `[${String(m).padStart(2, '0')}:${r.toFixed(2).padStart(5, '0')}]`; };
    t.lyrics = ls.map((l) => `${st(l.t!)} ${l.text}`).join('\n');
    this.setNote(t.id, 'Synced by hand ✓'); this.touch(); this.tap.set(null);
  }

  v = (e: Event) => (e.target as HTMLInputElement).value;
  c = (e: Event) => (e.target as HTMLInputElement).checked;
  num = (e: Event) => { const x = (e.target as HTMLInputElement).value; return x === '' ? undefined : Math.max(0, +x); };
  touch() { this.dirty.set(true); this.rev.update((n) => n + 1); }
  fmt = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '–:––');
  statusLabel = (s: string) => ({ teaser: 'Teaser', announced: 'Announced', upcoming: 'Upcoming', released: 'Released' } as any)[s] || s;
  src = (v?: string) => (!v ? '' : v.startsWith('pending:') ? this.previews.get(v.slice(8)) || '' : v);
  note(key: string, v?: string) {
    if (this.busy().has(key)) return this.busy().get(key)!;
    if (v?.startsWith('pending:')) return `${this.pending.get(v.slice(8))?.name} — uploads when you publish`;
    return v ? '' : 'No file';
  }

  /* ---------- GitHub ---------- */
  private async gh(path: string, opts: RequestInit = {}) {
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${path}`, { ...opts, headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) { const e: any = new Error(body?.message || res.statusText); e.status = res.status; throw e; }
    return body;
  }
  async connect(e?: Event) {
    if (e) { e.preventDefault(); this.token = ((e.target as HTMLFormElement).elements.namedItem('tok') as HTMLInputElement).value.trim(); }
    if (!this.token) return;
    this.err.set('');
    try {
      const repo = await this.gh('');
      if (repo.permissions && !repo.permissions.push) { this.err.set("This token can't write to the repository."); return; }
      localStorage.setItem('dsadmin_token', this.token);
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/contents/content.json?ref=${BRANCH}&t=${Date.now()}`,
        { headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      if (res.ok) this.data = migrate(await res.json());
      else if (res.status !== 404) throw new Error('Could not read content.json (' + res.status + ')');
      this.connected.set(true); this.rev.update((n) => n + 1);
      if (this.data.releases[0]) this.sel.set(this.data.releases[0].id);
    } catch (er: any) { this.err.set(er.status === 401 ? 'Token rejected — check it and try again.' : 'Error: ' + er.message); }
  }
  copied = signal(false);
  cmsvc = inject(CommentsService); ago = ago;
  cms = signal<SongComment[] | null>(null); cmErr = signal('');
  ckey = signal(localStorage.getItem('dsadmin_ckey') || ''); keyOk = signal(false);
  openComments() { this.sel.set('comments'); if (this.d().commentsUrl) this.loadComments(); }
  async loadComments() {
    this.cms.set(null); this.cmErr.set('');
    try { this.cms.set(await this.cmsvc.all(this.d().commentsUrl!)); } catch { this.cmErr.set('Could not reach the comments link.'); this.cms.set([]); }
  }
  async saveKey() {
    this.cmErr.set('');
    try {
      const j = await this.cmsvc.adminPost(this.d().commentsUrl!, { action: 'check', key: this.ckey() });
      if (!j.ok) { this.cmErr.set('That key doesn\'t match ADMIN_KEY in the script.'); return; }
      localStorage.setItem('dsadmin_ckey', this.ckey()); this.keyOk.set(true); setTimeout(() => this.keyOk.set(false), 2000);
    } catch { this.cmErr.set('Could not reach the comments link.'); }
  }
  async delComment(x: SongComment) {
    if (!this.ckey()) { this.cmErr.set('Enter and save your admin key first.'); return; }
    if (!confirm(`Delete this comment by ${x.name}?`)) return;
    try {
      const j = await this.cmsvc.adminPost(this.d().commentsUrl!, { action: 'delete', id: x.id, key: this.ckey() });
      if (!j.ok) { this.cmErr.set(j.error || 'Delete failed'); return; }
      this.cms.set((this.cms() || []).filter((c) => c.id !== x.id));
    } catch { this.cmErr.set('Delete failed — try again.'); }
  }
  trackName(id: string) { for (const r of this.d().releases) for (const t of r.tracks) if (t.id === id) return t.title || r.title; return id; }
  async copyToken() {
    try { await navigator.clipboard.writeText(this.token); }
    catch { const t = document.createElement('textarea'); t.value = this.token; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    this.copied.set(true); setTimeout(() => this.copied.set(false), 2000);
  }
  forget() { localStorage.removeItem('dsadmin_token'); location.reload(); }

  /* ---------- Releases & tracks ---------- */
  newRelease() {
    const r: Release = { id: uid('rel'), title: '', type: 'Single', status: 'announced', published: false, releaseDate: '', description: '', cover: '', teaserArt: '', credits: [], tracks: [] };
    this.data.releases.unshift(r); this.sel.set(r.id); this.touch();
  }
  delRelease(r: Release) { if (!confirm(`Delete “${r.title || 'this release'}” and all its tracks?`)) return; this.data.releases = this.data.releases.filter((x) => x !== r); this.sel.set('settings'); this.touch(); }
  setFeatured(r: Release, on: boolean) { this.data.releases.forEach((x) => (x.featured = false)); r.featured = on; this.touch(); }
  async setCode(r: Release, code: string) { if (!code.trim()) return; r.accessHash = await sha256(code.trim().toLowerCase()); this.touch(); }
  addTrack(r: Release) { const t: Track = { id: uid('trk'), title: '', audio: '', lyrics: '' }; r.tracks.push(t); this.openTrack.set(t.id); this.touch(); }
  delTrack(r: Release, i: number, e: Event) { e.preventDefault(); if (confirm('Delete this track?')) { r.tracks.splice(i, 1); this.touch(); } }
  move(r: Release, i: number, dlt: number, e: Event) { e.preventDefault(); const j = i + dlt; if (j < 0 || j >= r.tracks.length) return; [r.tracks[i], r.tracks[j]] = [r.tracks[j], r.tracks[i]]; this.touch(); }
  onToggle(e: Event, id: string) { if ((e.target as HTMLDetailsElement).open) this.openTrack.set(id); }

  /* ---------- Files: optimise, then hold until publish ---------- */
  private setBusy(key: string, text: string | null) { const m = new Map(this.busy()); text == null ? m.delete(key) : m.set(key, text); this.busy.set(m); }
  async pick(e: Event, obj: any, field: string) {
    const input = e.target as HTMLInputElement, f = input.files?.[0]; input.value = ''; if (!f) return;
    const key = `${obj.id}.${field}`;
    try {
      let out: File;
      if (field === 'audio') {
        const M = (window as any).DSMedia;
        const prog = (p: number, l?: string) => this.setBusy(key, `${l || 'Processing'}… ${Math.round(p * 100)}%`);
        this.setBusy(key, 'Optimising audio…');
        out = !M ? f : M.isVideo(f) ? await M.extractAudio(f, prog) : await M.audio(f, prog);
        obj.duration = Math.round(await audioDuration(out));
        if (!obj.title) obj.title = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      } else if (field === 'canvas') {
        const M = (window as any).DSMedia;
        this.setBusy(key, 'Optimising video…');
        out = M ? await M.video(f, (p: number, l?: string) => this.setBusy(key, `${l || 'Processing'}… ${Math.round(p * 100)}%`)) : f;
      } else {
        this.setBusy(key, 'Optimising image…');
        out = (window as any).DSMedia ? await (window as any).DSMedia.image(f) : f;
      }
      if (out.size > MAXB) throw new Error(`This file is ${(out.size / 1048576).toFixed(0)} MB even after compressing — the limit is 45 MB.`);
      const id = Math.random().toString(36).slice(2, 10);
      this.pending.set(id, out); this.previews.set(id, URL.createObjectURL(out));
      obj[field] = 'pending:' + id; this.touch();
      if (field === 'audio' && obj.lyrics?.trim() && !this.isSynced(obj.lyrics) && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) setTimeout(() => this.autoSync(obj), 0);
    } catch (er: any) { alert(er.message || String(er)); }
    finally { this.setBusy(key, null); this.rev.update((n) => n + 1); }
  }

  /* ---------- Publish: all files + content.json in ONE commit ---------- */
  private addLog(m: string, c = '') { this.log.set([...this.log(), { m, c }]); }
  private async blob(content: string, label: string) {
    let last: any;
    for (let a = 1; a <= 3; a++) {
      try { return (await this.gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content, encoding: 'base64' }) })).sha as string; }
      catch (e: any) { last = e; if (e.status && e.status < 500 && e.status !== 408 && e.status !== 429) break; this.addLog(`${label}: retrying…`); await new Promise((r) => setTimeout(r, 1500 * a)); }
    }
    throw last;
  }
  async publish() {
    this.publishing.set(true); this.log.set([]);
    try {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14), tree: any[] = [];
      const refs: [any, string][] = [];
      for (const r of this.data.releases) { refs.push([r, 'cover'], [r, 'teaserArt']); r.tracks.forEach((t) => refs.push([t, 'audio'], [t, 'cover'], [t, 'canvas'])); }
      for (const [o, k] of refs) {
        const v: string = o[k] || ''; if (!v.startsWith('pending:')) continue;
        const id = v.slice(8), f = this.pending.get(id)!;
        if (!this.blobs.has(id)) {
          this.addLog(`Uploading ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
          const sha = await this.blob(await fileB64(f), f.name);
          this.blobs.set(id, { path: `media/${stamp}-${slug(f.name)}.${ext(f.name)}`, sha });
          this.addLog(`Uploaded ${f.name}`, 'ok');
        }
        tree.push({ path: this.blobs.get(id)!.path, mode: '100644', type: 'blob', sha: this.blobs.get(id)!.sha });
      }
      const out: SiteContent = JSON.parse(JSON.stringify(this.data));
      const fix = (v?: string) => (v?.startsWith('pending:') ? this.blobs.get(v.slice(8))?.path || '' : v || '');
      out.releases.forEach((r) => { r.cover = fix(r.cover); r.teaserArt = fix(r.teaserArt); r.tracks.forEach((t) => { t.audio = fix(t.audio); t.cover = fix(t.cover) || undefined; t.canvas = fix(t.canvas) || undefined; }); });
      tree.push({ path: 'content.json', mode: '100644', type: 'blob', sha: await this.blob(b64utf8(JSON.stringify(out, null, 2) + '\n'), 'content.json') });
      // link-preview pages (s/*.html) so shared album/song links show the right cover and title
      for (const pg of buildSharePages(out, `https://${OWNER}.github.io/${REPO}/`)) tree.push({ path: pg.path, mode: '100644', type: 'blob', content: pg.html });
      const ref =await this.gh(`/git/ref/heads/${BRANCH}`), head = await this.gh(`/git/commits/${ref.object.sha}`);
      const t = await this.gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree }) });
      const cm = await this.gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Update releases', tree: t.sha, parents: [ref.object.sha] }) });
      await this.gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha }) });
      this.data = out; this.pending.clear(); this.blobs.clear(); this.dirty.set(false); this.rev.update((n) => n + 1);
      this.addLog('Published — live now. Refresh the site to see it.', 'done');
    } catch (e: any) { this.addLog('Failed: ' + e.message + ' — press Publish again; finished uploads won’t repeat.', 'err'); }
    finally { this.publishing.set(false); }
  }
}

function migrate(c: any): SiteContent {
  const out: SiteContent = { artist: { name: 'Dawn Sogni', tagline: 'A different frequency', ...(c.artist || {}) }, shopUrl: c.shopUrl || c.brand?.shopUrl || '', instagram: c.instagram || c.brand?.instagram || '', commentsUrl: c.commentsUrl || '', releases: c.releases || [] };
  if (!c.releases && Array.isArray(c.songs)) out.releases = c.songs.filter((s: any) => s.audio && s.title).map((s: any) => ({
    id: s.id, title: s.title, type: 'Single', status: 'released', published: true, releaseDate: (s.date || s.releaseDate || '') ? (s.date || s.releaseDate) + 'T00:00' : '',
    cover: s.cover || '', teaserArt: '', description: '', credits: [], tracks: [{ id: s.id + '-t', title: s.title, audio: s.audio, lyrics: s.lyrics || '' }]
  }));
  out.releases.forEach((r) => { r.credits ||= []; r.tracks ||= []; });
  return out;
}
function audioDuration(f: File): Promise<number> {
  return new Promise((ok) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => ok(a.duration || 0); a.onerror = () => ok(0); a.src = URL.createObjectURL(f); });
}
const b64utf8 = (str: string) => { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as any); return btoa(s); };
const fileB64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(f); });
const slug = (s: string) => s.toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';
const ext = (s: string) => (s.match(/\.([a-z0-9]+)$/i) || [, 'bin'])[1]!.toLowerCase();
