import { isAddress, parseAbi, zeroAddress, type Address } from 'viem';

export const PAYMENT_READ_ABI = parseAbi([
  'function owner() view returns (address)',
  'function USDC() view returns (address)',
  'function PLATFORM_WALLET() view returns (address)',
  'function AI_REFEREE_ADDRESS() view returns (address)',
  'function platformFeePercent() pure returns (uint256)',
  'function referralFeePercent() pure returns (uint256)',
  'function totalFeePercent() pure returns (uint256)',
  'function decimals() view returns (uint8)',
]);

export type PaymentConfig = {
  chainId: number;
  bounty: string;
  usdc: string;
  platform: string;
  referee: string;
};

export type PaymentReader = {
  getChainId(): Promise<number>;
  getBytecode(args: { address: Address }): Promise<string | undefined>;
  readContract(args: { address: Address; abi: typeof PAYMENT_READ_ABI; functionName: 'owner' | 'USDC' | 'PLATFORM_WALLET' | 'AI_REFEREE_ADDRESS' | 'platformFeePercent' | 'referralFeePercent' | 'totalFeePercent' | 'decimals' }): Promise<unknown>;
  getBalance(args: { address: Address }): Promise<bigint>;
};

export const PAYMENT_UNAVAILABLE = 'Paid dares are temporarily unavailable while we verify the payment setup. No payment has been requested.';

export async function checkPaymentReadiness(client: PaymentReader, config: PaymentConfig) {
  const blocked = (reason: string) => ({ ready: false as const, reason });
  const same = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();
  const expectedUsdc = config.chainId === 8453
    ? '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
    : config.chainId === 84532 ? '0x036CbD53842c5426634e7929541eC2318f3dCF7e' : null;
  if (!expectedUsdc || !same(config.usdc, expectedUsdc)) return blocked('WRONG_USDC');
  if ([config.bounty, config.usdc, config.platform, config.referee].some(a => !isAddress(a) || same(a, zeroAddress))) return blocked('INVALID_CONFIG');
  if (new Set([config.bounty, config.usdc, config.platform, config.referee].map(a => a.toLowerCase())).size !== 4) return blocked('WALLET_ROLES_OVERLAP');
  try {
    if (await client.getChainId() !== config.chainId) return blocked('WRONG_CHAIN');
    const codes = await Promise.all([config.bounty, config.usdc].map(address => client.getBytecode({ address: address as Address })));
    if (codes.some(code => !code || !/^0x(?:[0-9a-f]{2})+$/i.test(code) || /^0x0+$/i.test(code))) return blocked('MISSING_CONTRACT');
    const read = (functionName: Parameters<PaymentReader['readContract']>[0]['functionName'], address = config.bounty) => client.readContract({ address: address as Address, abi: PAYMENT_READ_ABI, functionName });
    const [owner, usdc, platform, referee, fee, referral, total, decimals, gas] = await Promise.all([
      read('owner'), read('USDC'), read('PLATFORM_WALLET'), read('AI_REFEREE_ADDRESS'),
      read('platformFeePercent'), read('referralFeePercent'), read('totalFeePercent'),
      read('decimals', config.usdc), client.getBalance({ address: config.referee as Address }),
    ]);
    if (typeof owner !== 'string' || !isAddress(owner) || same(owner, zeroAddress)) return blocked('OWNER_NOT_CONFIGURED');
    if (same(owner, config.referee) || same(owner, config.bounty) || same(owner, config.usdc)) return blocked('WALLET_ROLES_OVERLAP');
    if (!same(usdc, config.usdc) || decimals !== 6) return blocked('TOKEN_MISMATCH');
    if (!same(platform, config.platform)) return blocked('PLATFORM_MISMATCH');
    if (!same(referee, config.referee)) return blocked('REFEREE_MISMATCH');
    if (fee !== BigInt(4) || referral !== BigInt(0) || total !== BigInt(4)) return blocked('FEE_MISMATCH');
    if (typeof gas !== 'bigint' || gas <= BigInt(0)) return blocked('REFEREE_NEEDS_GAS');
    // Do not offer new rewards while every payout worker would refuse the signer.
    if (gas > BigInt('50000000000000000')) return blocked('REFEREE_BALANCE_CAP_EXCEEDED');
    return { ready: true as const, reason: null };
  } catch {
    return blocked('CHAIN_CHECK_UNAVAILABLE');
  }
}
