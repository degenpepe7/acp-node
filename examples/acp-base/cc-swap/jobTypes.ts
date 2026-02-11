export type SupportedChain =
  | "base-sepolia"
  | "arbitrum-sepolia"
  | "polygon-amoy";

export type CrossChainTransferPayload = {
  symbol: string;
  sourceChain: SupportedChain;
  targetChain: SupportedChain;
  amount: number;
};