import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ContentService, rawUrl } from '../core/content.service';
import { LibraryService } from '../core/library.service';
import { PlayerService } from '../core/player.service';
import { UiService, fmt, parseLyrics } from '../core/ui.service';
import { Art, Ico } from './shared';
import { Comments } from './comments';
import { renderLyricCard } from './lyric-card';
import { CommentsService } from '../core/comments.service';

/* ---------------- Full-screen player ---------------- */
@Component({
  selector: 'ds-player-full', standalone: true, imports: [Art, Ico, Comments],
  template: `
  @if (c(); as c) {
  <div class="fp" [class.open]="p.open()" [class.playing]="p.playing()" [class.has-video]="!!canvasSrc()" [class.wide]="wide()" role="dialog" aria-label="Now playing">
    <div class="fp-bg"><ds-art [src]="content.art(c.t, c.r)" />
      <!-- the song's video fills the whole player (like Spotify's Canvas); the cover card is hidden while it shows -->
      @if (canvasSrc(); as v) { <video class="fp-video" [src]="v" [muted]="true" loop autoplay playsinline disablepictureinpicture aria-hidden="true" (error)="canvasErr($event)"></video> }
    </div>
    <header class="fp-top">
      <button class="icon-btn" (click)="p.open.set(false)" aria-label="Close player"><ds-ico name="down" /></button>
      <div class="fp-from"><small>Playing from {{ c.r.type }}</small><b (click)="goAlbum()">{{ c.r.displayTitle }}</b></div>
      <button class="icon-btn" (click)="ui.openMenu(c.t.id, $event)" aria-label="More"><ds-ico name="more" /></button>
    </header>

    <div class="fp-body">
      <div class="fp-main">
        <div class="fp-art"><ds-art [src]="content.art(c.t, c.r)" [alt]="content.title(c.t, c.r)" />
          <!-- wide screens: the whole (tall) video as a card here; the background copy is blurred -->
          @if (wide() && canvasSrc(); as v) { <video class="fp-art-video" [src]="v" [muted]="true" loop autoplay playsinline disablepictureinpicture aria-hidden="true" (error)="canvasErr($event)"></video> }
        </div>
        <div class="fp-title">
          <div><h2>{{ content.title(c.t, c.r) }}@if (c.t.explicit) { <span class="exp">E</span> }</h2><p>{{ content.raw().artist.name }}@if (p.isPreview()) { <span class="pv">30s preview</span> }</p></div>
          <button class="icon-btn lg like" [class.on]="lib.isLiked(c.t.id)" (click)="like()" aria-label="Like"><ds-ico [name]="lib.isLiked(c.t.id) ? 'heart' : 'heartO'" /></button>
        </div>
        <div class="wave" [class.dragging]="sc.drag() !== null" tabindex="0" role="slider" aria-label="Seek"
             [attr.aria-valuemin]="0" [attr.aria-valuemax]="p.length()" [attr.aria-valuenow]="sc.time()" [attr.aria-valuetext]="fmt(sc.time())"
             (pointerdown)="sc.down($event)" (pointermove)="sc.move($event)" (pointerup)="sc.up($event)" (pointercancel)="sc.cancel()" (keydown)="sc.key($event)">
          @for (h of p.peaks(); track $index) { <i [class.on]="$index / p.peaks().length < sc.frac()" [style.--h]="h"></i> }
          <span class="wave-head" [style.left.%]="sc.frac() * 100"><em>{{ fmt(sc.time()) }}</em></span>
        </div>
        <div class="fp-times"><span>{{ fmt(sc.time()) }}</span><span>-{{ fmt(p.length() - sc.time()) }}</span></div>
        <div class="fp-ctrl">
          <button class="icon-btn" [class.on]="p.shuffle()" (click)="p.shuffle.set(!p.shuffle())" aria-label="Shuffle"><ds-ico name="shuffle" /></button>
          <button class="icon-btn lg" (click)="p.prev()" aria-label="Previous"><ds-ico name="prev" /></button>
          <button class="play-xl" (click)="p.toggle()" aria-label="Play or pause"><ds-ico [name]="p.playing() ? 'pause' : 'play'" /></button>
          <button class="icon-btn lg" (click)="p.next()" aria-label="Next"><ds-ico name="next" /></button>
          <button class="icon-btn rep" [class.on]="p.repeat() !== 'off'" (click)="p.cycleRepeat()" aria-label="Repeat"><ds-ico name="repeat" />@if (p.repeat() === 'one') { <sup>1</sup> }</button>
        </div>
        <div class="fp-tabs">
          <button [class.on]="tab() === 'lyrics'" (click)="tab.set('lyrics')"><ds-ico name="lyrics" />Lyrics</button>
          <button [class.on]="tab() === 'queue'" (click)="tab.set('queue')"><ds-ico name="queue" />Queue</button>
          @if (cm.enabled() && c.r.stage !== 'teaser') { <button [class.on]="tab() === 'comments'" (click)="tab.set('comments')"><ds-ico name="chat" />Comments</button> }
        </div>
      </div>

      <aside class="fp-side" [class.lyr-c]="tab() === 'lyrics' && hasLyrics() && !lyrOpen()">
        @if (tab() === 'lyrics') {
          <div class="lyrics-box" #lyr [class.collapsed]="hasLyrics() && !lyrOpen()">
            @if (hasLyrics()) {
              <div [class.synced]="lyrics().synced">
                @for (l of lyrics().lines; track $index) {
                  @if (l.gap) { <div class="ly-gap"></div> }
                  @else { <p class="ly" [class.tag]="l.tag" [class.on]="$index === line()" [class.past]="lyrics().synced && $index < line()"
                            [class.pickable]="picking() && !l.tag" [class.picked]="picked().includes($index)" (click)="lineTap($index, l)">{{ l.text }}</p> }
                }
              </div>
            } @else { <p class="muted">No lyrics for this track yet.</p> }
          </div>
          @if (hasLyrics()) {
            @if (picking()) {
              <div class="ly-pickbar">
                <span>{{ picked().length ? picked().length + ' of 4 lines' : 'Tap up to 4 lines' }}</span>
                <button class="btn ghost sm" (click)="cancelPick()">Cancel</button>
                <button class="btn red sm" [disabled]="!picked().length || making()" (click)="makeCard()">{{ making() ? 'Creating…' : 'Create card' }}</button>
              </div>
            } @else {
              <div class="ly-actions">
                <button class="ly-more" (click)="lyrOpen.set(!lyrOpen())" [attr.aria-expanded]="lyrOpen()">{{ lyrOpen() ? 'Show less' : 'Show more' }}</button>
                <button class="ly-more" [disabled]="making()" (click)="quickCard()"><ds-ico name="share" />{{ making() ? 'Creating…' : 'Share a lyric' }}</button>
              </div>
            }
          }
        } @else if (tab() === 'comments' && cm.enabled()) {
          <div class="fp-cm"><ds-comments [track]="c.t.id" /></div>
        } @else {
          <div class="queue">
            <h4>Now playing</h4>
            <div class="q-row on"><ds-art [src]="content.art(c.t, c.r)" /><div><b>{{ content.title(c.t, c.r) }}</b><small>{{ c.r.displayTitle }}</small></div></div>
            @if (upNext().length) { <h4>Up next</h4> }
            @for (q of upNext(); track q.i) {
              <div class="q-row">
                <ds-art [src]="content.art(q.x.t, q.x.r)" /><div (click)="p.jump(q.i)"><b>{{ content.title(q.x.t, q.x.r) }}</b><small>{{ q.x.r.displayTitle }}</small></div>
                <button class="icon-btn sm" (click)="p.move(q.i, -1)" aria-label="Move up">↑</button>
                <button class="icon-btn sm" (click)="p.move(q.i, 1)" aria-label="Move down">↓</button>
                <button class="icon-btn sm" (click)="p.removeAt(q.i)" aria-label="Remove"><ds-ico name="close" /></button>
              </div>
            } @empty { <p class="muted">Nothing queued. Use ⋯ → “Add to queue” on any track.</p> }
          </div>
        }
      </aside>
    </div>
    @if (card(); as k) {
      <div class="lc-scrim" (click)="closeCard()"></div>
      <div class="lc-sheet" role="dialog" aria-label="Lyric card">
        <img [src]="k.url" alt="Lyric card" />
        <div class="lc-btns">
          <button class="btn red" (click)="shareCard()"><ds-ico name="share" />Share</button>
          <a class="btn ghost" [href]="k.url" [download]="k.name">Save image</a>
          <button class="btn ghost" (click)="changeLines()">Change lines</button>
          <button class="btn ghost" (click)="closeCard()">Close</button>
        </div>
      </div>
    }
  </div>
  }`
})
export class PlayerFull {
  p = inject(PlayerService); content = inject(ContentService); lib = inject(LibraryService); ui = inject(UiService); router = inject(Router);
  c = this.p.current; fmt = fmt;
  tab = signal<'lyrics' | 'queue' | 'comments'>('lyrics'); cm = inject(CommentsService);
  lyr = viewChild<ElementRef<HTMLElement>>('lyr');
  lyrics = computed(() => parseLyrics(this.c()?.t.lyrics));
  line = computed(() => {
    const L = this.lyrics(); if (!L.synced) return -1;
    const t = this.p.time() + 0.15; let idx = -1; L.lines.forEach((l, i) => { if (l.t !== null && l.t <= t) idx = i; }); return idx;
  });
  upNext = computed(() => this.p.queue().map((id, i) => ({ i, x: this.content.track(id) })).filter((q) => q.i > this.p.index() && q.x) as any[]);
  /** The song's looping video, only while the full-screen player is open (saves data). */
  canvasSrc = computed(() => { const c = this.c(); return c && this.p.open() && c.t.canvas && c.r.stage !== 'teaser' && this.lib.prefs().canvas !== false && !this.videoFailed().has(c.t.canvas) ? c.t.canvas : ''; });
  /** Wide (two-column) player: tall videos show whole in a card instead of cropped to fill the window. */
  wide = signal(matchMedia('(min-width: 1001px)').matches);
  private wideMq = matchMedia('(min-width: 1001px)').addEventListener('change', (e) => this.wide.set(e.matches));
  /** Videos that couldn't load: fall back to the cover for them. */
  videoFailed = signal(new Set<string>());
  canvasErr(e: Event) {
    const v = e.target as HTMLVideoElement, alt = !v.dataset['raw'] && rawUrl(v.src);
    if (alt) { v.dataset['raw'] = '1'; v.src = alt; return; }
    const c = this.c(); if (c?.t.canvas) this.videoFailed.set(new Set([...this.videoFailed(), c.t.canvas]));
  }
  hasLyrics = computed(() => !!this.lyrics().lines.length && this.c()?.r.stage !== 'teaser');
  lyrOpen = signal(false);
  private lastScroll = 0; private viewKey = '';

