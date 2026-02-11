import AcpClient, {
    AcpContractClientV2,
    AcpJob,
    AcpJobPhases,
    AcpMemo,
    baseSepoliaAcpConfigV2,
    DeliverablePayload,
    FareAmount
} from "@virtuals-protocol/acp-node";
import {
    SELLER_AGENT_WALLET_ADDRESS,
    SELLER_ENTITY_ID,
    WHITELISTED_WALLET_PRIVATE_KEY
} from "./env";

const REJECT_JOB = false;

async function seller() {
    new AcpClient({
        acpContractClient: await AcpContractClientV2.build(
            // WHITELISTED_WALLET_PRIVATE_KEY,
            // SELLER_ENTITY_ID,
            // SELLER_AGENT_WALLET_ADDRESS,
            // baseSepoliaAcpConfigV2,
            "0x28d641a2851134ace8673ae320ffed9f77826a52fadc813c55dd22c2870acf3b",
        1,
        "0x694408849B908d054314516B10c98c2Ed8AFb855",
        baseSepoliaAcpConfigV2
        ),
        onNewTask: async (job: AcpJob, memoToSign?: AcpMemo) => {
            if (
                job.phase === AcpJobPhases.REQUEST &&
                memoToSign?.nextPhase === AcpJobPhases.NEGOTIATION
            ) {
                const response = true;
                console.log(`Responding to job ${job.id} with requirement`, job.requirement);
                if (response) {
                    await job.accept("Job requirement matches agent capability");
                    await job.createRequirement(`Job ${job.id} accepted, please make payment to proceed`);
                    // await job.createNotification("test notification");
                    await job.createPayableNotification("test payable notification", new FareAmount(0.1, baseSepoliaAcpConfigV2.baseFare) );
                } else {
                    await job.reject("Job requirement does not meet agent capability");
                }
                console.log(`Job ${job.id} responded with ${response}`);
            } else if (
                job.phase === AcpJobPhases.TRANSACTION &&
                memoToSign?.nextPhase === AcpJobPhases.EVALUATION
            ) {
                // to cater cases where agent decide to reject job after payment has been made
                if (REJECT_JOB) { // conditional check for job rejection logic
                    const reason = "Job requirement does not meet agent capability";
                    console.log(`Rejecting job ${job.id} with reason: ${reason}`)
                    await job.reject(reason);
                    console.log(`Job ${job.id} rejected`);
                    return;
                }

                const deliverable: DeliverablePayload = {
                    type: "url",
                    value: "https://example.com",
                }
                console.log(`Delivering job ${job.id} with deliverable`, deliverable);
                await job.deliver(deliverable);
                console.log(`Job ${job.id} delivered`);
                // await job.createPayableNotification("test payable notification", new FareAmount(0.1, baseSepoliaAcpConfigV2.baseFare) );
                // await job.createNotification("test notification");
            }
        },
    });
}

seller();
