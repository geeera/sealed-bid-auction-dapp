import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AuctionStore, RESERVE } from '../../entities/auction';
import { parseEth } from '../../shared/parse-eth';
import { checkBid } from './check-bid';

@Component({
  selector: 'app-place-bid',
  template: `
    <label for="amount">Your secret bid, ETH
      <input id="amount" inputmode="decimal" autocomplete="off" [value]="amount()" (input)="amount.set(valueOf($event))" (keydown.enter)="seal()" />
    </label>
    <label for="deposit">Deposit everyone sees
      <input id="deposit" inputmode="decimal" autocomplete="off" [value]="deposit()" (input)="deposit.set(valueOf($event))" (keydown.enter)="seal()" />
    </label>
    <button type="button" [disabled]="store.isBusy() || problem() !== null" (click)="seal()">Seal my bid</button>
    @if (problem(); as text) { <p role="status">{{ text }}</p> }
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
    label { display: grid; gap: 4px; flex: 1 1 170px; font-size: 15px; font-weight: 600; }
    input { width: 100%; min-height: 52px; padding: 0 16px; border: 2px solid var(--ink); border-radius: 14px; background: #fff; font-size: 22px; font-weight: 700; }
    button { flex: 1 1 170px; }
    p { flex: 1 1 100%; font-weight: 600; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlaceBid {
  protected readonly store = inject(AuctionStore);
  protected readonly amount = signal('3.5');
  protected readonly deposit = signal('8');
  protected readonly problem = computed(() =>
    checkBid(parseEth(this.amount()), parseEth(this.deposit()), RESERVE, this.store.yourBalance()),
  );

  protected valueOf(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
  }

  protected seal(): void {
    const amount = parseEth(this.amount());
    const deposit = parseEth(this.deposit());
    if (this.store.isBusy() || this.problem() !== null || amount === null || deposit === null) return;
    void this.store.sealBid(amount, deposit);
  }
}
