import AcpClient, {
    AcpContractClientV2,
    AcpJobPhases,
    AcpJob,
    AcpMemo,
    AcpAgentSort,
    AcpGraduationStatus,
    AcpOnlineStatus,
    baseSepoliaAcpConfigV2,
} from "@virtuals-protocol/acp-node";
import {
    BUYER_AGENT_WALLET_ADDRESS,
    WHITELISTED_WALLET_PRIVATE_KEY,
    BUYER_ENTITY_ID,
    SELLER_AGENT_WALLET_ADDRESS
} from "./env";

async function buyer() {
    const acpClient = new AcpClient({
        acpContractClient: await AcpContractClientV2.build(
            // WHITELISTED_WALLET_PRIVATE_KEY,
            // BUYER_ENTITY_ID,
            // BUYER_AGENT_WALLET_ADDRESS,
            // baseSepoliaAcpConfigV2,
            "0x527f9a9ce88a8d60970f5de1115576bf3c4e660fac3fd6c3543959196f7adc3c",
        1,
        "0xA5fa43eb6f2BfBFCE26EEBbb04946bA9434D002c",
        baseSepoliaAcpConfigV2
        ),
        onNewTask: async (job: AcpJob, memoToSign?: AcpMemo) => {
            if (
                job.phase === AcpJobPhases.NEGOTIATION &&
                memoToSign?.nextPhase === AcpJobPhases.TRANSACTION
            ) {
                console.log(`Paying for job ${job.id}`);
                await job.payAndAcceptRequirement();
                console.log(`Job ${job.id} paid`);
            } else if (
                job.phase === AcpJobPhases.TRANSACTION &&
                memoToSign?.nextPhase === AcpJobPhases.REJECTED
            ) {
                console.log(`Signing job ${job.id} rejection memo, rejection reason: ${memoToSign?.content}`);
                await memoToSign?.sign(true, "Accepts job rejection")
                console.log(`Job ${job.id} rejection memo signed`);
            } else if (job.phase === AcpJobPhases.COMPLETED) {
                console.log(`Job ${job.id} completed, received deliverable:`, job.deliverable);
            } else if (job.phase === AcpJobPhases.REJECTED) {
                console.log(`Job ${job.id} rejected by seller`);
            }
        }
    });

    // Browse available agents based on a keyword
    const relevantAgents = await acpClient.browseAgents(
        `0x694408849B908d054314516B10c98c2Ed8AFb855`,
        {
            sort_by: [AcpAgentSort.SUCCESSFUL_JOB_COUNT],
            top_k: 5,
            graduationStatus: AcpGraduationStatus.ALL,
            onlineStatus: AcpOnlineStatus.ALL,
        }
    );

    console.log("Relevant agents:", relevantAgents);

    // Pick one of the agents based on your criteria (in this example we just pick the first one)
    const chosenAgent = relevantAgents[0];

    // console.log("chosenAgent: ", chosenAgent);
    // Pick one of the service offerings based on your criteria (in this example we just pick the first one)
    const chosenJobOffering = chosenAgent.jobOfferings[0];

    console.log("chosenJobOffering:", chosenJobOffering);

    const jobId = await chosenJobOffering.initiateJob(
        { "<your_schema_field>": "<your_schema_value>" },
        BUYER_AGENT_WALLET_ADDRESS, // evaluator address
        new Date(Date.now() + 1000 * 60 * 60 * 24) // expiredAt
    );

    console.log(`Job ${jobId} initiated`);
}

buyer();
