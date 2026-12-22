import { Component, input, output } from '@angular/core';
import { CardCol } from '../core/utils/round-stats';

/** Tarjeta de golf horizontal (hoyos + subtotales). Tiene su propio scroll horizontal aislado. */
@Component({
  selector: 'app-card-table',
  template: `
    <div class="sc-scroll" tabindex="0" aria-label="Tarjeta de golf">
      <table class="sc">
        <tbody>
          <tr class="r-head">
            <th scope="row">Hoyo</th>
            @for (c of cols(); track $index) {
              <th [class]="'k-' + c.kind" [class.cur]="c.current" (click)="interactive() && c.index >= 0 && pick.emit(c.index)">{{ c.label }}</th>
            }
          </tr>
          <tr><th scope="row">Par</th>@for (c of cols(); track $index) { <td [class]="'k-' + c.kind" [class.cur]="c.current">{{ c.par }}</td> }</tr>
          <tr><th scope="row">Hcp</th>@for (c of cols(); track $index) { <td [class]="'k-' + c.kind" [class.cur]="c.current">{{ c.idx }}</td> }</tr>
          <tr><th scope="row">★</th>@for (c of cols(); track $index) { <td [class]="'k-' + c.kind + ' star'" [class.cur]="c.current">{{ c.stars }}</td> }</tr>
          <tr class="r-strokes">
            <th scope="row">Golpes</th>
            @for (c of cols(); track $index) {
              <td [class]="'k-' + c.kind" [class.cur]="c.current"><span [class]="'res res-' + c.result">{{ c.strokes }}</span></td>
            }
          </tr>
          <tr><th scope="row">Pts Hcp</th>@for (c of cols(); track $index) { <td [class]="'k-' + c.kind" [class.cur]="c.current">{{ c.ptsH ?? '' }}</td> }</tr>
          <tr><th scope="row">Pts Scr</th>@for (c of cols(); track $index) { <td [class]="'k-' + c.kind" [class.cur]="c.current">{{ c.ptsS ?? '' }}</td> }</tr>
        </tbody>
      </table>
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; max-width: 100%; min-width: 0; }
    .sc-scroll { width: 100%; max-width: 100%; scrollbar-width: none; &::-webkit-scrollbar { display: none; } }
.sc-scroll { overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; touch-action: pan-x pan-y; -webkit-overflow-scrolling: touch; border-radius: 0.75rem; }
.sc { border-collapse: separate; border-spacing: 0; text-align: center; font-variant-numeric: tabular-nums; min-width: max-content; width: 100%;
  th, td { padding: 0.4rem 0.5rem; min-width: 2.25rem; border-bottom: 1px solid var(--line); font-weight: 600; }
  th[scope='row'] { position: sticky; left: 0; z-index: 1; text-align: left; background: var(--green-900); color: #fff; font-size: 0.75rem; white-space: nowrap; min-width: 4rem; }
  .r-head th:not([scope]) { background: var(--green-700); color: #fff; cursor: pointer; &.k-sub, &.k-total { background: var(--green-900); } }
  .k-sub, .k-total { background: var(--green-100); font-weight: 800; }
  .k-total { background: #cfeadb; }
  .cur { box-shadow: inset 0 0 0 2px var(--accent); }
  .star { color: #ca8a04; font-size: 0.75rem; }
  .r-strokes td { font-size: 1.0625rem; font-weight: 800; }
}
/* Resultados: símbolos de tarjeta (círculo = bajo par, cuadrado = sobre par) */
.res { display: inline-flex; align-items: center; justify-content: center; min-width: 1.75rem; height: 1.75rem; }
.res-eagle { border-radius: 50%; background: #fde68a; color: #78350f; box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px #ca8a04; }
.res-birdie { border-radius: 50%; background: #bbf7d0; color: #14532d; box-shadow: inset 0 0 0 2px #16a34a; }
.res-par { color: var(--ink); }
.res-bogey { border-radius: 0.25rem; background: #ffedd5; color: #7c2d12; box-shadow: inset 0 0 0 2px #fb923c; }
.res-double { border-radius: 0.25rem; background: #fee2e2; color: #7f1d1d; box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px #dc2626; }
  `,
})
export class CardTable {
  readonly cols = input.required<CardCol[]>();
  readonly interactive = input(false);
  readonly pick = output<number>();
}
