import { AfterViewInit, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { CloudService } from '../core/cloud.service';
import { UiService } from '../core/ui.service';
import { Ico } from './shared';

const G_LOGO = `<svg class="g-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>`;

/** "Continue with Google" — or, inside Instagram/Facebook's browser (where Google refuses sign-in), how to get out of it. */
@Component({
  selector: 'ds-gbtn', standalone: true, imports: [Ico],
  template: `
  @if (cloud.inApp) {
    <div class="inapp-note">
      <p><b>Open in your browser to sign in.</b> Google doesn't allow sign-in inside this app's browser. Tap <b>⋯</b> at the top, then <b>Open in browser</b>.</p>
      <button class="btn ghost sm" type="button" (click)="copy()"><ds-ico name="share" />Copy link</button>
    </div>
  } @else {
    <!-- Google's own button (works on iPhone); our button only if Google's script can't load -->
    <div class="gsi-slot" #slot [class.busy]="cloud.busy()" [hidden]="fallback()"></div>
    @if (cloud.busy()) { <p class="gsi-busy">Signing in…</p> }
    @if (fallback()) {
      <button class="btn g-btn" type="button" [disabled]="cloud.busy()" (click)="cloud.signIn()">${G_LOGO}{{ cloud.busy() ? 'Signing in…' : 'Continue with Google' }}</button>
    }
  }`
})
export class GoogleButton implements AfterViewInit {
  cloud = inject(CloudService); ui = inject(UiService);
  slot = viewChild<ElementRef<HTMLElement>>('slot');
  fallback = signal(false);
  constructor() { this.cloud.warm(); }
  ngAfterViewInit() {
    const el = this.slot()?.nativeElement; if (!el) return;
    const w = el.parentElement?.clientWidth || 320;
    this.cloud.renderGoogleButton(el, w).catch(() => this.fallback.set(true));
  }
  copy() { navigator.clipboard?.writeText(location.href).then(() => this.ui.toast('Link copied — paste it in Chrome or Safari'), () => {}); }
}

/** The occasional "sign in so we keep your stats" sheet for listeners who aren't signed in. */
@Component({
  selector: 'ds-signin-sheet', standalone: true, imports: [Ico, GoogleButton],
  template: `
  @if (cloud.prompt() && !cloud.user()) {
    <div class="si-scrim" (click)="cloud.dismissPrompt()"></div>
    <div class="si-sheet" role="dialog" aria-modal="true" aria-labelledby="si-t">
      <button class="icon-btn si-x" type="button" (click)="cloud.dismissPrompt()" aria-label="Close"><ds-ico name="close" /></button>
      <img class="si-logo" src="assets/ds-logo-dark.png" alt="Dawn Sogni" />
      <h2 id="si-t">Make it yours</h2>
      <p class="si-sub">Sign in and we'll keep track of your music on every device you use.</p>
      <ul class="si-list">
        <li><ds-ico name="heart" /><span><b>Likes and playlists</b>Saved to your account, not just this phone</span></li>
        <li><ds-ico name="chart" /><span><b>Your listening stats</b>Time listened, plays and your top tracks</span></li>
        <li><ds-ico name="phone" /><span><b>Every device</b>Phone, laptop and the app stay in sync</span></li>
      </ul>
      <ds-gbtn />
      <button class="si-later" type="button" (click)="cloud.dismissPrompt()">Not now</button>
      <small class="si-fine">We only use your name, email and profile photo.</small>
    </div>
  }`
})
export class SignInSheet { cloud = inject(CloudService); }
