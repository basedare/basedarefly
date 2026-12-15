// Offline V2 receipt fixtures. No clients or keys.
import { concatHex, keccak256, padHex, toBytes, toHex, type Hex } from 'viem';

export const bounty = '0x1111111111111111111111111111111111111111';
export const platform = '0x2222222222222222222222222222222222222222';
export const referee = '0x3333333333333333333333333333333333333333';
export const backer = '0x4444444444444444444444444444444444444444';
export const creator = '0x5555555555555555555555555555555555555555';
export const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const hash = '0x' + '1'.repeat(64);
export const fundingHash = '0x' + 'a'.repeat(64);

export function receipt(kind: 'FUNDING' | 'REFUND' | 'PAYOUT') {
  const transactionHash = kind === 'FUNDING' ? fundingHash : hash;
  function log(address: string, signature: string, indexed: Hex[], values: number[]) {
    return {
      transactionHash, address, removed: false,
      topics: [keccak256(toBytes(signature)), ...indexed.map(v => padHex(v, { size: 32 }))],
      data: concatHex(values.map(v => toHex(BigInt(v), { size: 32 }))),
    };
  }
  const transfer = (from: Hex, to: Hex, amount: number) =>
    log(usdc, 'Transfer(address,address,uint256)', [from, to], [amount]);
  const logs = {
    FUNDING: [transfer(backer, bounty, 5_000_000),
      log(bounty, 'BountyFunded(uint256,address,uint256)', ['0x07', backer], [5_000_000])],
    PAYOUT: [transfer(bounty, platform, 200_000), transfer(bounty, creator, 4_800_000),
      log(bounty, 'BountyPayout(uint256,uint256,uint256,uint256)', ['0x07'], [4_800_000, 200_000, 0])],
    REFUND: [transfer(bounty, backer, 5_000_000),
      log(bounty, 'BountyRefund(uint256,address,uint256)', ['0x07', backer], [5_000_000])],
  }[kind];
  return { transactionHash, status: 'success', from: kind === 'FUNDING' ? backer : referee,
    to: bounty, blockNumber: BigInt(99), logs };
}
