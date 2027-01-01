// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @title Sealed-bid auction where the winner pays the second-highest bid
/// @notice Bidders first lock a deposit with a hash of their bid, then open the bid after bidding has closed.
/// @dev There is no owner and no pause. Money leaves only through `withdraw`, so one account
///      that refuses payments cannot block the others.
contract SealedBidAuction {
    struct Bid {
        bytes32 commitment;
        uint256 deposit;
        bool isClosed;
    }

    uint256 private constant FULL_SHARE = 10_000;
    /// @notice Part of the deposit, in hundredths of a percent, that a bidder loses for a bid left sealed.
    uint256 public constant SEALED_PENALTY = 1_000;

    address public immutable seller;
    uint256 public immutable reserve;
    uint256 public immutable biddingEnds;
    uint256 public immutable openingEnds;

    mapping(address bidder => Bid) public bids;
    mapping(address account => uint256) public credits;

    address public leader;
    uint256 public highestBid;
    uint256 public secondBid;
    bool public isSettled;

    event BidSealed(address indexed bidder, bytes32 commitment, uint256 deposit);
    event BidOpened(address indexed bidder, uint256 amount, bool isValid);
    event SealedBidPenalised(address indexed bidder, uint256 penalty);
    event AuctionSettled(address indexed winner, uint256 price);
    event Withdrawn(address indexed account, uint256 amount);

    error InvalidTerms();
    error WrongPhase();
    error SellerCannotBid();
    error AlreadyBid();
    error DepositTooSmall();
    error WrongSecret();
    error NothingToClaim();
    error NothingToWithdraw();
    error TransferFailed();

    constructor(uint256 reserve_, uint256 biddingPeriod, uint256 openingPeriod) {
        if (reserve_ == 0 || biddingPeriod == 0 || openingPeriod == 0) revert InvalidTerms();
        seller = msg.sender;
        reserve = reserve_;
        biddingEnds = block.timestamp + biddingPeriod;
        openingEnds = biddingEnds + openingPeriod;
    }

    /// @notice Hash that seals a bid. It covers the bidder, the contract and the chain, so that
    ///         nobody can copy a hash and open it as their own bid here or in another auction.
    function seal(address bidder, uint256 amount, bytes32 secret) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), bidder, amount, secret));
    }

    /// @notice Locks a deposit. It is public, so bidders should send more than they bid.
    function commit(bytes32 commitment) external payable {
        if (block.timestamp >= biddingEnds) revert WrongPhase();
        if (msg.sender == seller) revert SellerCannotBid();
        if (bids[msg.sender].deposit != 0) revert AlreadyBid();
        if (msg.value < reserve) revert DepositTooSmall();
        bids[msg.sender] = Bid({commitment: commitment, deposit: msg.value, isClosed: false});
        emit BidSealed(msg.sender, commitment, msg.value);
    }

    /// @notice Opens a sealed bid. A bid below the reserve or above its deposit is refunded and cannot win.
    /// @dev With equal bids the one opened first leads.
    function open(uint256 amount, bytes32 secret) external {
        if (block.timestamp < biddingEnds || block.timestamp >= openingEnds) revert WrongPhase();
        Bid storage bid = bids[msg.sender];
        if (bid.deposit == 0 || bid.isClosed) revert NothingToClaim();
        if (seal(msg.sender, amount, secret) != bid.commitment) revert WrongSecret();
        bid.isClosed = true;

        bool isValid = amount >= reserve && amount <= bid.deposit;
        if (isValid && amount > highestBid) {
            if (leader != address(0)) credits[leader] += bids[leader].deposit;
            secondBid = highestBid;
            highestBid = amount;
            leader = msg.sender;
        } else {
            if (isValid && amount > secondBid) secondBid = amount;
            credits[msg.sender] += bid.deposit;
        }
        emit BidOpened(msg.sender, amount, isValid);
    }

    /// @notice Ends the auction. Anyone can call it, so the seller cannot hold the winner's deposit.
    function settle() external {
        if (block.timestamp < openingEnds || isSettled) revert WrongPhase();
        isSettled = true;
        uint256 price;
        if (leader != address(0)) {
            price = secondBid > reserve ? secondBid : reserve;
            credits[leader] += bids[leader].deposit - price;
            credits[seller] += price;
        }
        emit AuctionSettled(leader, price);
    }

    /// @notice Returns the deposit of a bid that was never opened, minus a penalty for the seller.
    /// @dev Without the penalty a bidder could wait for the other bids and open only when it pays off.
    function reclaimSealed() external {
        if (block.timestamp < openingEnds) revert WrongPhase();
        Bid storage bid = bids[msg.sender];
        if (bid.deposit == 0 || bid.isClosed) revert NothingToClaim();
        bid.isClosed = true;
        uint256 penalty = (bid.deposit * SEALED_PENALTY) / FULL_SHARE;
        credits[seller] += penalty;
        credits[msg.sender] += bid.deposit - penalty;
        emit SealedBidPenalised(msg.sender, penalty);
    }

    function withdraw() external {
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        credits[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);
        (bool isSent, ) = msg.sender.call{value: amount}("");
        if (!isSent) revert TransferFailed();
    }
}
