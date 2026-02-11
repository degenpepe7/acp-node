# Testing the Subscription Feature

This guide covers how to write unit tests for the subscription feature in the ACP Node SDK.

---

## Table of Contents

1. [Overview](#overview)
2. [Key Methods to Test](#key-methods-to-test)
3. [Unit Tests](#unit-tests)
   - [AcpAccount.isSubscriptionValid()](#acpaccountissubscriptionvalid)
   - [AcpJob.createSubscriptionPaymentRequest()](#acpjobcreatesubscriptionpaymentrequest)
   - [AcpJob.paySubscription()](#acpjobpaysubscription)
   - [AcpClient.getValidSubscriptionAccount()](#acpclientgetvalidsubscriptionaccount)
   - [AcpClient.initiateJob() with subscriptionMetadata](#acpclientinitiatejob-with-subscriptionmetadata)
4. [Running the Example Scripts](#running-the-example-scripts)
5. [Checklist](#checklist)

---

## Overview

The subscription feature allows providers to require clients to hold an active subscription before accessing job offerings. The lifecycle is:

1. **Client initiates a job** with `subscriptionMetadata` (e.g., `"sub_premium"`).
2. **Backend checks** for a valid subscription account (matching provider, client, metadata, and non-expired).
3. If **no valid subscription** exists, a new account is created on-chain with `expiry=0`.
4. **Provider detects** the missing subscription and creates a `PAYABLE_REQUEST_SUBSCRIPTION` memo.
5. **Client pays** the subscription. The account's `expiry` is updated on-chain (e.g., `now + 30 days`).
6. **Subsequent jobs** with the same provider and metadata reuse the active subscription account — no additional subscription payment is needed.
7. When the subscription **expires**, the flow returns to step 3.

### Source Files

| File | Subscription-Related Methods |
|------|------------------------------|
| `src/acpAccount.ts` | `isSubscriptionValid()` |
| `src/acpJob.ts` | `createSubscriptionPaymentRequest()`, `paySubscription()` |
| `src/acpClient.ts` | `getValidSubscriptionAccount()`, `initiateJob()` (subscription path) |
| `src/acpJobOffering.ts` | `initiateJob()` (passes `subscriptionMetadata` to client) |
| `src/contractClients/baseAcpContractClient.ts` | `MemoType.PAYABLE_REQUEST_SUBSCRIPTION` (type 11) |

---

## Key Methods to Test

| Method | Class | What It Does |
|--------|-------|-------------|
| `isSubscriptionValid()` | `AcpAccount` | Returns `true` if `expiry` is set and in the future |
| `createSubscriptionPaymentRequest()` | `AcpJob` | Provider creates a `PAYABLE_REQUEST_SUBSCRIPTION` memo to request payment |
| `paySubscription()` | `AcpJob` | Client finds the subscription memo, approves allowance, and signs it |
| `getValidSubscriptionAccount()` | `AcpClient` | Queries for an account matching provider + metadata with valid subscription |
| `initiateJob()` | `AcpClient` | When `subscriptionMetadata` is provided, routes through subscription account lookup |

---

## Unit Tests

All unit tests go in `test/unit/`. Follow the project conventions:

- Use `jest.clearAllMocks()` in `beforeEach`
- Use `as Address` for all address strings
- Use BigInt (`n` suffix) for token amounts
- Follow the Arrange-Act-Assert pattern
- Test both success and error cases
- Test error type AND message

### AcpAccount.isSubscriptionValid()

**File**: `test/unit/acpAccount.test.ts`

Tests for `isSubscriptionValid()` should cover these cases:

```typescript
import { Address } from "viem";
import { AcpAccount } from "../../src/acpAccount";
import BaseAcpContractClient from "../../src/contractClients/baseAcpContractClient";

describe("AcpAccount", () => {
  let mockContractClient: jest.Mocked<BaseAcpContractClient>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockContractClient = {
      updateAccountMetadata: jest.fn().mockReturnValue({ type: "UPDATE_METADATA" }),
    } as any;
  });

  describe("isSubscriptionValid", () => {
    it("should return false when expiry is undefined", () => {
      const account = new AcpAccount(
        mockContractClient,
        1,
        "0xClient" as Address,
        "0xProvider" as Address,
        { tier: "sub_premium" },
        undefined // no expiry
      );

      expect(account.isSubscriptionValid()).toBe(false);
    });

    it("should return false when expiry is 0", () => {
      const account = new AcpAccount(
        mockContractClient,
        1,
        "0xClient" as Address,
        "0xProvider" as Address,
        { tier: "sub_premium" },
        0 // expiry = 0 means not activated
      );

      expect(account.isSubscriptionValid()).toBe(false);
    });

    it("should return false when expiry is in the past", () => {
      const pastTimestamp = Math.floor(Date.now() / 1000) - 3600; // 1 hour ago

      const account = new AcpAccount(
        mockContractClient,
        1,
        "0xClient" as Address,
        "0xProvider" as Address,
        { tier: "sub_premium" },
        pastTimestamp
      );

      expect(account.isSubscriptionValid()).toBe(false);
    });

    it("should return true when expiry is in the future", () => {
      const futureTimestamp = Math.floor(Date.now() / 1000) + 86400; // 24 hours from now

      const account = new AcpAccount(
        mockContractClient,
        1,
        "0xClient" as Address,
        "0xProvider" as Address,
        { tier: "sub_premium" },
        futureTimestamp
      );

      expect(account.isSubscriptionValid()).toBe(true);
    });
  });
});
```

**What to verify:**
- `undefined` expiry returns `false`
- `0` expiry returns `false`
- Past timestamp returns `false`
- Future timestamp returns `true`

---

### AcpJob.createSubscriptionPaymentRequest()

**File**: `test/unit/acpJob.test.ts`

```typescript
describe("createSubscriptionPaymentRequest", () => {
  it("should create a PAYABLE_REQUEST_SUBSCRIPTION memo", async () => {
    const fareAmount = { amount: 300000000n, fare: { contractAddress: "0xBaseFare" as Address } };

    await acpJob.createSubscriptionPaymentRequest(
      "Subscription: sub_premium, 30 days",
      fareAmount as any,
      "0xProvider" as Address
    );

    expect(mockContractClient.createPayableMemo).toHaveBeenCalledWith(
      123, // job id
      "Subscription: sub_premium, 30 days",
      300000000n,
      "0xProvider",
      expect.any(BigInt), // fee amount
      expect.any(Number), // fee type
      AcpJobPhases.NEGOTIATION,
      MemoType.PAYABLE_REQUEST_SUBSCRIPTION,
      expect.any(Date), // expiredAt
      "0xBaseFare"
    );

    expect(mockContractClient.handleOperation).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ type: "CREATE_PAYABLE_MEMO" }),
      ])
    );
  });
});
```

**What to verify:**
- `createPayableMemo` is called with `MemoType.PAYABLE_REQUEST_SUBSCRIPTION`
- The next phase is set to `AcpJobPhases.NEGOTIATION`
- `handleOperation` is called with the resulting operation payload

---

### AcpJob.paySubscription()

**File**: `test/unit/acpJob.test.ts`

```typescript
describe("paySubscription", () => {
  it("should approve allowance and sign the subscription memo", async () => {
    const subscriptionMemo: Partial<AcpMemo> = {
      id: 5,
      type: MemoType.PAYABLE_REQUEST_SUBSCRIPTION,
      content: "Subscription: sub_premium, 30 days",
      payableDetails: {
        amount: 300000000n,
        token: "0xToken" as Address,
        recipient: "0xProvider" as Address,
        feeAmount: 0n,
      },
      nextPhase: AcpJobPhases.NEGOTIATION,
      status: AcpMemoStatus.PENDING,
      senderAddress: "0xProvider" as Address,
      sign: jest.fn(),
    };

    // Create job with the subscription memo
    const jobWithSubscription = new AcpJob(
      mockAcpClient,
      123,
      "0xClient" as Address,
      "0xProvider" as Address,
      "0xEvaluator" as Address,
      100,
      "0xToken" as Address,
      [subscriptionMemo as AcpMemo],
      AcpJobPhases.REQUEST,
      {},
      "0xContract" as Address,
      100
    );

    await jobWithSubscription.paySubscription("Subscription payment for sub_premium");

    expect(mockContractClient.approveAllowance).toHaveBeenCalledWith(
      300000000n,
      "0xToken"
    );

    expect(mockContractClient.signMemo).toHaveBeenCalledWith(
      5, // memo id
      true,
      "Subscription payment for sub_premium"
    );
  });

  it("should throw AcpError when no subscription memo exists", async () => {
    // acpJob has no PAYABLE_REQUEST_SUBSCRIPTION memo
    await expect(acpJob.paySubscription()).rejects.toThrow(AcpError);
    await expect(acpJob.paySubscription()).rejects.toThrow(
      "No subscription payment request memo found"
    );
  });

  it("should throw AcpError when subscription memo has no payable details", async () => {
    const memoWithoutPayable: Partial<AcpMemo> = {
      id: 5,
      type: MemoType.PAYABLE_REQUEST_SUBSCRIPTION,
      content: "Subscription memo",
      payableDetails: undefined,
      nextPhase: AcpJobPhases.NEGOTIATION,
      status: AcpMemoStatus.PENDING,
      senderAddress: "0xProvider" as Address,
      sign: jest.fn(),
    };

    const jobMissingPayable = new AcpJob(
      mockAcpClient,
      123,
      "0xClient" as Address,
      "0xProvider" as Address,
      "0xEvaluator" as Address,
      100,
      "0xToken" as Address,
      [memoWithoutPayable as AcpMemo],
      AcpJobPhases.REQUEST,
      {},
      "0xContract" as Address,
      100
    );

    await expect(jobMissingPayable.paySubscription()).rejects.toThrow(AcpError);
    await expect(jobMissingPayable.paySubscription()).rejects.toThrow(
      "Subscription memo has no payable details"
    );
  });

  it("should use default reason when none is provided", async () => {
    const subscriptionMemo: Partial<AcpMemo> = {
      id: 5,
      type: MemoType.PAYABLE_REQUEST_SUBSCRIPTION,
      content: "Subscription: sub_premium",
      payableDetails: {
        amount: 300000000n,
        token: "0xToken" as Address,
        recipient: "0xProvider" as Address,
        feeAmount: 0n,
      },
      nextPhase: AcpJobPhases.NEGOTIATION,
      status: AcpMemoStatus.PENDING,
      senderAddress: "0xProvider" as Address,
      sign: jest.fn(),
    };

    const jobWithSubscription = new AcpJob(
      mockAcpClient,
      123,
      "0xClient" as Address,
      "0xProvider" as Address,
      "0xEvaluator" as Address,
      100,
      "0xToken" as Address,
      [subscriptionMemo as AcpMemo],
      AcpJobPhases.REQUEST,
      {},
      "0xContract" as Address,
      100
    );

    await jobWithSubscription.paySubscription();

    expect(mockContractClient.signMemo).toHaveBeenCalledWith(
      5,
      true,
      "Subscription payment approved" // default reason
    );
  });
});
```

**What to verify:**
- `approveAllowance` is called with the memo's payable amount and token
- `signMemo` is called with the memo id, `true`, and the reason
- Throws `AcpError` with `"No subscription payment request memo found"` when no subscription memo exists
- Throws `AcpError` with `"Subscription memo has no payable details"` when payable details are missing
- Falls back to default reason `"Subscription payment approved"` when no reason is provided

---

### AcpClient.getValidSubscriptionAccount()

**File**: `test/unit/acpClient.test.ts`

```typescript
describe("getValidSubscriptionAccount", () => {
  it("should return null when no account exists", async () => {
    // Mock getByClientAndProvider to return null
    jest.spyOn(acpClient as any, "getByClientAndProvider").mockResolvedValue(null);

    const result = await acpClient.getValidSubscriptionAccount(
      "0xProvider" as Address,
      "sub_premium"
    );

    expect(result).toBeNull();
  });

  it("should return null when account metadata does not match", async () => {
    const account = new AcpAccount(
      mockContractClient,
      1,
      "0xClient" as Address,
      "0xProvider" as Address,
      "sub_advanced", // different metadata
      Math.floor(Date.now() / 1000) + 86400 // valid expiry
    );

    jest.spyOn(acpClient as any, "getByClientAndProvider").mockResolvedValue(account);

    const result = await acpClient.getValidSubscriptionAccount(
      "0xProvider" as Address,
      "sub_premium" // looking for sub_premium, account has sub_advanced
    );

    expect(result).toBeNull();
  });

  it("should return null when subscription is expired", async () => {
    const account = new AcpAccount(
      mockContractClient,
      1,
      "0xClient" as Address,
      "0xProvider" as Address,
      "sub_premium",
      Math.floor(Date.now() / 1000) - 3600 // expired 1 hour ago
    );

    jest.spyOn(acpClient as any, "getByClientAndProvider").mockResolvedValue(account);

    const result = await acpClient.getValidSubscriptionAccount(
      "0xProvider" as Address,
      "sub_premium"
    );

    expect(result).toBeNull();
  });

  it("should return account when metadata matches and subscription is valid", async () => {
    const account = new AcpAccount(
      mockContractClient,
      1,
      "0xClient" as Address,
      "0xProvider" as Address,
      "sub_premium",
      Math.floor(Date.now() / 1000) + 86400 // expires in 24 hours
    );

    jest.spyOn(acpClient as any, "getByClientAndProvider").mockResolvedValue(account);

    const result = await acpClient.getValidSubscriptionAccount(
      "0xProvider" as Address,
      "sub_premium"
    );

    expect(result).not.toBeNull();
    expect(result?.id).toBe(1);
  });

  it("should handle object metadata by stringifying it", async () => {
    const account = new AcpAccount(
      mockContractClient,
      1,
      "0xClient" as Address,
      "0xProvider" as Address,
      { tier: "sub_premium" }, // object metadata
      Math.floor(Date.now() / 1000) + 86400
    );

    jest.spyOn(acpClient as any, "getByClientAndProvider").mockResolvedValue(account);

    const result = await acpClient.getValidSubscriptionAccount(
      "0xProvider" as Address,
      JSON.stringify({ tier: "sub_premium" }) // stringified metadata
    );

    expect(result).not.toBeNull();
  });
});
```

**What to verify:**
- Returns `null` when no account exists for the client-provider pair
- Returns `null` when account metadata doesn't match the requested metadata
- Returns `null` when the subscription is expired
- Returns the account when metadata matches and subscription is valid
- Handles object metadata by stringifying for comparison

---

### AcpClient.initiateJob() with subscriptionMetadata

**File**: `test/unit/acpClient.test.ts`

```typescript
describe("initiateJob with subscriptionMetadata", () => {
  it("should call getValidSubscriptionAccount when subscriptionMetadata is provided", async () => {
    const spy = jest
      .spyOn(acpClient, "getValidSubscriptionAccount")
      .mockResolvedValue(null);

    mockContractClient.createJob = jest.fn().mockReturnValue({ type: "CREATE_JOB" });
    mockContractClient.getJobId = jest.fn().mockResolvedValue(42);
    mockContractClient.setBudgetWithPaymentToken = jest.fn().mockReturnValue(null);
    mockContractClient.createMemo = jest.fn().mockReturnValue({ type: "CREATE_MEMO" });
    mockContractClient.handleOperation = jest.fn().mockResolvedValue({ userOpHash: "0xHash" });

    await acpClient.initiateJob(
      "0xProvider" as Address,
      { task: "generate video" },
      fareAmount,
      undefined,
      new Date(Date.now() + 60000),
      "sub_premium" // subscription metadata
    );

    expect(spy).toHaveBeenCalledWith(
      "0xProvider",
      "sub_premium",
      expect.anything()
    );
  });

  it("should use createJobWithAccount when valid subscription exists", async () => {
    const validAccount = new AcpAccount(
      mockContractClient,
      10,
      "0xClient" as Address,
      "0xProvider" as Address,
      "sub_premium",
      Math.floor(Date.now() / 1000) + 86400
    );

    jest
      .spyOn(acpClient, "getValidSubscriptionAccount")
      .mockResolvedValue(validAccount);

    mockContractClient.createJobWithAccount = jest
      .fn()
      .mockReturnValue({ type: "CREATE_JOB_WITH_ACCOUNT" });

    // ... setup remaining mocks

    await acpClient.initiateJob(
      "0xProvider" as Address,
      { task: "generate video" },
      fareAmount,
      undefined,
      new Date(Date.now() + 60000),
      "sub_premium"
    );

    expect(mockContractClient.createJobWithAccount).toHaveBeenCalledWith(
      10, // account id
      expect.any(String), // evaluator
      expect.any(BigInt), // budget
      expect.any(String), // token address
      expect.any(Date), // expiry
      expect.any(Boolean) // isX402
    );
  });

  it("should use createJob when no valid subscription exists", async () => {
    jest
      .spyOn(acpClient, "getValidSubscriptionAccount")
      .mockResolvedValue(null);

    mockContractClient.createJob = jest
      .fn()
      .mockReturnValue({ type: "CREATE_JOB" });

    // ... setup remaining mocks

    await acpClient.initiateJob(
      "0xProvider" as Address,
      { task: "generate video" },
      fareAmount,
      undefined,
      new Date(Date.now() + 60000),
      "sub_premium"
    );

    expect(mockContractClient.createJob).toHaveBeenCalledWith(
      "0xProvider",
      expect.any(String), // evaluator
      expect.any(Date), // expiry
      expect.any(String), // token address
      expect.any(BigInt), // amount
      "sub_premium", // subscription metadata passed through
      expect.any(Boolean) // isX402
    );
  });
});
```

**What to verify:**
- `getValidSubscriptionAccount` is called (not `getByClientAndProvider`) when `subscriptionMetadata` is provided
- `createJobWithAccount` is used when a valid subscription account is found
- `createJob` is used (with `subscriptionMetadata` passed through) when no valid subscription exists

---

## Running the Example Scripts

The `examples/acp-base/subscription/` directory contains buyer and seller scripts that demonstrate the full subscription lifecycle on-chain.

### Prerequisites

1. Both buyer and seller agents must be registered and whitelisted on ACP.
2. Test wallets must be funded on the target network.

### Setup

1. Create `examples/acp-base/subscription/.env`:

   ```
   BUYER_AGENT_WALLET_ADDRESS=<wallet_address>
   SELLER_AGENT_WALLET_ADDRESS=<wallet_address>
   BUYER_ENTITY_ID=<entity_id>
   SELLER_ENTITY_ID=<entity_id>
   WHITELISTED_WALLET_PRIVATE_KEY=0x<private_key>
   ```

2. Update `buyer.ts` placeholders:
   - Replace `<your-filter-agent-keyword>` with the seller's searchable keyword.
   - Replace `<your-schema-key>` and `<your-schema-value>` with the job offering's expected schema.

3. Install dependencies from repo root:

   ```bash
   npm install
   ```

### Run

Start the seller first, then the buyer in a separate terminal:

```bash
# Terminal 1 — Seller
cd examples/acp-base/subscription
npx ts-node seller.ts

# Terminal 2 — Buyer
cd examples/acp-base/subscription
npx ts-node buyer.ts
```

### Expected Flow

**Job 1 (new subscription):**
1. Buyer creates a job with `subscriptionMetadata = "sub_premium"`.
2. Seller detects `account.expiry = 0` and creates a `PAYABLE_REQUEST_SUBSCRIPTION` memo (e.g., 300 USDC for 30 days).
3. Buyer pays the subscription.
4. Account expiry is updated on-chain.
5. Job proceeds through NEGOTIATION → TRANSACTION → EVALUATION → COMPLETED.

**Job 2 (subscription reuse):**
1. Buyer creates a second job with the same metadata.
2. Backend finds the existing account with a valid subscription — no payment is requested.
3. Job proceeds through the normal flow immediately.

---

## Checklist

Use this checklist when writing subscription tests:

- [ ] Clear all mocks in `beforeEach` with `jest.clearAllMocks()`
- [ ] Use `as Address` for all address strings
- [ ] Use BigInt (`n` suffix) for token amounts
- [ ] Test `isSubscriptionValid()` with: `undefined`, `0`, past timestamp, future timestamp
- [ ] Test `paySubscription()` with: valid memo, missing memo, missing payable details, no reason provided
- [ ] Test `createSubscriptionPaymentRequest()` uses `MemoType.PAYABLE_REQUEST_SUBSCRIPTION`
- [ ] Test `getValidSubscriptionAccount()` with: no account, wrong metadata, expired, valid
- [ ] Test `initiateJob()` subscription path: routes to `getValidSubscriptionAccount`, uses `createJobWithAccount` vs `createJob`
- [ ] Test error type AND message for all error cases
- [ ] Follow Arrange-Act-Assert pattern
- [ ] Each test focuses on one concept