  constructor() {
    // Keep the line being sung in the middle of the lyrics. Jump straight to it when the player opens,
    // the track changes or the lyrics are expanded/collapsed; glide to it as the song moves on.
    effect(() => {
      const i = this.line(), box = this.lyr()?.nativeElement, open = this.p.open();
      const key = [open, this.c()?.t.id, this.lyrOpen(), !!box].join('|');
      const fresh = key !== this.viewKey; this.viewKey = key;
      if (!box || !open || this.picking()) return;
      if (i < 0) { if (fresh) box.scrollTop = 0; return; }
      if (!fresh && Date.now() - this.lastScroll < 2500) return;
      // Wait a frame so a just-rendered or just-resized box has its final layout.
      requestAnimationFrame(() => this.centerLine(box, fresh));
    });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.p.open.set(false); });
    document.addEventListener('wheel', (e) => { if ((e.target as HTMLElement).closest?.('.lyrics-box')) this.lastScroll = Date.now(); }, { passive: true });
    document.addEventListener('touchmove', (e) => { if ((e.target as HTMLElement).closest?.('.lyrics-box')) this.lastScroll = Date.now(); }, { passive: true });
    effect(() => document.body.classList.toggle('fp-open', this.p.open()));
    // Swipe down (from the top) to close the player, instead of the browser's pull-to-refresh.
    document.addEventListener('touchstart', (e) => this.pullStart(e), { passive: true });
    document.addEventListener('touchmove', (e) => this.pullMove(e), { passive: false });
    document.addEventListener('touchend', () => this.pullEnd(), { passive: true });
    document.addEventListener('touchcancel', () => this.pullEnd(true), { passive: true });
  }
  private pull: { fp: HTMLElement; x0: number; y0: number; t0: number; dy: number; on: boolean } | null = null;
  private pullStart(e: TouchEvent) {
    this.pull = null;
    const t = e.target as HTMLElement | null, fp = t?.closest?.('.fp') as HTMLElement | null;
    if (!fp || !this.p.open() || e.touches.length > 1) return;
    if (t!.closest('.wave, .bar, input, textarea, select, [contenteditable]')) return;
    // Only when everything under the finger is scrolled to the top; otherwise a swipe down just scrolls up.
    for (let n: HTMLElement | null = t; n && n !== fp; n = n.parentElement) if (n.scrollTop > 0) return;
    this.pull = { fp, x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: Date.now(), dy: 0, on: false };
  }
  private pullMove(e: TouchEvent) {
    const d = this.pull; if (!d) return;
    const dy = e.touches[0].clientY - d.y0, dx = e.touches[0].clientX - d.x0;
    if (!d.on) {
      if (dy < 0 || Math.abs(dx) > Math.abs(dy)) { if (Math.abs(dy) > 6 || Math.abs(dx) > 6) this.pull = null; return; }
      e.preventDefault(); // stops pull-to-refresh before it starts
      if (dy < 8) return;
      d.on = true; d.fp.style.transition = 'none';
    }
    e.preventDefault();
    d.dy = Math.max(0, dy);
    d.fp.style.transform = `translateY(${d.dy}px)`;
  }
  private pullEnd(cancel = false) {
    const d = this.pull; this.pull = null; if (!d?.on) return;
    d.fp.style.transition = ''; d.fp.style.transform = '';
    const speed = d.dy / Math.max(1, Date.now() - d.t0); // px per ms
    if (!cancel && (d.dy > 120 || (d.dy > 40 && speed > 0.6))) this.p.open.set(false);
  }
  /** Scroll the active line to the centre of whatever actually scrolls: the lyrics box itself, or (expanded, on phones) the whole player. */
  private centerLine(box: HTMLElement, instant: boolean) {
    const el = box.querySelector('.ly.on') as HTMLElement | null; if (!el) return;
    const inner = box.scrollHeight > box.clientHeight + 1;
    const sc = inner ? box : box.closest('.fp-body') as HTMLElement | null; if (!sc) return;
    const sr = sc.getBoundingClientRect(), er = el.getBoundingClientRect();
    // When the whole player scrolls, only follow along if the lyrics are what's on screen.
    if (!inner && !instant) { const prev = el.previousElementSibling?.getBoundingClientRect() ?? er; if (prev.bottom < sr.top || prev.top > sr.bottom) return; }
    const top = sc.scrollTop + (er.top - sr.top) - sc.clientHeight / 2 + er.height / 2;
    sc.scrollTo({ top: Math.max(0, top), behavior: instant ? 'instant' : 'smooth' });
  }
  sc = new Scrubber(this.p);
  jump(t: number) { if (!this.p.isPreview()) this.p.audio.currentTime = t; }

  /* ---- Share a lyric as a story card ---- */
  picking = signal(false); picked = signal<number[]>([]); making = signal(false);
  card = signal<{ url: string; blob: Blob; name: string } | null>(null);
  lineTap(i: number, l: { t: number | null; tag: boolean }) {
    if (!this.picking()) { if (l.t !== null) this.jump(l.t); return; }
    if (l.tag) return;
    const s = this.picked();
    if (s.includes(i)) this.picked.set(s.filter((x) => x !== i));
    else if (s.length < 4) this.picked.set([...s, i].sort((a, b) => a - b));
    else this.ui.toast('Up to 4 lines');
  }
  startPick() { this.picked.set(this.line() >= 0 && !this.lyrics().lines[this.line()]?.tag ? [this.line()] : []); this.picking.set(true); this.lyrOpen.set(true); }
  /** Share a lyric: straight to a card with the line playing now and the next one. */
  quickCard() {
    const L = this.lyrics().lines, ok = (i: number) => !!L[i] && !L[i].tag && !L[i].gap && !!L[i].text.trim();
    let i = this.line(); if (!ok(i)) i = L.findIndex((_, k) => ok(k)); if (i < 0) return;
    const pick = [i]; for (let k = i + 1; k < L.length && pick.length < 2; k++) { if (ok(k)) pick.push(k); else if (L[k].tag) break; }
    this.picked.set(pick); this.makeCard();
  }
  /** From the card: pick different lines (keeps the current ones selected). */
  changeLines() { const keep = this.picked(); this.closeCard(); this.startPick(); if (keep.length) this.picked.set(keep); }
  cancelPick() { this.picking.set(false); this.picked.set([]); }
  async makeCard() {
    const c = this.c(); if (!c) return;
    this.making.set(true);
    try {
      const L = this.lyrics().lines, title = this.content.title(c.t, c.r);
      const blob = await renderLyricCard({ lines: this.picked().map((i) => L[i].text), title, artist: this.content.raw().artist.name || 'Dawn Sogni',
        art: this.content.art(c.t, c.r), link: (location.host + location.pathname).replace(/\/$/, '') });
      this.card.set({ blob, url: URL.createObjectURL(blob), name: `${title.replace(/[^\w]+/g, '-').toLowerCase()}-lyric.jpg` });
      this.cancelPick();
    } catch { this.ui.toast("Couldn't create the card"); }
    finally { this.making.set(false); }
  }
  async shareCard() {
    const k = this.card(); if (!k) return;
    const file = new File([k.blob], k.name, { type: 'image/jpeg' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: this.c() ? this.content.title(this.c()!.t, this.c()!.r) : 'Dawn Sogni' }); return; }
    } catch (e: any) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = k.url; a.download = k.name; a.click(); this.ui.toast('Image saved');
  }
  closeCard() { const k = this.card(); if (k) URL.revokeObjectURL(k.url); this.card.set(null); }
  like() { const id = this.c()!.t.id; this.ui.toast(this.lib.toggle('liked', id) ? 'Added to Liked tracks' : 'Removed from Liked tracks'); }
  goAlbum() { this.p.open.set(false); this.router.navigate(['/album', this.c()!.r.id]); }
}

