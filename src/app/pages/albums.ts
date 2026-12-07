import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContentService } from '../core/content.service';
import { PlayerService } from '../core/player.service';
import { ViewRelease } from '../core/models';
import { Art, Ico, ReleaseCard } from '../shared/shared';

const CATS = [['all', 'All'], ['Album', 'Albums'], ['EP', 'EPs'], ['Single', 'Singles'], ['Deluxe', 'Deluxe']] as const;

@Component({
  selector: 'ds-albums', standalone: true, imports: [RouterLink, Art, Ico, ReleaseCard],
  template: `
  <header class="page-head">
    <p class="kicker">Discography</p>
    <h1 class="goth">Albums</h1>
    <p class="alb-sub">{{ content.raw().artist.name || 'Dawn Sogni' }} · {{ content.out().length }} {{ content.out().length === 1 ? 'release' : 'releases' }}{{ span() }}</p>
  </header>

  @if (cats().length > 2) {
    <div class="chips">@for (c of cats(); track c[0]) {
      <button [class.on]="cat() === c[0]" (click)="cat.set(c[0])">{{ c[1] }}<span>{{ count(c[0]) }}</span></button>
    }</div>
  }

  @if (list()[0]; as r) {
    <article class="alb-hero" [class.playing]="player.isPlayingRelease(r) && player.playing()">
      <a class="alb-cover" [routerLink]="['/album', r.id]" [attr.aria-label]="'Open ' + r.displayTitle">
        <span class="alb-disc" aria-hidden="true"><i></i></span>
        <span class="alb-art"><ds-art [src]="r.displayCover" [alt]="r.displayTitle" /></span>
      </a>
      <div class="alb-info">
        <p class="alb-tag">@if (r.id === content.out()[0]?.id) { <b>Latest</b> }{{ r.type }}{{ r.year ? ' · ' + r.year : '' }}</p>
        <h2 class="goth">{{ r.displayTitle }}</h2>
        <p class="alb-facts">
          {{ content.raw().artist.name }}
          @if (r.showTracklist && r.tracks.length) { <i></i>{{ r.tracks.length }} {{ r.tracks.length === 1 ? 'track' : 'tracks' }} }
          @if (r.showTracklist && r.totalDuration) { <i></i>{{ mins(r.totalDuration) }} }
        </p>
        @if (r.description) { <p class="alb-desc">{{ r.description }}</p> }
        <div class="alb-act">
          @if (canPlay(r)) {
            <button class="btn red" (click)="play(r)"><ds-ico [name]="player.isPlayingRelease(r) && player.playing() ? 'pause' : 'play'" />{{ player.isPlayingRelease(r) && player.playing() ? 'Pause' : 'Play' }}</button>
          }
          <a class="btn ghost" [routerLink]="['/album', r.id]">Open album</a>
        </div>
      </div>
    </article>

    @if (list().length > 1) {
      <section class="shelf"><header><h3>More releases</h3></header>
        <div class="grid">@for (x of list().slice(1); track x.id) { <ds-release-card [r]="x" /> }</div>
      </section>
    }
  } @else {
    <p class="empty-state">Nothing here yet.</p>
  }`
})
export class Albums {
  content = inject(ContentService); player = inject(PlayerService);
  cat = signal<string>('all');
  count = (c: string) => this.content.out().filter((r) => c === 'all' || r.type === c).length;
  cats = computed(() => CATS.filter((c) => c[0] === 'all' || this.count(c[0]) > 0));
  list = computed(() => this.content.out().filter((r) => this.cat() === 'all' || r.type === this.cat()));
  span = computed(() => {
    const ys = this.content.out().map((r) => +r.year).filter(Boolean);
    if (!ys.length) return '';
    const a = Math.min(...ys), b = Math.max(...ys);
    return a === b ? ` · ${a}` : ` · ${a}–${b}`;
  });
  mins = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;
  canPlay = (r: ViewRelease) => r.showTracklist && r.tracks.length > 0 && !this.content.isLocked(r);
  play(r: ViewRelease) { this.player.isPlayingRelease(r) ? this.player.toggle() : this.player.playRelease(r); }
}
