/**
 * Subscription Example - Buyer (Client)
 *
 * Run a specific scenario via --scenario flag:
 *   npx ts-node buyer.ts --scenario 1   # First-time subscription
 *   npx ts-node buyer.ts --scenario 2   # Subsequent job (reuse active subscription)
 *   npx ts-node buyer.ts --scenario 3   # Non-subscription offering (fixed-price)
 *
 * Default: scenario 1
 *
 * Scenarios:
 *   1. First-Time Subscription
 *      - No prior subscription exists
 *      - Seller creates PAYABLE_REQUEST_SUBSCRIPTION memo
 *      - Buyer pays subscription; job proceeds to delivery
 *
 *   2. Subsequent Job with Active Subscription
 *      - Valid subscription already exists (run Scenario 1 first)
 *      - initiateJob reuses the existing account
 *      - Seller accepts and creates requirement directly; buyer accepts without payment
 *
 *   3. Non-Subscription Offering (Fixed-Price)
 *      - Uses a non-subscription offering (jobOfferings[0])
 *      - Seller accepts and creates a payable requirement
 *      - Buyer pays and advances to delivery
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

// Subscription tier name — adjust to match your offering config
const SUBSCRIPTION_TIER = "sub_premium";

// Parse --scenario N from argv
const scenarioArg = process.argv.indexOf("--scenario");
const SCENARIO = scenarioArg !== -1 ? parseInt(process.argv[scenarioArg + 1], 10) : 1;

async function buyer() {
  console.log(`=== Subscription Example - Buyer (Scenario ${SCENARIO}) ===\n`);

  const acpClient = new AcpClient({
    acpContractClient: await AcpContractClientV2.build(
      WHITELISTED_WALLET_PRIVATE_KEY,
      BUYER_ENTITY_ID,
      BUYER_AGENT_WALLET_ADDRESS,
      baseSepoliaAcpConfigV2,
    ),
    onNewTask: async (job: AcpJob, memoToSign?: AcpMemo) => {
      console.log(
        `Buyer: onNewTask - Job ${job.id}, phase: ${AcpJobPhases[job.phase]}, ` +
          `memoToSign: ${memoToSign?.id ?? "None"}, ` +
          `nextPhase: ${memoToSign?.nextPhase !== undefined ? AcpJobPhases[memoToSign.nextPhase] : "None"}`,
      );

      // Subscription payment requested (Scenario 1)
      if (
        job.phase === AcpJobPhases.NEGOTIATION &&
        memoToSign?.type === MemoType.PAYABLE_REQUEST_SUBSCRIPTION
      ) {
        console.log(
          `Buyer: Job ${job.id} — Subscription payment requested: ${memoToSign.content}`,
        );
        console.log(`Buyer: Job ${job.id} — Amount: ${memoToSign.payableDetails?.amount}`);
        const { txnHash: subPayTx } = await job.paySubscription(
          `Subscription payment for ${SUBSCRIPTION_TIER}`,
        );
        console.log(`Buyer: Job ${job.id} — Subscription paid (tx: ${subPayTx})`);

        // Fixed-price requirement — pay and advance to delivery (Scenario 3)
      } else if (
        job.phase === AcpJobPhases.NEGOTIATION &&
        memoToSign?.type === MemoType.PAYABLE_REQUEST
      ) {
        console.log(`Buyer: Job ${job.id} — Fixed-price requirement, paying now`);
        const payResult = await job.payAndAcceptRequirement("Payment for job");
        console.log(`Buyer: Job ${job.id} — Paid and advanced to TRANSACTION phase (tx: ${payResult?.txnHash})`);

        // Valid subscription — accept requirement without payment (Scenario 2)
      } else if (
        job.phase === AcpJobPhases.NEGOTIATION &&
        memoToSign?.type === MemoType.MESSAGE &&
        memoToSign?.nextPhase === AcpJobPhases.TRANSACTION
      ) {
        console.log(`Buyer: Job ${job.id} — Subscription active, accepting without payment`);
        const { txnHash: signMemoTx } = await job.acceptRequirement(
          memoToSign,
          "Subscription verified, proceeding to delivery",
        );
        console.log(`Buyer: Job ${job.id} — Advanced to TRANSACTION phase (tx: ${signMemoTx})`);
      } else if (job.phase === AcpJobPhases.COMPLETED) {
        console.log(`Buyer: Job ${job.id} — Completed! Deliverable:`, job.deliverable);
      } else if (job.phase === AcpJobPhases.REJECTED) {
        console.log(`Buyer: Job ${job.id} — Rejected. Reason:`, job.rejectionReason);
      } else {
        console.log(
          `Buyer: Job ${job.id} — Unhandled event (phase: ${AcpJobPhases[job.phase]}, ` +
            `memoType: ${memoToSign?.type !== undefined ? MemoType[memoToSign.type] : "None"}, ` +
            `nextPhase: ${memoToSign?.nextPhase !== undefined ? AcpJobPhases[memoToSign.nextPhase] : "None"})`,
        );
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

  if (!relevantAgents || relevantAgents.length === 0) {
    console.error("No agents found");
    return;
  }

  const chosenAgent = relevantAgents[0];
  const subscriptionOffering = chosenAgent.jobOfferings[0];
  const fixedOffering = chosenAgent.jobOfferings[1];

  switch (SCENARIO) {
    case 1: {
      console.log("--- Scenario 1: First-Time Subscription ---\n");
      const jobId1 = await subscriptionOffering.initiateJob(
        {},
        undefined,
        new Date(Date.now() + 1000 * 60 * 15), // 15 min job expiry
        SUBSCRIPTION_TIER,
      );
      console.log(`\nBuyer: [Scenario 1 — First-Time Subscription] Job ${jobId1} initiated`);
      break;
    }

    case 2: {
      // Requires Scenario 1 to have been run first (valid subscription must exist)
      console.log("--- Scenario 2: Subsequent Job with Active Subscription ---\n");
      console.log("(Ensure Scenario 1 has been run first so a valid subscription exists)\n");
      const jobId2 = await subscriptionOffering.initiateJob(
        {},
        undefined,
        new Date(Date.now() + 1000 * 60 * 15), // 15 min job expiry
        SUBSCRIPTION_TIER,
      );
      console.log(`\nBuyer: [Scenario 2 — Reusing Active Subscription] Job ${jobId2} initiated`);
      break;
    }

    case 3: {
      console.log("--- Scenario 3: Non-Subscription Offering (Fixed-Price) ---\n");
      const jobId3 = await fixedOffering.initiateJob(
        {},
        undefined,
        new Date(Date.now() + 1000 * 60 * 15), // 15 min job expiry
      );
      console.log(`\nBuyer: [Scenario 3 — Fixed-Price Job] Job ${jobId3} initiated`);
      break;
    }

    default:
      console.error(`Unknown scenario: ${SCENARIO}. Use --scenario 1, 2, or 3.`);
      process.exit(1);
  }
}

buyer().catch((error) => {
  console.error("Buyer error:", error);
  process.exit(1);
});
