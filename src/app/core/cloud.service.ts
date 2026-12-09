import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { LibraryService } from './library.service';
import { HistoryItem, Playlist } from './models';
import { UiService } from './ui.service';

/** Public web settings of the "dawn-sogni-album" Firebase project (safe to ship; access is guarded by the database rules). */
const FIREBASE = {
  apiKey: 'AIzaSyB-mjh9pnUOss-pI27-s2P18Ym3spKJ0kc',
  authDomain: 'dawn-sogni-album.firebaseapp.com',
  projectId: 'dawn-sogni-album',
  storageBucket: 'dawn-sogni-album.firebasestorage.app',
  messagingSenderId: '1086146053068',
  appId: '1:1086146053068:web:02ab87cbf1eb86815e5369',
  databaseURL: 'https://dawn-sogni-album-default-rtdb.asia-southeast1.firebasedatabase.app'
};

/** Google sign-in client of the Firebase project (used by Google's own "Sign in with Google" button). */
const GOOGLE_CLIENT_ID = '1086146053068-6sfv0rhc5h351j9dv91dcpoha89j7hiu.apps.googleusercontent.com';

/** The id of the account this device's library is linked to (set after the first sign-in merge). */
const LINK = 'ds_cloud_uid';

export interface CloudUser { uid: string; name: string; email: string; photo: string; }

/** What gets synced. Downloads stay per device (the audio files live on the device). */
type Data = {
  liked: string[]; saved: string[]; reminders: string[]; playlists: Playlist[]; history: HistoryItem[];
  seconds: Record<string, number>; profile: { name: string; avatar: string };
  prefs: { autoplay: boolean; reduceMotion: boolean; showExplicit: boolean; canvas?: boolean };
};

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
/** JSON with object keys sorted, so the same data always gives the same text (the database may reorder fields). */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce((o: any, k) => ((o[k] = x[k]), o), {}) : x);

/**
 * Google sign-in + keeping the listener's library the same on every device (Firebase Auth + Firestore, doc users/{uid}).
 * Firebase is only downloaded when someone signs in, or on visits by someone already signed in.
 */
@Injectable({ providedIn: 'root' })
export class CloudService {
  private lib = inject(LibraryService);
  private ui = inject(UiService);

  readonly user = signal<CloudUser | null>(null);
  readonly busy = signal(false);
  readonly syncing = signal(false);
  /** Why syncing failed, in plain words (shown on Profile), or '' when it works. */
  readonly syncError = signal('');
  /** The "sign in to keep your stats" sheet. */
  readonly prompt = signal(false);
  /** Instagram / Facebook / TikTok… in-app browsers: Google refuses to sign in inside them. */
  readonly inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|Snapchat|musical_ly|TikTok|Twitter|LinkedInApp/i.test(navigator.userAgent);

  private fb: any = null;            // { auth, db, mod: { …firebase functions } }
  private unsub: (() => void) | null = null;
  private lastJson = '';             // the last state written to / read from the cloud (stops echo loops)
  private ready = false;             // the first cloud read has been applied
  private timer: any;

