import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AuctionStore } from '../../entities/auction';
import { PlaceBid } from '../../features/place-bid';
import { formatEth } from '../../shared/format';
import { Envelope } from '../../widgets/envelope';
import { Lot } from '../../widgets/lot';

@Component({
  selector: 'app-auction-page',
  imports: [Envelope, Lot, PlaceBid],
  templateUrl: './auction-page.html',
  styleUrl: './auction-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuctionPage {
  protected readonly store = inject(AuctionStore);
  protected readonly hasBid = computed(() => Boolean(this.store.yours()?.commitment));
  protected readonly isOpened = computed(() => this.store.yours()?.amount != null);
  protected readonly credit = computed(() => formatEth(this.store.yourCredit()));
  protected readonly hasCredit = computed(() => this.store.yourCredit() > 0n);
  protected readonly outcome = computed(() => {
    const result = this.store.result();
    const name = this.store.winnerName();
    if (!result || !name) return 'Nobody won the bell.';
    return `${name} ${name === 'You' ? 'win and pay' : 'wins and pays'} ${formatEth(result.price)} ETH.`;
  });

  constructor() {
    void this.store.start();
  }
}