/* ---------------- Mini player ---------------- */
@Component({
  selector: 'ds-player-mini', standalone: true, imports: [Art, Ico],
  template: `
  @if (c(); as c) {
    @if (p.held()) {
      <!-- The tap itself resumes the song (PlayerService listens for the first tap); this only says so. -->
      <button class="resume-pill" (click)="$event.stopPropagation()"><ds-ico name="play" />Tap to keep listening<small>{{ fmt(sc.time()) }}</small></button>
    }
    <div class="mini" (click)="p.open.set(true)">
      <div class="mini-prog"><i [style.width.%]="p.progress() * 100"></i></div>
      <ds-art class="mini-art" [src]="content.art(c.t, c.r)" />
      <div class="mini-t"><b>{{ content.title(c.t, c.r) }}</b><small>{{ content.raw().artist.name }}@if (p.isPreview()) { · preview }</small></div>
      <div class="mini-seek" (click)="$event.stopPropagation()">
        <span>{{ fmt(sc.time()) }}</span>
        <div class="bar" [class.dragging]="sc.drag() !== null" tabindex="0" role="slider" aria-label="Seek" [attr.aria-valuenow]="sc.time()"
             (pointerdown)="sc.down($event)" (pointermove)="sc.move($event)" (pointerup)="sc.up($event)" (pointercancel)="sc.cancel()" (keydown)="sc.key($event)">
          <i [style.width.%]="sc.frac() * 100"></i><b [style.left.%]="sc.frac() * 100"></b></div>
        <span>{{ fmt(p.length()) }}</span>
      </div>
      <div class="mini-ctrl" (click)="$event.stopPropagation()">
        <button class="icon-btn like hide-sm" [class.on]="lib.isLiked(c.t.id)" (click)="like()" aria-label="Like"><ds-ico [name]="lib.isLiked(c.t.id) ? 'heart' : 'heartO'" /></button>
        <button class="icon-btn hide-sm" (click)="p.prev()" aria-label="Previous"><ds-ico name="prev" /></button>
        <button class="mini-play" (click)="p.toggle()" aria-label="Play or pause"><ds-ico [name]="p.playing() ? 'pause' : 'play'" /></button>
        <button class="icon-btn" (click)="p.next()" aria-label="Next"><ds-ico name="next" /></button>
      </div>
    </div>
  }`
})
export class PlayerMini {
  p = inject(PlayerService); content = inject(ContentService); lib = inject(LibraryService); ui = inject(UiService);
  c = this.p.current; fmt = fmt;
  sc = new Scrubber(this.p);
  like() { const id = this.c()!.t.id; this.ui.toast(this.lib.toggle('liked', id) ? 'Added to Liked tracks' : 'Removed from Liked tracks'); }
}

