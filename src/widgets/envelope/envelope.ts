import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Envelope as EnvelopeModel } from '../../entities/auction';
import { formatEth } from '../../shared/format';

/** One bid as a paper envelope. Closed, it shows only what the chain shows: a hash and a deposit. */
@Component({
  selector: 'app-envelope',
  template: `
    <div class="body" [class.empty]="bid().commitment === null" [class.open]="bid().amount !== null" [class.winner]="bid().isWinner">
      <div class="letter"><strong>{{ amount() }}</strong><span>ETH</span></div>
      <div class="front">
        @if (bid().commitment; as commitment) { <code>{{ commitment }}</code> }
        @else { <p>Your bid goes here</p> }
      </div>
      <div class="flap"></div>
      @if (bid().commitment && bid().amount === null) { <i class="wax" animate.leave="crack"></i> }
    </div>
    <h2>{{ bid().name }}</h2>
    <p>{{ status() }}</p>
  `,
  styleUrl: './envelope.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Envelope {
  readonly bid = input.required<EnvelopeModel>();
  protected readonly amount = computed(() => formatEth(this.bid().amount ?? 0n));
  protected readonly status = computed(() => {
    const { deposit, isPenalised, isWinner, amount } = this.bid();
    if (isWinner) return 'Wins the lot';
    if (deposit === null) return 'No bid yet';
    if (isPenalised) return `Never opened, lost ${formatEth(deposit / 10n)} ETH`;
    return amount === null ? `Deposit ${formatEth(deposit)} ETH` : 'Opened';
  });
}
