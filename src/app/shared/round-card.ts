import { DatePipe } from '@angular/common';
import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TEE_LABEL } from '../core/models/course';
import { Round } from '../core/models/round';
import { ShareService } from '../core/services/share.service';
import { UiService } from '../core/services/ui.service';
import { RoundStats, roundTitle } from '../core/utils/round-stats';
import { CardTable } from './card-table';
import { RoundEdit } from './round-edit';
import { MarqueeText } from './marquee-text';

/** Ficha compacta de una partida finalizada: resumen arriba y tarjeta de golf desplegable. */
@Component({
  selector: 'app-round-card',
  imports: [DatePipe, CardTable, MarqueeText, RoundEdit],
  template: `
    <div class="rcard" [class.open]="open()">
      <div class="rhead" role="button" tabindex="0" [attr.aria-expanded]="open()" (click)="toggle.emit()" (keydown.enter)="toggle.emit()">
        <div class="info">
          <strong><app-marquee [text]="title()" /></strong>
          <span class="sub">{{ shown().created_at | date: 'dd/MM/yyyy' }} · {{ tee() }} · {{ shown().holes_played }} hoyos</span>
          @if (stats(); as st) {
            <span class="chips">
              <span><b>{{ st.gross }}</b> golpes</span>
              @if (!st.imported || st.imported.points !== null) { <span><b>{{ st.stableford }}</b> hcp</span> }
              @if (!st.imported) { <span><b>{{ st.scratch }}</b> scr</span> }
              @if (st.imported?.diff != null) { <span>dif <b>{{ st.imported!.diff }}</b></span> }
            </span>
          }
        </div>
        <div class="rt">
          <svg class="chev" [class.up]="open()" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          <span class="kebab" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
            <button type="button" class="kbtn" [class.on]="menuOpen()" (click)="ui.menuOpen.set(menuOpen() ? null : round().id)" aria-haspopup="menu" [attr.aria-expanded]="menuOpen()" aria-label="Más acciones">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
            </button>
            @if (menuOpen()) {
              <span class="kmenu" role="menu">
                @if (!stats()?.imported) {
                  <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); openRound.emit()">Abrir partida</button>
                }
                <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); editing.set(true)">Editar partida</button>
                <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); importHoles()">Importar hoyos (JSON)</button>
                @if (shareUrl(); as url) {
                  @if (canNativeShare) { <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); send(url)">Compartir…</button> }
                  <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); copyLink(url)">Copiar enlace</button>
                  <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); setShare(false)">Dejar de compartir</button>
                } @else {
                  <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); setShare(true)">Compartir partida</button>
                }
                @if (round().status !== 'in_progress') {
                  <span class="ksep" role="separator"></span>
                  <button type="button" role="menuitem" (click)="ui.menuOpen.set(null); transfer()">Copiar a otra cuenta</button>
                }
                <button type="button" role="menuitem" class="danger" (click)="ui.menuOpen.set(null); remove.emit()">Borrar</button>
              </span>
            }
          </span>
        </div>
      </div>
      @if (open()) {
        <div class="rbody">
          @if (stats(); as st) {
            @if (st.imported) {
              <p class="sub">Resumen importado: sin golpes por hoyo todavía.</p>
              <button type="button" class="btn small" (click)="importHoles()">Importar hoyos (JSON)</button>
            } @else {
              <app-card-table [cols]="st.cols" />
            }
          } @else {
            <p class="sub">Cargando tarjeta…</p>
          }
        </div>
      }
    </div>
    @if (editing()) { <app-round-edit [round]="shown()" (saved)="onSaved($event)" (closed)="editing.set(false)" /> }
  `,
  styles: `
    :host { display: block; width: 100%; max-width: 100%; min-width: 0; }
    .info { display: flex; flex-direction: column; min-width: 0; max-width: 100%; overflow: hidden; }
    .info strong { display: block; min-width: 0; max-width: 100%; overflow: hidden; }
    .sub { color: var(--muted); font-size: 0.75rem; margin: 0; }
    .rt { display: flex; align-items: center; gap: 0.25rem; flex-shrink: 0; }
.rcard { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; overflow: visible; background: var(--card); border: 1px solid var(--line); border-radius: 1rem; box-shadow: var(--shadow); transition: border-color 0.2s, box-shadow 0.2s;
  &.open { border-color: var(--green-900); box-shadow: 0 0 0 2px var(--green-900), var(--shadow); } }
.rhead { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.375rem; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; padding: 0.5rem 0.5rem 0.5rem 0.875rem; border-radius: calc(1rem - 1px); cursor: pointer; transition: background 0.2s, color 0.2s;
  .info { flex: 1; gap: 0; strong { font-size: 0.9375rem; } .sub { font-size: 0.75rem; } strong, .sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
  .chev { flex: 0 0 auto; color: var(--muted); transition: transform 0.25s; &.up { transform: rotate(180deg); } } }
.rcard.open .rhead { background: var(--green-900); color: #fff; border-bottom-left-radius: 0; border-bottom-right-radius: 0; .sub { color: rgba(255, 255, 255, 0.75); } .chev { color: #fff; } .chips span { background: rgba(255, 255, 255, 0.16); color: #fff; } .kbtn { color: #fff; } }
.chips { display: flex; flex-wrap: wrap; gap: 0.25rem; margin-top: 0.125rem;
  span { padding: 0 0.4rem; border-radius: 9999px; background: var(--green-100); color: var(--green-900); font-size: 0.6875rem; line-height: 1.35rem; white-space: nowrap; } b { font-size: 0.8125rem; } }
.rbody { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; padding: 0.5rem; border-top: 1px solid var(--line); .sc-scroll { width: 100%; max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; &::-webkit-scrollbar { display: none; } } }

/* Separador del menú ⋮ */
.ksep { height: 1px; margin: 0.25rem 0.5rem; background: var(--line); }
/* Menú ⋮ flotante (no desplaza el layout ni se recorta) */
.kebab { position: relative; flex: 0 0 auto; }
.kbtn { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; &:hover, &.on { background: rgba(20, 83, 45, 0.1); } }
.kmenu { position: absolute; z-index: 30; top: calc(100% + 0.125rem); right: 0; min-width: 11rem; white-space: nowrap; display: flex; flex-direction: column; padding: 0.25rem; background: #fff; color: var(--ink); border: 1px solid var(--line); border-radius: 0.875rem; box-shadow: 0 12px 32px rgba(15, 31, 23, 0.22);
  button { font: inherit; font-size: 0.875rem; font-weight: 600; text-align: left; padding: 0.6rem 0.75rem; border: 0; border-radius: 0.625rem; background: none; cursor: pointer; color: var(--ink); &:hover { background: var(--green-100); } &.danger { color: var(--danger); &:hover { background: var(--danger-bg); } } } }

  `,
})
export class RoundCard {
  readonly ui = inject(UiService);
  private readonly shareSvc = inject(ShareService);
  /** Estado del enlace tras compartir/desactivar desde esta ficha (hasta que el listado se recargue). */
  private readonly shareState = signal<{ share_code: string | null; share_enabled: boolean } | null>(null);
  private busy = false;
  readonly shareUrl = computed(() => this.shareSvc.urlOf(this.shareState() ?? this.round()));

