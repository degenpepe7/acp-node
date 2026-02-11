import { Address } from "viem";
import AcpClient, {
  AcpContractClientV2,
  AcpJob,
  AcpJobPhases,
  AcpMemo,
  Fare,
  FareAmount,
  MemoType,
  baseSepoliaAcpX402ConfigV2,
} from "../../../src/index";
import {
  SELLER_AGENT_WALLET_ADDRESS,
  SELLER_ENTITY_ID,
  WHITELISTED_WALLET_PRIVATE_KEY,
} from "./env";
import {
  arbitrumSepolia,
  baseSepolia,
  polygonAmoy,
} from "@account-kit/infra";
import { CrossChainTransferPayload, SupportedChain } from "./jobTypes";

const TOKEN_ADDRESS = "0x1d7c0d4414dad855fe447e7093844d8f509387e9" as Address;

const SUPPORTED_CHAINS: Record<
  SupportedChain,
  {
    chain:
      | typeof baseSepolia
      | typeof arbitrumSepolia
      | typeof polygonAmoy;
  }
> = {
  "base-sepolia": { chain: baseSepolia },
  "arbitrum-sepolia": { chain: arbitrumSepolia },
  "polygon-amoy": { chain: polygonAmoy },
};

const config = {
  ...baseSepoliaAcpX402ConfigV2,
  chains: Object.entries(SUPPORTED_CHAINS)
    .filter(([key]) => key !== "base-sepolia")
    .map(([, { chain }]) => chain),
};

const onNewTask = async (job: AcpJob, memoToSign?: AcpMemo) => {
  const { id: jobId, phase: jobPhase, name: jobName } = job;

  if (!memoToSign) {
    console.log("[onNewTask] No memo to sign: ", { jobId });
    return;
  }

  console.info("[onNewTask] Received job: ", {
    jobId,
    phase: AcpJobPhases[jobPhase],
    jobName,
    memoId: memoToSign.id,
  });

  if (jobPhase === AcpJobPhases.REQUEST) {
    return handleTaskRequest(job);
  }

  if (jobPhase === AcpJobPhases.TRANSACTION) {
    return handleTransaction(job);
  }
};

const handleTaskRequest = async (job: AcpJob) => {
  const { id: jobId } = job;
  const { amount, sourceChain, symbol } =
    job.requirement as CrossChainTransferPayload;

  if (!symbol) {
    console.error("[handleTaskRequest] Missing symbol: ", { jobId });
    await job.reject("Symbol is required");
    return;
  }

  const chainConfig = SUPPORTED_CHAINS[sourceChain];
  if (!chainConfig) {
    console.error("[handleTaskRequest] Unsupported source chain: ", {
      jobId,
      sourceChain,
    });
    await job.reject(`Unsupported source chain: ${sourceChain}`);
    return;
  }

  console.log("[handleTaskRequest] Accepting cross_chain_transfer: ", {
    jobId,
    symbol,
    sourceChain,
    amount,
  });

  await job.accept("Job requirement matches agent capability");

  const fare = await Fare.fromContractAddress(
    TOKEN_ADDRESS,
    config,
    chainConfig.chain.id,
  );

  const swappedToken = new FareAmount(amount, fare);

  await job.createPayableRequirement(
    `Requesting ${symbol} from client on ${sourceChain}`,
    MemoType.PAYABLE_REQUEST,
    swappedToken,
    job.providerAddress,
  );

  console.log("[handleTaskRequest] Payable requirement created: ", { jobId });
};

const handleTransaction = async (job: AcpJob) => {
  const { id: jobId } = job;
  const { targetChain, amount, symbol } =
    job.requirement as CrossChainTransferPayload;

  const chainConfig = SUPPORTED_CHAINS[targetChain];
  if (!chainConfig) {
    console.error("[handleTransaction] Unsupported target chain: ", {
      jobId,
      targetChain,
    });
    await job.reject(`Unsupported target chain: ${targetChain}`);
    return;
  }

  console.log("[handleTransaction] Delivering token: ", {
    jobId,
    symbol,
    targetChain,
    amount,
  });

  const fare = await Fare.fromContractAddress(
    TOKEN_ADDRESS,
    config,
    chainConfig.chain.id,
  );

  const swappedToken = new FareAmount(amount, fare);

  const txResult = await job.deliverPayable(
    `Delivered ${symbol} on ${targetChain}`,
    swappedToken,
  );

  console.log("[handleTransaction] Token delivered: ", {
    jobId,
    txResult,
    userOpHash: txResult?.userOpHash,
    txHash: txResult?.txnHash,
  });
};

async function main() {
  new AcpClient({
    acpContractClient: await AcpContractClientV2.build(
      WHITELISTED_WALLET_PRIVATE_KEY,
      SELLER_ENTITY_ID,
      SELLER_AGENT_WALLET_ADDRESS,
      config,
    ),
    onNewTask,
  });
}

main();