  constructor() {
    if (localStorage.getItem(LINK)) this.start().catch(() => {});
    // Push local changes (debounced) once the first cloud read is in.
    effect(() => {
      const d = this.snapshot();
      if (!this.user()) return;
      untracked(() => {
        if (!this.ready) return;
        const j = stable(d); if (j === this.lastJson) return;
        // Likes, playlists, profile…: save within 1.5 s. Listening time and history tick every second while
        // a song plays, so those are saved at most once a minute (keeps well inside Firebase's free daily limits).
        const light = (x: any) => stable({ ...x, seconds: 0, history: 0 });
        const important = !this.lastJson || light(d) !== light(JSON.parse(this.lastJson));
        if (important) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 1500); }
        else if (!this.timer) this.timer = setTimeout(() => this.flush(), 60000);
      });
    });
    // Save what's waiting when the page is hidden or closed.
    const out = () => { if (this.timer && this.user() && this.ready) this.flush(); };
    addEventListener('pagehide', out);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && out());
  }

  private flush() { clearTimeout(this.timer); this.timer = null; const d = this.snapshot(); return this.push(d, stable(d)); }

  private snapshot(): Data {
    const l = this.lib;
    return { liked: l.liked(), saved: l.saved(), reminders: l.reminders(), playlists: l.playlists(), history: l.history(),
      seconds: l.seconds(), profile: l.profile(), prefs: l.prefs() };
  }

  private apply(d: Partial<Data>) {
    const l = this.lib;
    if (d.liked) l.liked.set(d.liked); if (d.saved) l.saved.set(d.saved); if (d.reminders) l.reminders.set(d.reminders);
    if (d.playlists) l.playlists.set(d.playlists); if (d.history) l.history.set(d.history);
    if (d.seconds) l.seconds.set(d.seconds); if (d.profile) l.profile.set({ ...l.profile(), ...d.profile });
    if (d.prefs) l.prefs.set({ ...l.prefs(), ...d.prefs });
  }

  /** First sign-in on a device: keep everything from both sides. */
  private merge(local: Data, remote: Partial<Data>): Data {
    const seen = new Set<string>();
    const history = [...(remote.history || []), ...local.history].filter((h) => { const k = h.trackId + '@' + h.at; return seen.has(k) ? false : (seen.add(k), true); })
      .sort((a, b) => b.at - a.at).slice(0, 500);
    const seconds = { ...(remote.seconds || {}) };
    for (const [k, v] of Object.entries(local.seconds)) seconds[k] = Math.max(seconds[k] || 0, v);
    const pls = new Map<string, Playlist>();
    for (const p of remote.playlists || []) pls.set(p.id, p);
    for (const p of local.playlists) { const r = pls.get(p.id); pls.set(p.id, r ? { ...r, trackIds: union(r.trackIds, p.trackIds) } : p); }
    const u = this.user()!;
    const rp = remote.profile || { name: '', avatar: '' };
    return {
      liked: union(local.liked, remote.liked || []), saved: union(local.saved, remote.saved || []), reminders: union(local.reminders, remote.reminders || []),
      playlists: [...pls.values()].sort((a, b) => b.created - a.created), history, seconds,
      profile: { name: rp.name || local.profile.name || u.name, avatar: rp.avatar || local.profile.avatar || u.photo },
      prefs: { ...local.prefs, ...(remote.prefs || {}) }
    };
  }

  /** Load Firebase once (shared by every caller). this.fb is only set when sign-in can open instantly. */
  private loading: Promise<any> | null = null;
  private load(): Promise<any> {
    if (this.fb) return Promise.resolve(this.fb);
    return (this.loading ||= (async () => {
      const [app, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/database')]);
      const a = app.getApps()[0] || app.initializeApp(FIREBASE);
      // Libraries live in the Realtime Database at users/{uid} (its rules let each person read/write only their own).
      const db = fs.getDatabase(a);
      const au: any = auth.getAuth(a);
      // Load Google's sign-in helper now, not on the first tap: Safari (iPhone) blocks the Google window
      // if anything has to download between the tap and the window opening.
      try { await au._initializationPromise; await au._popupRedirectResolver?._initialize?.(au); } catch {}
      this.fb = { auth: au, db, mod: { ...auth, ...fs } };
      return this.fb;
    })().catch((e) => { this.loading = null; throw e; }));
  }

  /**
   * Get Firebase ready ahead of time. Phones only open the Google window if it opens straight from the tap,
   * so Firebase must already be loaded by then (call this when a sign-in button comes on screen).
   */
  warm() { if (!this.fb && !this.warming) this.warming = this.start().catch(() => { this.warming = null; }); }
  private warming: Promise<void> | null = null;

  /** Offer sign-in once in a while to listeners who aren't signed in. */
  maybePrompt() {
    if (this.user() || localStorage.getItem(LINK)) return;
    const snooze = +(localStorage.getItem('ds_signin_snooze') || 0);
    if (Date.now() < snooze) return;
    this.warm(); this.prompt.set(true);
  }
  dismissPrompt() { this.prompt.set(false); localStorage.setItem('ds_signin_snooze', String(Date.now() + 3 * 864e5)); }

  /** Load Firebase and follow the signed-in account. */
  private async start() {
    const { auth, mod } = await this.load();
    if (this.started) return; this.started = true;
    mod.onAuthStateChanged(auth, (u: any) => {
      this.unsub?.(); this.unsub = null; this.ready = false;
      if (!u) { this.user.set(null); localStorage.removeItem(LINK); return; }
      this.prompt.set(false);
      this.user.set({ uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' });
      this.follow(u.uid);
    });
  }
  private started = false;

  private async follow(uid: string) {
    const { db, mod } = this.fb;
    const ref = mod.ref(db, 'users/' + uid);
    const read = (s: any): Partial<Data> => { try { const v = s.val(); return v?.lib ? JSON.parse(v.lib) : {}; } catch { return {}; } };
    this.syncing.set(true);
    try {
      const snap = await mod.get(ref);
      const remote: Partial<Data> = snap.exists() ? read(snap) : {};
      const linked = localStorage.getItem(LINK) === uid;
      // Already linked: the cloud copy is the truth. First time here: combine this device with the account.
      const d: Data = linked && snap.exists() ? { ...this.snapshot(), ...remote } as Data : this.merge(this.snapshot(), remote);
      this.apply(d);
      const j = stable(this.snapshot());
      if (j !== stable({ ...this.snapshot(), ...remote })) await this.push(this.snapshot(), j);
      this.lastJson = j; this.syncError.set('');
      localStorage.setItem(LINK, uid);
      this.ready = true;
      if (!linked) this.ui.toast(snap.exists() ? 'Your library is synced' : 'Library saved to your account');
      // Changes made on other devices arrive live.
      this.unsub = mod.onValue(ref, (s: any) => {
        if (!s.exists()) return;
        const r = read(s); const merged = { ...this.snapshot(), ...r };
        const rj = stable(merged); if (rj === this.lastJson) return;
        this.lastJson = rj; this.apply(r);
      }, (e: any) => this.fail(e));
    } catch (e) {
      console.warn('Sync failed', e); this.fail(e);
    } finally { this.syncing.set(false); }
  }

  private fail(e: any) {
    const c = String(e?.code || (/permission[_ ]denied/i.test(e?.message || '') ? 'permission-denied' : ''));
    const why = c === 'permission-denied' ? 'The database refused access (permission denied) — its rules are not set up.'
      : c === 'unavailable' || /offline/i.test(e?.message || '') ? "Can't reach the sync server (offline, or blocked by an ad blocker)."
      : c === 'failed-precondition' ? 'The database is not ready yet.'
      : `Error: ${c || e?.message || 'unknown'}`;
    this.syncError.set(why);
    this.ui.toast("Couldn't sync: " + (c || 'error'));
  }

  private async push(d: Data, j: string) {
    if (!this.fb || !this.user()) return;
    const { db, mod } = this.fb;
    this.lastJson = j; this.timer = null;
    try { await mod.set(mod.ref(db, 'users/' + this.user()!.uid), { lib: JSON.stringify(d), updated: mod.serverTimestamp() }); }
    catch (e: any) { console.warn('Sync write failed', e); if (!this.syncError()) this.fail(e); }
  }

  /** Open Google's sign-in window. Kept free of waits when Firebase is warm, so phones don't block the window. */
  signIn() {
    if (this.inApp) { this.ui.toast('Open this page in Chrome or Safari to sign in'); return; }
    this.busy.set(true);
    const go = (fb: any) => {
      const p = new fb.mod.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      return fb.mod.signInWithPopup(fb.auth, p);
    };
    const run: Promise<unknown> = this.fb ? go(this.fb) : this.load().then(go);
    if (!this.started) this.start().catch(() => {});
    run.catch((e: any) => {
      const c = e?.code || '';
      if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' || c === 'auth/user-cancelled') return;
      console.warn('Sign-in failed', e);
      this.ui.toast(
        c === 'auth/popup-blocked' ? 'Your browser blocked the Google window. Tap Continue with Google again.' :
        c === 'auth/unauthorized-domain' ? 'Sign-in is not enabled for this address yet' :
        c === 'auth/network-request-failed' ? 'No connection. Check your internet and try again.' :
        c === 'auth/operation-not-supported-in-this-environment' || c === 'auth/web-storage-unsupported' ? 'Sign-in needs a normal browser window (not private mode).' :
        "Couldn't sign in. Please try again.");
    }).finally(() => this.busy.set(false));
  }

  /** Sign out. Your library stays on this device; it's still safe in your account. */
  async signOut() {
    if (!this.fb) return;
    if (this.timer) await this.flush();
    await this.fb.mod.signOut(this.fb.auth);
    try { (window as any).google?.accounts?.id?.disableAutoSelect(); } catch {}
    localStorage.removeItem(LINK);
    this.ui.toast('Signed out');
  }

  /* ---- Google's own "Sign in with Google" button ----
     Google draws the button and opens its own window, which Safari on iPhone allows (it blocks windows a site
     opens after any delay). Google hands back a sign-in token, which signs in to Firebase without any window. */
  private gis: Promise<any> | null = null;
  loadGoogle(): Promise<any> {
    return (this.gis ||= new Promise((ok, no) => {
      const ready = () => {
        const id = (window as any).google?.accounts?.id; if (!id) return no(new Error('Google sign-in unavailable'));
        id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r: any) => this.withGoogleToken(r?.credential),
          ux_mode: 'popup', auto_select: false, itp_support: true, use_fedcm_for_button: true });
        ok(id);
      };
      if ((window as any).google?.accounts?.id) return ready();
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = ready; sc.onerror = () => { this.gis = null; no(new Error('Could not load Google sign-in')); };
      document.head.append(sc);
    }));
  }
  /** Put Google's button into el (width in px, Google allows 200–400). */
  async renderGoogleButton(el: HTMLElement, width: number) {
    const id = await this.loadGoogle();
    el.innerHTML = '';
    id.renderButton(el, { type: 'standard', theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'left',
      width: Math.max(200, Math.min(400, Math.round(width))) });
  }
  private async withGoogleToken(token?: string) {
    if (!token) return;
    this.busy.set(true);
    try {
      const fb = await this.load();
      if (!this.started) await this.start();
      await fb.mod.signInWithCredential(fb.auth, fb.mod.GoogleAuthProvider.credential(token));
    } catch (e: any) {
      console.warn('Sign-in failed', e);
      this.ui.toast(e?.code === 'auth/network-request-failed' ? 'No connection. Check your internet and try again.' : "Couldn't sign in. Please try again.");
    } finally { this.busy.set(false); }
  }
}
