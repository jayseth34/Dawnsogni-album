import { Component, computed, inject } from '@angular/core';
import { ContentService } from '../core/content.service';
import { LibraryService } from '../core/library.service';
import { PlayerService } from '../core/player.service';
import { UiService } from '../core/ui.service';
import { CloudService } from '../core/cloud.service';
import { Art, Ico, ReleaseCard } from '../shared/shared';
import { GoogleButton } from '../shared/signin';

@Component({
  selector: 'ds-profile', standalone: true, imports: [Art, Ico, ReleaseCard, GoogleButton],
  template: `
  <section class="pf-hero">
    <div class="pf-glow" [style.background-image]="lib.profile().avatar ? 'url(' + lib.profile().avatar + ')' : null"></div>
    <label class="pf-av" title="Change picture">
      @if (lib.profile().avatar) { <img [src]="lib.profile().avatar" alt="" referrerpolicy="no-referrer" /> } @else { <ds-ico name="user" /> }
      <input type="file" accept="image/*" (change)="avatar($event)" hidden />
      <i class="pf-edit" aria-hidden="true"><ds-ico name="edit" /></i>
    </label>
    <div class="pf-id">
      <p class="kicker">Profile</p>
      <input class="prof-name" [value]="lib.profile().name" placeholder="Your name" (change)="setName($any($event.target).value)" aria-label="Your name" />
      <div class="pf-meta">
        <span class="muted">Listening since {{ since() }}</span>
        @if (cloud.user() && cloud.syncError()) { <span class="pf-chip bad"><ds-ico name="cloud" />Not syncing</span> }
        @else if (cloud.user()) { <span class="pf-chip ok"><ds-ico name="check" />Synced with Google</span> }
        @else { <span class="pf-chip"><ds-ico name="phone" />Only on this device</span> }
      </div>
    </div>
  </section>

  @if (!cloud.user()) {
    <section class="pf-sync">
      <div class="pf-sync-ico"><ds-ico name="cloud" /></div>
      <div class="pf-sync-txt">
        <h3>Keep your stats on every device</h3>
        <p>Sign in with Google and your likes, playlists, history and listening time follow you to your phone, laptop and the app.</p>
      </div>
      <ds-gbtn />
    </section>
  }

  <section class="pf-stats">
    <div><ds-ico name="clock" /><b>{{ hours() }}</b><span>listened</span></div>
    <div><ds-ico name="play" /><b>{{ lib.history().length }}</b><span>plays</span></div>
    <div><ds-ico name="disc" /><b>{{ uniqueTracks() }}</b><span>songs heard</span></div>
    <div><ds-ico name="heart" /><b>{{ lib.liked().length }}</b><span>liked</span></div>
  </section>

  @if (top().length) {
    <section class="shelf"><header><h3>Your top tracks</h3></header>
      <ol class="toplist">@for (x of top(); track x.t.id; let i = $index) {
        <li (click)="player.playList(topIds(), x.t.id)"><span class="n">{{ i + 1 }}</span><ds-art [src]="content.art(x.t, x.r)" /><div><b>{{ content.title(x.t, x.r) }}</b><small>{{ x.r.displayTitle }}</small></div><span class="muted">{{ mins(x.sec) }}</span></li>
      }</ol></section>
  }

  @if (favs().length) {
    <section class="shelf"><header><h3>Favourite albums</h3></header>
      <div class="cards">@for (r of favs(); track r.id) { <ds-release-card [r]="r" /> }</div></section>
  }

  <section class="pf-grid">
    <div class="pf-card">
      <h3>Account</h3>
      @if (cloud.user(); as u) {
        <div class="acct">
          @if (u.photo) { <img [src]="u.photo" alt="" referrerpolicy="no-referrer" /> } @else { <span class="acct-ph"><ds-ico name="user" /></span> }
          <span><b>{{ u.name || 'Signed in' }}</b><small>{{ u.email }}</small></span>
          <em class="sync" [class.on]="!cloud.syncing() && !cloud.syncError()" [class.err]="!!cloud.syncError()">{{ cloud.syncing() ? 'Syncing…' : cloud.syncError() ? 'Not syncing' : 'Synced' }}</em>
        </div>
        @if (cloud.syncError()) { <p class="sync-err">{{ cloud.syncError() }}</p> }
        <p class="pf-note">Your likes, playlists, history and stats are saved to your Google account.</p>
        <button class="pf-row" type="button" (click)="cloud.signOut()"><ds-ico name="logout" /><span>Sign out<small>Your library stays on this device too</small></span></button>
      } @else {
        <div class="acct">
          <span class="acct-ph"><ds-ico name="user" /></span>
          <span><b>Not signed in</b><small>Your library is saved only on this device</small></span>
        </div>
        <ds-gbtn />
      }
    </div>

    <div class="pf-card">
      <h3>Preferences</h3>
      <label class="toggle"><span>Autoplay next track<small>Keep playing when a track ends</small></span><input type="checkbox" [checked]="lib.prefs().autoplay" (change)="pref('autoplay', $event)" /><i></i></label>
      <label class="toggle"><span>Song videos<small>Play a song's video full screen in the player</small></span><input type="checkbox" [checked]="lib.prefs().canvas !== false" (change)="pref('canvas', $event)" /><i></i></label>
      <label class="toggle"><span>Reduce motion<small>Fewer animations</small></span><input type="checkbox" [checked]="lib.prefs().reduceMotion" (change)="pref('reduceMotion', $event)" /><i></i></label>
    </div>

    @if (!ui.installed() && (ui.canInstall() || ui.isIOS)) {
      <div class="pf-card">
        <h3>Get the app</h3>
        <div class="install-row">
          <img src="assets/icon-192.png" alt="" />
          <span><b>Dawn Sogni on your home screen</b>
            @if (ui.canInstall()) { <small>Opens full screen like an app. Downloads keep working offline.</small> }
            @else { <small>Tap <b>Share</b> <span class="ios-share" aria-hidden="true">⬆︎</span> in Safari, then <b>Add to Home Screen</b>.</small> }
          </span>
          @if (ui.canInstall()) { <button class="btn red" (click)="ui.install()">Install</button> }
        </div>
      </div>
    }

    <div class="pf-card">
      <h3>Your data</h3>
      <button class="pf-row" type="button" (click)="exportData()"><ds-ico name="down" /><span>Export my data<small>Download a copy of your library</small></span></button>
      <label class="pf-row"><ds-ico name="upload" /><span>Import data<small>Restore from an exported file</small></span><input type="file" accept="application/json" hidden (change)="importData($event)" /></label>
      <button class="pf-row danger" type="button" (click)="reset()"><ds-ico name="trash" /><span>Reset this device<small>Remove your library from this device</small></span></button>
    </div>
  </section>`
})
export class ProfilePage {
  content = inject(ContentService); lib = inject(LibraryService); player = inject(PlayerService); ui = inject(UiService); cloud = inject(CloudService);
  since = computed(() => { const h = this.lib.history(); return h.length ? new Date(h[h.length - 1].at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'today'; });
  hours = computed(() => { const s = Object.values(this.lib.seconds()).reduce((a, b) => a + b, 0); return s >= 3600 ? (s / 3600).toFixed(1) + ' h' : Math.round(s / 60) + ' min'; });
  uniqueTracks = computed(() => new Set(this.lib.history().map((h) => h.trackId)).size);
  top = computed(() => Object.entries(this.lib.seconds()).sort((a, b) => b[1] - a[1]).map(([id, sec]) => ({ ...this.content.track(id)!, sec })).filter((x) => x.t).slice(0, 5));
  topIds = computed(() => this.top().map((x) => x.t.id));
  favs = computed(() => this.lib.saved().map((id) => this.content.release(id)).filter((r) => !!r) as any[]);
  mins = (s: number) => (s >= 60 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s');

  setName(name: string) { this.lib.profile.set({ ...this.lib.profile(), name: name.trim() }); this.ui.toast('Saved'); }
  pref(k: 'autoplay' | 'reduceMotion' | 'canvas', e: Event) { this.lib.prefs.set({ ...this.lib.prefs(), [k]: (e.target as HTMLInputElement).checked }); }
  avatar(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    const img = new Image(); img.onload = () => {
      const c = document.createElement('canvas'), s = 240, k = Math.max(s / img.width, s / img.height); c.width = c.height = s;
      c.getContext('2d')!.drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k);
      this.lib.profile.set({ ...this.lib.profile(), avatar: c.toDataURL('image/jpeg', 0.85) }); this.ui.toast('Picture updated');
    }; img.src = URL.createObjectURL(f);
  }
  exportData() {
    const data: Record<string, any> = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith('ds_')) data[k] = localStorage.getItem(k); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })); a.download = 'dawn-sogni-library.json'; a.click();
  }
  async importData(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); Object.entries(d).forEach(([k, v]) => k.startsWith('ds_') && localStorage.setItem(k, String(v))); location.reload(); } catch { this.ui.toast('That file could not be read'); }
  }
  reset() { if (confirm('Remove your profile, likes, playlists and history from this device?')) { Object.keys(localStorage).filter((k) => k.startsWith('ds_')).forEach((k) => localStorage.removeItem(k)); location.reload(); } }
}
