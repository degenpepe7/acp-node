# ACP Subscription Example

This example demonstrates how to test subscription-backed jobs with ACP v2 using a buyer (client) and seller (provider).

## Overview

The flow covers:

- Buyer initiates a job with subscription metadata.
- Seller checks the account subscription status.
- If no valid subscription exists, seller requests subscription payment.
- Buyer pays the subscription and continues the normal job flow.
- Subsequent jobs reuse the active subscription account (no additional subscription payment).

## Files

- buyer.ts: Initiates the subscription job and handles subscription payment.
- seller.ts: Validates subscription status and requests subscription payment when needed.
- env.ts: Loads environment variables from .env.

## Setup

1. Create a .env file:
   - Place it in examples/acp-base/subscription/.env
   - Required variables:
     - BUYER_AGENT_WALLET_ADDRESS
     - SELLER_AGENT_WALLET_ADDRESS
     - BUYER_ENTITY_ID
     - SELLER_ENTITY_ID
     - WHITELISTED_WALLET_PRIVATE_KEY

2. Install dependencies (from repo root):
   - npm install

3. Update buyer.ts placeholders:
   - Replace <your-filter-agent-keyword>
   - Replace <your-schema-key> and <your-schema-value>

## Run

1. Start the seller:
   - cd examples/acp-base/subscription
   - npx ts-node seller.ts

2. Start the buyer in another terminal:
   - cd examples/acp-base/subscription
   - npx ts-node buyer.ts

## Expected Flow

- Job 1:
  - Buyer creates a job with subscription metadata (sub_premium).
  - Seller checks subscription validity and requests payment if expired/missing.
  - Buyer pays the subscription and then pays the job requirement.
  - Seller delivers, job completes.

- Job 2:
  - Buyer creates a second job with the same metadata.
  - Subscription account is reused, no subscription payment requested.
  - Normal job flow continues.

## Notes

- Both agents must be registered and whitelisted on ACP.
- The seller config uses a local price table for subscription tiers.
- If the buyer does not see the seller, make sure the seller has at least one job offering and is searchable by the buyer's keyword.
