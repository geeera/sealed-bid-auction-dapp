# Sealed-bid auction

A dApp for auctions where nobody sees the other bids until bidding has closed. The highest bidder wins and pays the second-highest price.

Pet project. The lot is made up, and the contract has not been audited. Do not use it with real money.

## How it works

Everything on a blockchain is public, so a bid cannot simply be sent.

1. **Seal.** The bidder sends a hash of the amount and a random secret, together with a deposit.
2. **Open.** After bidding has closed, bidders publish the amount and the secret. The contract checks them against the hash.
3. **Settle.** The winner pays the second-highest bid, so there is no reason to bid less than the lot is worth to you. Everyone else gets the whole deposit back.

## Decisions in the contract

- **The seal names its owner.** It covers the bidder, the contract and the chain, so a copied hash cannot be opened by someone else or in another auction.
- **A sealed bid costs 10%.** Otherwise a bidder could wait for the other bids and open only when it pays off.
- **Pull payments.** Money leaves only through `withdraw`, after the balance is set to zero.
- **Anyone can settle.** The seller cannot keep the winner's deposit by doing nothing.
- **No owner, no pause.**

## Limits

- A deposit is visible and shows the most a bidder can pay. Bidders hide the amount by depositing more.
- Losing the secret means losing the bid. A real interface has to make the bidder save it.
- The contract moves money only. Handing over the lot itself happens outside the chain.

## Run

The page contains a small Ethereum chain that runs in the browser, with the same interface as a wallet. No wallet, keys or test coins are needed.

```sh
npm install
npm start
npm test
```

The tests run the compiled contract: winners and prices for different orders of opening, refunds, phases and access.

## Stack

Solidity, Angular 22, viem, EthereumJS, TypeScript, Vitest