/* ---------------- Track options menu + playlist picker + toast ---------------- */
@Component({
  selector: 'ds-overlays', standalone: true, imports: [Ico],
  template: `
  @if (ui.menu(); as m) {
    <div class="scrim" (click)="ui.menu.set(null)"></div>
    @if (x(); as x) {
      <div class="menu" [style.left.px]="m.x" [style.top.px]="m.y" role="menu">
        <p class="menu-t">{{ content.title(x.t, x.r) }}</p>
        <button (click)="act('next')"><ds-ico name="queue" />Play next</button>
        <button (click)="act('queue')"><ds-ico name="plus" />Add to queue</button>
        <button (click)="act('playlist')"><ds-ico name="lib" />Add to playlist…</button>
        <button (click)="act('like')"><ds-ico [name]="lib.isLiked(x.t.id) ? 'heart' : 'heartO'" />{{ lib.isLiked(x.t.id) ? 'Remove from Liked' : 'Like' }}</button>
        @if (content.isFull(x.t, x.r)) { <button (click)="act('dl')"><ds-ico name="dl" />{{ lib.downloaded().includes(x.t.id) ? 'Remove download' : 'Download' }}</button> }
        <button (click)="act('album')"><ds-ico name="disc" />Go to {{ x.r.type.toLowerCase() }}</button>
        <button (click)="act('share')"><ds-ico name="share" />Share track</button>
      </div>
    }
  }
  @if (ui.picker(); as tid) {
    <div class="scrim dark" (click)="ui.picker.set(null)"></div>
    <div class="sheet" role="dialog" aria-label="Add to playlist">
      <h3>Add to playlist</h3>
      <form (submit)="newPl($event, tid)"><input name="n" placeholder="New playlist" autocomplete="off" /><button class="btn red">Create</button></form>
      @for (pl of lib.playlists(); track pl.id) {
        <button class="sheet-row" (click)="addTo(pl.id, tid)"><b>{{ pl.name }}</b><small>{{ pl.trackIds.length }} tracks</small></button>
      }
    </div>
  }
  @if (ui.toastMsg()) { <div class="toast" role="status">{{ ui.toastMsg() }}</div> }`
})
export class Overlays {
  ui = inject(UiService); content = inject(ContentService); lib = inject(LibraryService); p = inject(PlayerService); router = inject(Router);
  x = computed(() => { const m = this.ui.menu(); return m ? this.content.track(m.trackId) : null; });
  async act(a: string) {
    const x = this.x()!; this.ui.menu.set(null);
    if (a === 'next') { this.p.playNext(x.t.id); this.ui.toast('Plays next'); }
    if (a === 'queue') { this.p.addToQueue(x.t.id); this.ui.toast('Added to queue'); }
    if (a === 'playlist') this.ui.picker.set(x.t.id);
    if (a === 'like') this.ui.toast(this.lib.toggle('liked', x.t.id) ? 'Added to Liked tracks' : 'Removed from Liked tracks');
    if (a === 'album') { this.p.open.set(false); this.router.navigate(['/album', x.r.id]); }
    if (a === 'share') this.ui.share(this.content.title(x.t, x.r), '/track/' + x.t.id);
    if (a === 'dl') {
      if (this.lib.downloaded().includes(x.t.id)) { await this.lib.removeDownload(x.t.id, x.t.audio, [this.content.art(x.t, x.r), x.t.canvas]); this.ui.toast('Download removed'); }
      else { this.ui.toast('Downloading…'); try { await this.lib.download(x.t.id, x.t.audio, [this.content.art(x.t, x.r), x.t.canvas]); this.ui.toast('Downloaded — plays offline'); } catch { this.ui.toast('Download failed'); } }
    }
  }
  addTo(pid: string, tid: string) { this.lib.addToPlaylist(pid, tid); this.ui.picker.set(null); this.ui.toast('Added to playlist'); }
  newPl(e: Event, tid: string) { e.preventDefault(); const i = (e.target as HTMLFormElement).elements.namedItem('n') as HTMLInputElement; this.lib.createPlaylist(i.value, [tid]); this.ui.picker.set(null); this.ui.toast('Playlist created'); }
}


