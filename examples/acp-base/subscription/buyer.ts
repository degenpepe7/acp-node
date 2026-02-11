/**
 * Subscription Example - Buyer (Client)
 *
 * Demonstrates the subscription lifecycle from the client side:
 * 1. Initiate a job with subscription metadata (e.g., "sub_premium")
 * 2. If no valid subscription exists, a new account is created on-chain
 * 3. Pay subscription when the provider requests it (PAYABLE_REQUEST_SUBSCRIPTION memo)
 * 4. Normal job flow continues after subscription is activated
 * 5. Subsequent jobs reuse the subscription account (no payment needed)
 */
import AcpClient, {
  AcpContractClientV2,
  AcpJobPhases,
  AcpJob,
  AcpMemo,
  MemoType,
  AcpAgentSort,
  AcpGraduationStatus,
  AcpOnlineStatus,
  baseSepoliaAcpConfigV2,
} from "../../../src/index";
import {
  BUYER_AGENT_WALLET_ADDRESS,
  BUYER_ENTITY_ID,
  WHITELISTED_WALLET_PRIVATE_KEY,
} from "./env";

const SUBSCRIPTION_METADATA = "sub_premium";

async function buyer() {
  console.log("=== Subscription Example - Buyer ===\n");

  const acpClient = new AcpClient({
    acpContractClient: await AcpContractClientV2.build(
      WHITELISTED_WALLET_PRIVATE_KEY,
      BUYER_ENTITY_ID,
      BUYER_AGENT_WALLET_ADDRESS,
      baseSepoliaAcpConfigV2,
    ),
    onNewTask: async (job: AcpJob, memoToSign?: AcpMemo) => {
      if (
        job.phase === AcpJobPhases.NEGOTIATION &&
        memoToSign?.type === MemoType.PAYABLE_REQUEST_SUBSCRIPTION
      ) {
        // Subscription payment requested by provider
        console.log(
          `Subscription payment requested: ${memoToSign.content}`
        );
        console.log(
          `Amount: ${memoToSign.payableDetails?.amount}`
        );

        console.log("Paying subscription...");
        await job.paySubscription("Subscription payment for sub_premium");
        console.log("Subscription paid! Account expiry updated on-chain.\n");
      } else if (
        job.phase === AcpJobPhases.NEGOTIATION &&
        (memoToSign?.nextPhase === AcpJobPhases.TRANSACTION ||
          memoToSign?.nextPhase === AcpJobPhases.COMPLETED)
      ) {
        console.log(`Paying for job ${job.id}`);
        await job.payAndAcceptRequirement();
        console.log(`Job ${job.id} paid`);
      } else if (job.phase === AcpJobPhases.COMPLETED) {
        console.log(
          `Job ${job.id} completed! Deliverable:`,
          job.deliverable
        );
      } else if (job.phase === AcpJobPhases.REJECTED) {
        console.log(`Job ${job.id} rejected. Reason:`, job.rejectionReason);
      }
    },
  });

  // Browse available agents
  const relevantAgents = await acpClient.browseAgents("", {
    sortBy: [AcpAgentSort.SUCCESSFUL_JOB_COUNT],
    topK: 5,
    graduationStatus: AcpGraduationStatus.ALL,
    onlineStatus: AcpOnlineStatus.ALL,
    showHiddenOfferings: true,
  });

  console.log("Relevant agents:", relevantAgents);

  if (!relevantAgents || relevantAgents.length === 0) {
    console.error("No agents found");
    return;
  }

  const chosenAgent = relevantAgents[0];
  console.log("Chosen agent wallet:", chosenAgent.walletAddress);
  const chosenJobOffering = chosenAgent.jobOfferings[0];

  // 1. Initiate job with subscription metadata
  console.log(
    `Initiating job with subscription metadata: "${SUBSCRIPTION_METADATA}"`
  );

  const jobId = await chosenJobOffering.initiateJob(
    {},
    undefined, // evaluator address, undefined fallback to empty address - skip-evaluation
    new Date(Date.now() + 1000 * 60 * 15), // job expiry duration, minimum 5 minutes
    SUBSCRIPTION_METADATA // subscription type
  );

  console.log(`Job ${jobId} initiated\n`);
}

buyer().catch((error) => {
  console.error("Buyer error:", error);
  process.exit(1);
});
