const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("BaseDareBountyV2", function () {
  const DARE_ID = 1n;
  const AMOUNT = 100_000_000n; // 100 USDC, 6 decimals

  async function deployFixture() {
    const [owner, referee, backer, streamer, referrer, other] = await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    const usdc = await MockUSDC.deploy();
    await usdc.waitForDeployment();

    const BaseDareBountyV2 = await ethers.getContractFactory("BaseDareBountyV2");
    const bounty = await BaseDareBountyV2.deploy(await usdc.getAddress(), owner.address);
    await bounty.waitForDeployment();

    await bounty.setAIRefereeAddress(referee.address);

    await usdc.mint(backer.address, AMOUNT * 10n);
    await usdc.connect(backer).approve(await bounty.getAddress(), AMOUNT * 10n);

    return { owner, referee, backer, streamer, referrer, other, usdc, bounty };
  }

  it("funds a bounty and stores the payout parties", async function () {
    const { bounty, backer, streamer, referrer } = await deployFixture();

    await expect(
      bounty.connect(backer).fundBounty(DARE_ID, streamer.address, referrer.address, AMOUNT)
    )
      .to.emit(bounty, "BountyFunded")
      .withArgs(DARE_ID, backer.address, AMOUNT);

    const stored = await bounty.bounties(DARE_ID);
    expect(stored.amount).to.equal(AMOUNT);
    expect(stored.streamer).to.equal(streamer.address);
    expect(stored.referrer).to.equal(referrer.address);
    expect(stored.backer).to.equal(backer.address);
    expect(stored.isVerified).to.equal(false);
  });

  it("allows a zero referrer because referral payouts are paused", async function () {
    const { bounty, backer, streamer } = await deployFixture();

    await expect(
      bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, AMOUNT)
    )
      .to.emit(bounty, "BountyFunded")
      .withArgs(DARE_ID, backer.address, AMOUNT);
  });

  it("allows only the referee to pay out and splits funds 96/4/0", async function () {
    const { bounty, usdc, owner, referee, backer, streamer, referrer, other } = await deployFixture();

    await bounty.connect(backer).fundBounty(DARE_ID, streamer.address, referrer.address, AMOUNT);

    await expect(
      bounty.connect(other).verifyAndPayout(DARE_ID)
    ).to.be.revertedWith("Bounty: Not the AI Referee");

    const ownerBefore = await usdc.balanceOf(owner.address);
    const streamerBefore = await usdc.balanceOf(streamer.address);
    const referrerBefore = await usdc.balanceOf(referrer.address);

    await expect(
      bounty.connect(referee).verifyAndPayout(DARE_ID)
    )
      .to.emit(bounty, "BountyPayout")
      .withArgs(DARE_ID, 96_000_000n, 4_000_000n, 0n);

    expect(await usdc.balanceOf(streamer.address)).to.equal(streamerBefore + 96_000_000n);
    expect(await usdc.balanceOf(owner.address)).to.equal(ownerBefore + 4_000_000n);
    expect(await usdc.balanceOf(referrer.address)).to.equal(referrerBefore);

    const stored = await bounty.bounties(DARE_ID);
    expect(stored.amount).to.equal(0n);
  });

  it("refunds only to the stored original backer", async function () {
    const { bounty, usdc, referee, backer, streamer, referrer, other } = await deployFixture();

    await bounty.connect(backer).fundBounty(DARE_ID, streamer.address, referrer.address, AMOUNT);

    const backerBefore = await usdc.balanceOf(backer.address);
    const attackerBefore = await usdc.balanceOf(other.address);

    await expect(
      bounty.connect(referee).refundBacker(DARE_ID)
    )
      .to.emit(bounty, "BountyRefund")
      .withArgs(DARE_ID, backer.address, AMOUNT);

    expect(await usdc.balanceOf(backer.address)).to.equal(backerBefore + AMOUNT);
    expect(await usdc.balanceOf(other.address)).to.equal(attackerBefore);

    const stored = await bounty.bounties(DARE_ID);
    expect(stored.amount).to.equal(0n);
  });

  it('accepts actual local EVM settlement receipts through the app proof policy, never a different beneficiary', async function () {
    require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'Node', target: 'ES2020' } });
    const { livePayoutExpectation, assertActivePayoutEscrow, assertPayoutReceipts } = require('../lib/payout-safety.ts');
    const { bounty, usdc, owner, referee, backer, streamer, other } = await deployFixture();
    const amount = 5_000_000n;
    const funded = await bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, amount);
    const fundedReceipt = await funded.wait();
    const config = { bounty: await bounty.getAddress(), usdc: await usdc.getAddress(), platform: owner.address };
    const record = { bounty: 5, isSimulated: false, onChainDareId: DARE_ID.toString(), txHash: funded.hash, stakerAddress: backer.address, targetWalletAddress: streamer.address, claimedBy: streamer.address };
    const expected = livePayoutExpectation(record, config);
    const wrong = livePayoutExpectation({ ...record, targetWalletAddress: other.address, claimedBy: other.address }, config);
    const escrow = await bounty.bounties(DARE_ID);
    expect(() => assertActivePayoutEscrow(expected, escrow)).not.to.throw();
    expect(() => assertActivePayoutEscrow(wrong, escrow)).to.throw('Active escrow does not match');
    const paid = await bounty.connect(referee).verifyAndPayout(DARE_ID);
    const paidReceipt = await paid.wait();
    const asReceipt = receipt => ({ status: receipt.status === 1 ? 'success' : 'reverted', transactionHash: receipt.hash, blockNumber: BigInt(receipt.blockNumber), logs: receipt.logs });
    expect(() => assertPayoutReceipts(expected, asReceipt(fundedReceipt), asReceipt(paidReceipt), paid.hash)).not.to.throw();
    expect(() => assertPayoutReceipts(wrong, asReceipt(fundedReceipt), asReceipt(paidReceipt), paid.hash)).to.throw('USDC transfers do not match');
    expect(await usdc.balanceOf(streamer.address)).to.equal(4_800_000n);
    expect(await usdc.balanceOf(owner.address)).to.equal(200_000n);
  });

  it("surfaces the new fee metadata helpers", async function () {
    const { bounty } = await deployFixture();

    expect(await bounty.platformFeePercent()).to.equal(4n);
    expect(await bounty.referralFeePercent()).to.equal(0n);
    expect(await bounty.totalFeePercent()).to.equal(4n);
  });
  for (const settlement of ['verifyAndPayout', 'refundBacker']) {
    it(`cannot fund the same ID again after ${settlement}`, async function () {
      const { bounty, referee, backer, streamer } = await deployFixture();
      await bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, AMOUNT);
      await bounty.connect(referee)[settlement](DARE_ID);
      await expect(bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, AMOUNT))
        .to.be.revertedWith('Bounty: Already exists');
      await expect(bounty.connect(referee).verifyAndPayout(DARE_ID)).to.be.revertedWith('Bounty: Does not exist');
      await expect(bounty.connect(referee).refundBacker(DARE_ID)).to.be.revertedWith('Bounty: Does not exist');
    });
  }

  it('a failed funding attempt can recover without consuming its ID', async function () {
    const { bounty, usdc, backer, streamer } = await deployFixture();
    await usdc.connect(backer).approve(await bounty.getAddress(), 0);
    await expect(bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, AMOUNT)).to.be.reverted;
    expect(await bounty.usedDareIds(DARE_ID)).to.equal(false);
    await usdc.connect(backer).approve(await bounty.getAddress(), AMOUNT);
    await bounty.connect(backer).fundBounty(DARE_ID, streamer.address, ethers.ZeroAddress, AMOUNT);
    expect((await bounty.bounties(DARE_ID)).amount).to.equal(AMOUNT);
  });

  it('rejects unauthorized refunds and protects other active escrow', async function () {
    const { bounty, usdc, referee, backer, streamer, other } = await deployFixture();
    for (const id of [1, 2]) await bounty.connect(backer).fundBounty(id, streamer.address, ethers.ZeroAddress, AMOUNT);
    await expect(bounty.connect(other).refundBacker(1)).to.be.revertedWith('Bounty: Not the AI Referee');
    await bounty.connect(referee).verifyAndPayout(1);
    expect(await usdc.balanceOf(await bounty.getAddress())).to.equal(AMOUNT);
    await bounty.connect(referee).refundBacker(2);
    expect(await usdc.balanceOf(await bounty.getAddress())).to.equal(0);
  });

});
