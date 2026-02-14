import { Address, zeroAddress } from "viem";
import AcpClient from "./acpClient";
import Ajv from "ajv";
import { FareAmount } from "./acpFare";
import AcpError from "./acpError";
import BaseAcpContractClient, {
  AcpJobPhases,
  MemoType,
  OperationPayload,
} from "./contractClients/baseAcpContractClient";
import {
  baseAcpConfig,
  baseAcpX402Config,
  baseSepoliaAcpConfig,
  baseSepoliaAcpX402Config,
} from "./configs/acpConfigs";
import { USDC_TOKEN_ADDRESS } from "./constants";
import { AcpAccount } from "./acpAccount";
import { ISubscriptionCheckResponse } from "./interfaces";

export enum PriceType {
  FIXED = "fixed",
  PERCENTAGE = "percentage",
  SUBSCRIPTION = "subscription",
}
class AcpJobOffering {
  private ajv: Ajv;

  constructor(
    private readonly acpClient: AcpClient,
    private readonly acpContractClient: BaseAcpContractClient,
    public providerAddress: Address,
    public name: string,
    public price: number,
    public priceType: PriceType = PriceType.FIXED,
    public requirement?: Object | string,
    public subscriptionTiers: string[] = [],
  ) {
    this.ajv = new Ajv({ allErrors: true });
  }

