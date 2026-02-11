sequenceDiagram
    participant Client as Client
    participant Backend as Backend
    participant Router as ACPRouter
    participant AcctMgr as AccountManager
    participant JobMgr as JobManager
    participant MemoMgr as MemoManager
    participant PayMgr as PaymentManager
    participant Provider as Provider

    Note over Client,Provider: PHASE 0: Off-Chain Setup (Provider Registration)

    Provider->>Backend: Register offerings with subscription requirements
    Note over Backend: video_generation -> sub_premium<br/>image_generation -> sub_premium, sub_advanced<br/>song_generation -> any subscription<br/>special_video_generation -> 10 USDC/use

    Note over Client,Provider: PHASE 1: Client Initiates Job

    Client->>Backend: initJob(provider, offering="video_generation")

    Backend->>Backend: Query accounts by client + provider
    Backend->>Backend: Find account with metadata="sub_premium"<br/>and expiry > now

    alt NO Valid Subscription Account (New or Expired)
        Backend-->>Client: No valid subscription, create new account
        Client->>Router: createJobWithAccount(provider, metadata="sub_premium")
        Router->>AcctMgr: createAccount(client, provider, metadata="sub_premium")
        AcctMgr-->>Router: New Account (ACC_001, expiry=0)
        Router->>JobMgr: createJob(accountId=ACC_001, phase=REQUEST)
        JobMgr-->>Router: jobId
        Router-->>Client: Job created (needs subscription payment)
    else Valid Subscription Account EXISTS
        Backend-->>Client: Valid subscription found (accountId=ACC_001)
        Client->>Router: createJob(accountId=ACC_001)
        Router->>JobMgr: createJob(accountId=ACC_001, phase=REQUEST)
        JobMgr-->>Router: jobId
        Router-->>Client: Job created (subscription active)
        Note over Client,Provider: Skip to PHASE 3 (Normal Job Flow)
    end

    Note over Client,Provider: PHASE 2: Subscription Payment (New Account Only)

    Provider->>Backend: Check new job details
    Note over Provider: Sees account.expiry=0<br/>Looks up sub_premium price from Backend

    Provider->>Router: createPayableMemo(jobId, type=PAYABLE_REQUEST_SUBSCRIPTION,<br/>amount=300, content="Subscription: sub_premium, 30 days")
    Router->>MemoMgr: createPayableMemo()
    MemoMgr-->>Router: memoId (subscription payment request)
    Router-->>Provider: Memo created

    Client->>Router: signMemo(memoId, approved=true)
    Router->>MemoMgr: signMemo()
    MemoMgr->>PayMgr: executePayableTransfer(300 USDC)
    PayMgr-->>MemoMgr: Payment executed

    Note over MemoMgr: PAYABLE_REQUEST_SUBSCRIPTION triggers<br/>account expiry update (not job budget)

    MemoMgr->>AcctMgr: updateAccountExpiry(accountId, block.timestamp + 30 days)
    AcctMgr-->>MemoMgr: Expiry updated

    MemoMgr->>JobMgr: updateJobPhase(jobId, NEGOTIATION)
    JobMgr-->>Router: Phase updated

    Router-->>Client: Subscription activated, proceed with job

    Note over Client,Provider: PHASE 3: Normal Job Flow

    Provider->>Router: createMemo(jobId, "Job accepted",<br/>type=MESSAGE, nextPhase=TRANSACTION)
    Router-->>Provider: Memo created

    Client->>Router: signMemo(acceptMemoId, approved=true)
    Router-->>Client: Phase -> TRANSACTION

    Note over Client,Provider: Work in progress...

    Provider->>Router: createMemo(jobId, "Work delivered",<br/>type=MESSAGE, nextPhase=EVALUATION)
    Router-->>Provider: Delivery memo created

    Client->>Router: signMemo(deliveryMemoId, approved=true)
    Router-->>Client: Phase -> EVALUATION -> COMPLETED

    Note over Client,Provider: PHASE 4: Subsequent Jobs (Subscription Active)

    Client->>Backend: initJob(provider, offering="image_generation")
    Backend->>Backend: Query accounts, find valid sub_premium
    Backend-->>Client: Valid subscription (accountId=ACC_001)

    Client->>Router: createJob(accountId=ACC_001)
    Router-->>Client: Job created (no payment needed)

    Note over Client,Provider: Normal job flow continues...

    Note over Client,Provider: PHASE 5: Subscription Expired (Create New Account)

    Client->>Backend: initJob(provider, offering="video_generation")
    Backend->>Backend: Found account with metadata="sub_premium"<br/>but expiry < now (EXPIRED)
    Backend-->>Client: No valid subscription, create new account

    Client->>Router: createJobWithAccount(provider, metadata="sub_premium")
    Router->>AcctMgr: createAccount(client, provider, metadata="sub_premium")
    AcctMgr-->>Router: New Account (ACC_002, expiry=0)
    Router->>JobMgr: createJob(accountId=ACC_002, phase=REQUEST)
    Router-->>Client: Job created (needs subscription payment)

    Note over Client,Provider: Continue with PHASE 2 (Subscription Payment)