/** Drag-to-seek: preview while dragging, seek on release. */
class Scrubber {
  drag = signal<number | null>(null);
  private el: HTMLElement | null = null;
  constructor(private p: PlayerService) {}
  frac = computed(() => this.drag() ?? this.p.progress());
  time = computed(() => this.frac() * this.p.length());
  private at(e: PointerEvent) { const r = this.el!.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); }
  down(e: PointerEvent) {
    if (e.button > 0 || !this.p.length()) return;
    this.el = e.currentTarget as HTMLElement; this.el.setPointerCapture(e.pointerId);
    e.preventDefault(); this.drag.set(this.at(e));
  }
  move(e: PointerEvent) { if (this.drag() !== null && this.el) this.drag.set(this.at(e)); }
  up(e: PointerEvent) {
    const f = this.drag(); if (f === null) return;
    if (this.el) this.drag.set(this.at(e));
    this.p.seek(this.drag()!); this.drag.set(null); this.el = null;
  }
  cancel() { this.drag.set(null); this.el = null; }
  key(e: KeyboardEvent) {
    const L = this.p.length(); if (!L) return;
    const step = e.shiftKey ? 15 : 5; let t = this.p.pos();
    if (e.key === 'ArrowRight') t += step; else if (e.key === 'ArrowLeft') t -= step;
    else if (e.key === 'Home') t = 0; else if (e.key === 'End') t = L - 1; else return;
    e.preventDefault(); e.stopPropagation(); this.p.seek(Math.min(1, Math.max(0, t / L)));
  }
}
