import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AuctionPage } from '../pages/auction';

@Component({ selector: 'app-root', imports: [AuctionPage], template: '<app-auction-page />', changeDetection: ChangeDetectionStrategy.OnPush })
export class App {}