  async setShare(enabled: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const res = await this.shareSvc.setShare(this.round().id, enabled, this.info());
    if (res) this.shareState.set(res);
    this.busy = false;
  }

  transfer(): Promise<void> {
    return this.shareSvc.transfer(this.round().id, this.info());
  }

  private readonly router = inject(Router);
  importHoles(): void {
    void this.router.navigate(['/import'], { queryParams: { r: this.round().id } });
  }

  readonly canNativeShare = this.shareSvc.canNativeShare;
  private info() {
    return this.shareSvc.infoOf(this.shown(), this.stats());
  }

  send(url: string): Promise<void> {
    return this.shareSvc.sendLink(url, this.info());
  }

  copyLink(url: string): Promise<void> {
    return this.shareSvc.copyLink(url);
  }
  readonly round = input.required<Round>();
  readonly stats = input<RoundStats | undefined>();
  readonly open = input(false);
  readonly toggle = output<void>();
  readonly openRound = output<void>();
  readonly remove = output<void>();

  /** Cambios de cabecera hechos desde esta ficha (hasta que el listado se recargue). */
  private readonly patch = signal<Partial<Round>>({});
  readonly shown = computed<Round>(() => ({ ...this.round(), ...this.patch() }));
  readonly editing = signal(false);
  readonly edited = output<Round>();

  onSaved(r: Round): void {
    this.patch.set({ course_id: r.course_id, created_at: r.created_at, name: r.name, courses: r.courses });
    this.editing.set(false);
    this.edited.emit(r);
  }

  readonly menuOpen = computed(() => this.ui.menuOpen() === this.round().id);
  readonly title = computed(() => roundTitle(this.shown()));
  readonly tee = computed(() => {
    const t = this.round().round_players?.[0]?.tee_color;
    return t ? TEE_LABEL[t] : '';
  });

  @HostListener('document:click', ['$event'])
  onDoc(e: Event): void {
    if (this.menuOpen() && !(e.target as HTMLElement | null)?.closest('.kebab')) this.ui.menuOpen.set(null);
  }

  @HostListener('window:keydown.escape')
  onEsc(): void {
    if (this.menuOpen()) this.ui.menuOpen.set(null);
  }
}
