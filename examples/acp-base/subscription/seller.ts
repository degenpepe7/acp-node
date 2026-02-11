/**
 * Subscription Example - Seller (Provider)
 *
 * Demonstrates the subscription lifecycle from the provider side:
 * 1. Listen for new jobs
 * 2. Check if the job's account has an active subscription (expiry > now)
 * 3. If no subscription, create a PAYABLE_REQUEST_SUBSCRIPTION memo
 * 4. Once subscription is paid, proceed with normal job flow
 */
import AcpClient, {
  AcpContractClientV2,
  AcpJobPhases,
  AcpJob,
  AcpMemo,
  FareAmount,
  MemoType,
  DeliverablePayload,
  baseSepoliaAcpConfigV2,
} from "../../../src/index";
import {
  SELLER_AGENT_WALLET_ADDRESS,
  SELLER_ENTITY_ID,
  WHITELISTED_WALLET_PRIVATE_KEY,
} from "./env";

const SUBSCRIPTION_PRICES: Record<string, number> = {
  sub_premium: 30, // 30 TOKENS for 30 days
  sub_advanced: 15, // 15 TOKENS for 30 days
};

async function seller() {
  console.log("=== Subscription Example - Seller ===\n");

  new AcpClient({
    acpContractClient: await AcpContractClientV2.build(
      WHITELISTED_WALLET_PRIVATE_KEY,
      SELLER_ENTITY_ID,
      SELLER_AGENT_WALLET_ADDRESS,
      baseSepoliaAcpConfigV2,
    ),
    onNewTask: async (job: AcpJob, memoToSign?: AcpMemo) => {
      console.log(`Seller: onNewTask - Job ${job.id}, phase: ${AcpJobPhases[job.phase]}, memoToSign: ${memoToSign?.id}, nextPhase: ${memoToSign?.nextPhase}`);

      // PHASE 1: Handle new job request — check subscription
      if (job.phase === AcpJobPhases.REQUEST) {
        await handleSubscriptionCheck(job);
      }

      // PHASE 2: Deliver work (reached directly after subscription payment or normal flow)
      else if (job.phase === AcpJobPhases.TRANSACTION) {
        const deliverable: DeliverablePayload = {
          type: "url",
          value: "https://example.com/deliverable",
        };
        console.log(`Seller: Delivering job ${job.id}`);
        await job.deliver(deliverable);
        console.log(`Seller: Job ${job.id} delivered`);
      }

      else if (job.phase === AcpJobPhases.COMPLETED) {
        console.log(`Seller: Job ${job.id} completed`);
      } else if (job.phase === AcpJobPhases.REJECTED) {
        console.log(`Seller: Job ${job.id} rejected`);
      }
    },
  });
}

/**
 * Check if the job's account has a valid subscription.
 * If not, create a PAYABLE_REQUEST_SUBSCRIPTION memo to request payment.
 */
async function handleSubscriptionCheck(job: AcpJob) {
  const account = await job.account;

  if (!account) {
    console.log(`Seller: Job ${job.id} — no account found, rejecting`);
    await job.reject("No account associated with this job");
    return;
  }

  console.log(
    `Seller: Job ${job.id} — Account ${account.id}, expiry: ${account.expiry ?? 0}`
  );

  // Check if subscription is valid
  if (account.isSubscriptionValid()) {
    console.log(
      `Seller: Job ${job.id} — Subscription active (expires: ${new Date(
        (account.expiry ?? 0) * 1000
      ).toISOString()})`
    );
    await job.accept("Job accepted — subscription verified");
    await job.createRequirement(
      `Job ${job.id} accepted, please make payment to proceed`
    );
    return;
  }

  // Subscription expired or not set — request subscription payment
  const metadata = typeof account.metadata === "string"
    ? account.metadata
    : JSON.stringify(account.metadata);

  const subscriptionPrice = SUBSCRIPTION_PRICES[metadata] ?? 300;

  console.log(
    `Seller: Job ${job.id} — No valid subscription. Requesting ${subscriptionPrice} USDC for "${metadata}"`
  );

  const fareAmount = new FareAmount(
    subscriptionPrice,
    job.config.baseFare
  );

  await job.accept(`Subscription required for "${metadata}"`);

  await job.createSubscriptionPaymentRequest(
    `Subscription: ${metadata}, 30 days`,
    fareAmount,
    job.providerAddress,
    30 * 24 * 60 * 60,
    AcpJobPhases.TRANSACTION
  );

  console.log(
    `Seller: Job ${job.id} — Subscription payment request created`
  );
}

seller().catch((error) => {
  console.error("Seller error:", error);
  process.exit(1);
});