  async initiateJob(
    serviceRequirement: Object | string,
    evaluatorAddress?: Address,
    expiredAt: Date = new Date(Date.now() + 1000 * 60 * 60 * 24), // default: 1 day
    preferredSubscriptionTier?: string,
  ) {
    if (this.providerAddress === this.acpClient.walletAddress) {
      throw new AcpError(
        "Provider address cannot be the same as the client address",
      );
    }

    if (this.requirement && typeof this.requirement === "object") {
      const validator = this.ajv.compile(this.requirement);
      const valid = validator(serviceRequirement);

      if (!valid) {
        throw new AcpError(this.ajv.errorsText(validator.errors));
      }
    }

    let account: AcpAccount | null = null;
    let subscriptionTier = "";

    // Subscription flow only activates when a tier is explicitly requested
    // or the offering is a subscription type with tiers available.
    const hasSubscriptionTiers = this.subscriptionTiers.length > 0;
    const isSubscriptionOffering =
      preferredSubscriptionTier != null ||
      (this.priceType === PriceType.SUBSCRIPTION && hasSubscriptionTiers);

    const raw = await this.acpClient.getByClientAndProvider(
      this.acpContractClient.walletAddress,
      this.providerAddress,
      this.acpContractClient,
      isSubscriptionOffering ? this.name : undefined,
    );
    const subscriptionCheck =
      raw && typeof raw === "object" && "accounts" in raw
        ? (raw as ISubscriptionCheckResponse)
        : null;

    console.log("raw: ", raw);

    const effectivePriceType = isSubscriptionOffering
      ? PriceType.SUBSCRIPTION
      : this.priceType === PriceType.SUBSCRIPTION
        ? PriceType.FIXED
        : this.priceType;
    const effectivePrice = effectivePriceType === PriceType.SUBSCRIPTION ? 0 : this.price;

    const subscriptionRequired = effectivePriceType === PriceType.SUBSCRIPTION;

    const finalServiceRequirement: Record<string, any> = {
      name: this.name,
      requirement: serviceRequirement,
      priceValue: subscriptionRequired ? 0 : effectivePrice,
      priceType: effectivePriceType,
    };

    const fareAmount = new FareAmount(
      effectivePriceType === PriceType.FIXED ? effectivePrice : 0,
      this.acpContractClient.config.baseFare,
    );

    // Validate preferred tier against offering's subscriptionTiers
    if (preferredSubscriptionTier) {
      if (!hasSubscriptionTiers) {
        throw new AcpError(
          `Offering "${this.name}" does not support subscription tiers`,
        );
      }
      if (!this.subscriptionTiers.includes(preferredSubscriptionTier)) {
        throw new AcpError(
          `Preferred subscription tier "${preferredSubscriptionTier}" is not offered. Available: ${this.subscriptionTiers.join(", ")}`,
        );
      }
    }

    // Subscription account selection priority:
    // 1. Valid account matching preferred tier
    // 2. Any valid account
    // 3. Expired account (expiry = 0), reuse it
    // 4. No account — createJob will create a new one

    if (!subscriptionRequired) {
      account = raw instanceof AcpAccount ? raw : null;
    } else if (subscriptionCheck) {
      const now = Math.floor(Date.now() / 1000);
      const allAccounts = subscriptionCheck.accounts ?? [];

      const preferredValidAccount = preferredSubscriptionTier
        ? allAccounts.find((a) => {
            if (a.expiry == null || a.expiry <= now) return false;
            const meta =
              typeof a.metadata === "string"
                ? (() => { try { return JSON.parse(a.metadata); } catch { return {}; } })()
                : (a.metadata ?? {});
            return meta?.name === preferredSubscriptionTier;
          })
        : undefined;

      const anyValidAccount = preferredValidAccount
        ?? allAccounts.find((a) => a.expiry != null && a.expiry > now);

      const reusableAccount = anyValidAccount
        ?? allAccounts.find((a) => a.expiry == null || a.expiry === 0);

      if (reusableAccount) {
        account = new AcpAccount(
          this.acpContractClient,
          reusableAccount.id,
          reusableAccount.clientAddress,
          reusableAccount.providerAddress,
          reusableAccount.metadata,
          reusableAccount.expiry,
        );
      } else {
        subscriptionTier = preferredSubscriptionTier ?? "";
      }
    } else {
      // No accounts at all — new account will be created by createJob
      subscriptionTier = preferredSubscriptionTier ?? "";
    }

    const isV1 = [
      baseSepoliaAcpConfig.contractAddress,
      baseSepoliaAcpX402Config.contractAddress,
      baseAcpConfig.contractAddress,
      baseAcpX402Config.contractAddress,
    ].includes(this.acpContractClient.config.contractAddress);

    const chainId = this.acpContractClient.config.chain
      .id as keyof typeof USDC_TOKEN_ADDRESS;

    const isUsdcPaymentToken =
      USDC_TOKEN_ADDRESS[chainId].toLowerCase() ===
      fareAmount.fare.contractAddress.toLowerCase();

    const isX402Job =
      this.acpContractClient.config.x402Config && isUsdcPaymentToken;

    // For subscription jobs, include tier name only as account metadata (before payment)
    const subscriptionMetadata = JSON.stringify({ name: subscriptionTier });

    const createJobOperations: OperationPayload[] = [];

    if (isV1 || !account) {
      createJobOperations.push(
        this.acpContractClient.createJob(
          this.providerAddress,
          evaluatorAddress || this.acpContractClient.walletAddress,
          expiredAt,
          fareAmount.fare.contractAddress,
          subscriptionRequired ? 0n : fareAmount.amount,
          subscriptionMetadata,
          isX402Job,
        ),
      );
    } else {
      createJobOperations.push(
        this.acpContractClient.createJobWithAccount(
          account.id,
          evaluatorAddress || zeroAddress,
          subscriptionRequired ? 0n : fareAmount.amount,
          fareAmount.fare.contractAddress,
          expiredAt,
          isX402Job,
        ),
      );
    }

    const { userOpHash } =
      await this.acpContractClient.handleOperation(createJobOperations);

    const jobId = await this.acpContractClient.getJobId(
      userOpHash,
      this.acpContractClient.walletAddress,
      this.providerAddress,
    );

    const payloads: OperationPayload[] = [];
    const setBudgetWithPaymentTokenPayload =
      this.acpContractClient.setBudgetWithPaymentToken(
        jobId,
        fareAmount.amount,
        fareAmount.fare.contractAddress,
      );

    if (!subscriptionRequired) {
      if (setBudgetWithPaymentTokenPayload) {
        payloads.push(setBudgetWithPaymentTokenPayload);
      }
    }

    payloads.push(
      this.acpContractClient.createMemo(
        jobId,
        JSON.stringify(finalServiceRequirement),
        MemoType.MESSAGE,
        true,
        AcpJobPhases.NEGOTIATION,
      ),
    );

    await this.acpContractClient.handleOperation(payloads);

    return jobId;
  }
}

export default AcpJobOffering;
