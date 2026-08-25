/**
 * AndX Board — seed.
 *
 * Seeds the real AndX Global org: people, the project tree, boards, a sprint,
 * a realistic ticket backlog, QA data and an activity feed.
 *
 * Idempotent by construction. Every write is keyed on something stable — a slug,
 * an email, an (orgId, key) pair, a (projectId, title) pair — so running the seed
 * twice converges on the same rows instead of duplicating them. That matters
 * because `prisma migrate reset` and `npm run seed` get run casually during
 * development, and a seed that only works on an empty database is a seed nobody
 * trusts.
 *
 * Pass `--reset` to wipe the AndX org first. The wipe is scoped to this org and
 * the seeded users so it cannot take out unrelated tenants by accident.
 *
 * Usage: npm run seed  |  npm run seed -- --reset
 */
import "dotenv/config";
import { hash } from "bcryptjs";
import { db } from "@/lib/db";
import { DEFAULT_COLUMNS, buildPath, nextTicketKey } from "@/lib/projects";
import type {
  ColumnCategory,
  OrgRole,
  Priority,
  ProjectRole,
  Severity,
  TestStatus,
  TicketSize,
  TicketType,
} from "@/generated/prisma";

// ---------------------------------------------------------------------------
// Constants and small helpers
// ---------------------------------------------------------------------------

const ORG_SLUG = "andx-global";
const ORG_NAME = "AndX Global";
const CONTEXT_CADENCE_DAYS = 3;

/** Cost 12 matches what the credentials provider expects for real signups. */
const BCRYPT_COST = 12;

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "simba4web3@gmail.com";
const SEED_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "changeme123";

/** One clock for the whole run, so relative dates stay consistent with each other. */
const NOW = new Date();

function daysFromNow(days: number): Date {
  const d = new Date(NOW);
  d.setDate(d.getDate() + days);
  return d;
}

function daysAgo(days: number): Date {
  return daysFromNow(-days);
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

type UserSpec = {
  /** Also the username and the handle used to wire up specs below. */
  username: string;
  name: string;
  email: string;
  orgRole: OrgRole;
  /** Admins have already been through the product; devs and QA get the tour. */
  onboarded: boolean;
};

const USERS: readonly UserSpec[] = [
  { username: "ragul", name: "Ragul", email: ADMIN_EMAIL, orgRole: "OWNER", onboarded: true },
  { username: "pranav", name: "Pranav", email: "pranav@andx.global", orgRole: "ADMIN", onboarded: true },
  { username: "prashant", name: "Prashant", email: "prashant@andx.global", orgRole: "ADMIN", onboarded: true },
  { username: "ritik", name: "Ritik", email: "ritik@andx.global", orgRole: "MEMBER", onboarded: false },
  { username: "yogesh", name: "Yogesh", email: "yogesh@andx.global", orgRole: "MEMBER", onboarded: false },
  { username: "aravind", name: "Aravind", email: "aravind@andx.global", orgRole: "MEMBER", onboarded: false },
  { username: "steve", name: "Steve", email: "steve@andx.global", orgRole: "MEMBER", onboarded: false },
  { username: "divya", name: "Divya", email: "divya@andx.global", orgRole: "MEMBER", onboarded: false },
] as const;

// ---------------------------------------------------------------------------
// Project tree
// ---------------------------------------------------------------------------

type ProjectSpec = {
  /**
   * Ticket key prefix, pinned rather than derived. `deriveProjectKey` uniquifies
   * against rows already in the org, so on a second run it would hand "AXP" back
   * as "AXP2" and every ticket key would drift. Pinned keys keep re-runs stable.
   */
  key: string;
  name: string;
  parentKey: string | null;
  color: string;
  description: string;
};

const PROJECTS: readonly ProjectSpec[] = [
  {
    key: "ANDX",
    name: "AndX Global",
    parentKey: null,
    color: "#B7FF00",
    description: "Company-wide roll-up. Everything the group ships hangs off this node.",
  },
  {
    key: "AXIA",
    name: "AXIA",
    parentKey: "ANDX",
    color: "#4F8CFF",
    description: "B2B wallet infrastructure: MPC key management, enclave signing, smart accounts.",
  },
  {
    key: "AXP",
    name: "AndX Pay",
    parentKey: "ANDX",
    color: "#00C48C",
    description: "Cross-border payments and remittance. FX, KYC, settlement and payouts.",
  },
  {
    key: "PERP",
    name: "Perpetuals",
    parentKey: "ANDX",
    color: "#FF6B4A",
    description: "Perpetual futures DEX. Matching, funding rates and liquidations.",
  },
  {
    key: "DSEN",
    name: "DeFi Sensei",
    parentKey: "ANDX",
    color: "#A970FF",
    description: "Consumer DeFi product suite. Parent of Tap Trading, Prediction Market, Meme Terminal.",
  },
  {
    key: "TAP",
    name: "Tap Trading",
    parentKey: "DSEN",
    color: "#FFB020",
    description: "One-tap mobile trading. v2 is live.",
  },
  {
    key: "PRED",
    name: "Prediction Market",
    parentKey: "DSEN",
    color: "#22C7D6",
    description: "Binary outcome markets. Experimental, still finding the shape of it.",
  },
  {
    key: "MEME",
    name: "Meme Terminal",
    parentKey: "DSEN",
    color: "#FF4D8D",
    description: "Meme coin discovery terminal. Not started.",
  },
] as const;

type ProjectMemberSpec = { username: string; projectKey: string; role: ProjectRole };

const PROJECT_MEMBERS: readonly ProjectMemberSpec[] = [
  { username: "ragul", projectKey: "AXP", role: "LEAD" },
  { username: "ragul", projectKey: "AXIA", role: "LEAD" },
  { username: "prashant", projectKey: "PERP", role: "LEAD" },
  { username: "aravind", projectKey: "PRED", role: "LEAD" },
  { username: "ritik", projectKey: "AXIA", role: "DEVELOPER" },
  { username: "ritik", projectKey: "AXP", role: "DEVELOPER" },
  { username: "yogesh", projectKey: "AXIA", role: "DEVELOPER" },
  { username: "yogesh", projectKey: "AXP", role: "DEVELOPER" },
  { username: "steve", projectKey: "TAP", role: "DEVELOPER" },
  { username: "steve", projectKey: "PRED", role: "DEVELOPER" },
  { username: "divya", projectKey: "AXP", role: "QA" },
  { username: "divya", projectKey: "TAP", role: "QA" },
] as const;

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

type LabelSpec = { projectKey: string; name: string; color: string };

const LABELS: readonly LabelSpec[] = [
  { projectKey: "AXIA", name: "backend", color: "#4F8CFF" },
  { projectKey: "AXIA", name: "security", color: "#FF4D4D" },
  { projectKey: "AXIA", name: "infra", color: "#8A8F98" },
  { projectKey: "AXIA", name: "wallet", color: "#A970FF" },
  { projectKey: "AXP", name: "backend", color: "#4F8CFF" },
  { projectKey: "AXP", name: "frontend", color: "#00C48C" },
  { projectKey: "AXP", name: "infra", color: "#8A8F98" },
  { projectKey: "AXP", name: "compliance", color: "#FFB020" },
  { projectKey: "TAP", name: "frontend", color: "#00C48C" },
  { projectKey: "TAP", name: "backend", color: "#4F8CFF" },
  { projectKey: "TAP", name: "performance", color: "#FF6B4A" },
  { projectKey: "PRED", name: "research", color: "#22C7D6" },
  { projectKey: "PRED", name: "backend", color: "#4F8CFF" },
  { projectKey: "PRED", name: "frontend", color: "#00C48C" },
] as const;

// ---------------------------------------------------------------------------
// Sprints
// ---------------------------------------------------------------------------

const SPRINT_NAME = "Sprint 1 — September launch";
const SPRINT_GOAL = "Ship to production first week of September";
const SPRINT_PROJECT_KEYS = ["AXP", "TAP"] as const;

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

type TicketSpec = {
  projectKey: string;
  title: string;
  description: string;
  type: TicketType;
  priority: Priority;
  size: TicketSize;
  /** Only bugs carry severity — it feeds the build-quality score, tasks do not. */
  severity?: Severity;
  column: ColumnCategory;
  assignee?: string;
  reporter: string;
  dueInDays?: number;
  /** Days since the last human touch. 8+ is what the staleness agent should flag. */
  staleDays?: number;
  labels?: readonly string[];
  /** Pull the ticket into the project's active sprint. */
  inSprint?: boolean;
};

const TICKETS: readonly TicketSpec[] = [
  // --- AXIA: wallet infrastructure -----------------------------------------
  {
    projectKey: "AXIA",
    title: "Move signing key reconstruction into the enclave",
    description:
      "Key shares are currently recombined in application memory before signing. Reconstruction must happen inside the Nitro enclave so a host compromise never sees a whole key. Includes a vsock transport and an attested boot check.",
    type: "TASK",
    priority: "URGENT",
    size: "L",
    column: "IN_PROGRESS",
    assignee: "ritik",
    reporter: "prashant",
    dueInDays: 6,
    staleDays: 1,
    labels: ["backend", "security"],
  },
  {
    projectKey: "AXIA",
    title: "Audit custom CBOR/COSE attestation code",
    description:
      "We hand-rolled the COSE_Sign1 parser for attestation documents. Third-party review of the CBOR decoding paths, plus fuzzing for malformed documents, before any customer traffic.",
    type: "TASK",
    priority: "HIGH",
    size: "M",
    column: "TODO",
    assignee: "yogesh",
    reporter: "prashant",
    staleDays: 11,
    labels: ["security"],
  },
  {
    projectKey: "AXIA",
    title: "Add ERC-4337 smart account stub",
    description:
      "Minimal account contract plus a bundler client stub so integration partners can start against the interface while the paymaster design settles.",
    type: "TASK",
    priority: "MEDIUM",
    size: "M",
    column: "TODO",
    assignee: "ritik",
    reporter: "ragul",
    staleDays: 3,
    labels: ["backend", "wallet"],
  },
  {
    projectKey: "AXIA",
    title: "Key share rotation fails when a guardian is offline",
    description:
      "Rotation aborts and leaves the old share set active if any guardian endpoint times out. It should degrade to a threshold rotation and retry the offline guardian later.",
    type: "BUG",
    priority: "HIGH",
    size: "S",
    severity: "MAJOR",
    column: "IN_PROGRESS",
    assignee: "yogesh",
    reporter: "divya",
    staleDays: 2,
    labels: ["backend", "wallet"],
  },
  {
    projectKey: "AXIA",
    title: "Pin enclave image digest in the deploy pipeline",
    description:
      "The deploy currently references a mutable tag, which defeats the point of measuring PCR0. Pin by digest and fail the deploy when the measurement does not match the expected value.",
    type: "CHORE",
    priority: "MEDIUM",
    size: "S",
    column: "IN_REVIEW",
    assignee: "ritik",
    reporter: "prashant",
    staleDays: 1,
    labels: ["infra", "security"],
  },
  {
    projectKey: "AXIA",
    title: "Document the wallet recovery flow for integrators",
    description:
      "Partner-facing write-up of guardian setup, recovery thresholds and the support escalation path.",
    type: "CHORE",
    priority: "LOW",
    size: "S",
    column: "DONE",
    assignee: "ragul",
    reporter: "ragul",
    staleDays: 5,
    labels: ["wallet"],
  },

  // --- AndX Pay: cross-border payments -------------------------------------
  {
    projectKey: "AXP",
    title: "Cache FX rates with a 60s TTL and stale-while-revalidate",
    description:
      "Every quote currently hits the rate provider, which is both slow and expensive. Cache per corridor with a 60s TTL, serve stale for up to 5 minutes while refreshing, and mark quotes served from stale data.",
    type: "TASK",
    priority: "HIGH",
    size: "M",
    column: "IN_PROGRESS",
    assignee: "ritik",
    reporter: "ragul",
    dueInDays: 4,
    staleDays: 0,
    labels: ["backend"],
    inSprint: true,
  },
  {
    projectKey: "AXP",
    title: "Idempotency key collision creates duplicate payouts",
    description:
      "Two payouts created in the same millisecond by the same merchant reuse the derived idempotency key, and the second silently overwrites the first. Derive the key from the merchant reference instead of the timestamp.",
    type: "BUG",
    priority: "URGENT",
    size: "M",
    severity: "BLOCKER",
    column: "IN_PROGRESS",
    assignee: "yogesh",
    reporter: "divya",
    dueInDays: 3,
    staleDays: 0,
    labels: ["backend"],
    inSprint: true,
  },
  {
    projectKey: "AXP",
    title: "Wire KYC tier upgrade flow to the provider webhook",
    description:
      "Tier 1 to tier 2 upgrades are stuck on manual review because we never consume the provider's decision webhook. Consume it, verify the signature, and move the user's limits automatically.",
    type: "TASK",
    priority: "HIGH",
    size: "L",
    column: "TODO",
    assignee: "ritik",
    reporter: "pranav",
    dueInDays: 8,
    staleDays: 1,
    labels: ["backend", "compliance"],
    inSprint: true,
  },
  {
    projectKey: "AXP",
    title: "Ledger export uses the wrong timezone for the daily cut-off",
    description:
      "The settlement export cuts at UTC midnight while the banking partner cuts at IST midnight, so 5.5 hours of transactions land in the wrong file. Make the cut-off configurable per partner.",
    type: "BUG",
    priority: "HIGH",
    size: "M",
    severity: "CRITICAL",
    column: "TODO",
    assignee: "yogesh",
    reporter: "divya",
    staleDays: 2,
    labels: ["backend", "compliance"],
    inSprint: true,
  },
  {
    projectKey: "AXP",
    title: "Retry payout webhooks with exponential backoff and a dead-letter queue",
    description:
      "Merchant endpoints fail often enough that a single delivery attempt loses real events. Retry with backoff up to 24 hours, then park in a dead-letter queue with a replay action.",
    type: "TASK",
    priority: "MEDIUM",
    size: "M",
    column: "TODO",
    assignee: "ritik",
    reporter: "ragul",
    staleDays: 9,
    labels: ["backend", "infra"],
  },
  {
    projectKey: "AXP",
    title: "Corridor fee breakdown UI for INR to AED",
    description:
      "Show the FX spread, the fixed fee and the partner fee as separate lines before the user confirms. Regulator asked for it and it reduces support volume anyway.",
    type: "TASK",
    priority: "MEDIUM",
    size: "S",
    column: "IN_REVIEW",
    assignee: "yogesh",
    reporter: "pranav",
    staleDays: 1,
    labels: ["frontend", "compliance"],
    inSprint: true,
  },
  {
    projectKey: "AXP",
    title: "Rotate sandbox provider credentials before launch",
    description:
      "Sandbox keys were shared over chat during integration. Rotate, move into the secret store, and revoke the old pair.",
    type: "CHORE",
    priority: "LOW",
    size: "S",
    column: "DONE",
    assignee: "ragul",
    reporter: "ragul",
    staleDays: 6,
    labels: ["infra"],
  },

  // --- Tap Trading ----------------------------------------------------------
  {
    projectKey: "TAP",
    title: "Cut order execution latency below 400ms at p95",
    description:
      "p95 is sitting at 900ms, most of it spent building the route on every tap. Precompute routes for the top 20 pairs and keep a warm RPC connection pool.",
    type: "TASK",
    priority: "URGENT",
    size: "L",
    column: "IN_PROGRESS",
    assignee: "steve",
    reporter: "prashant",
    dueInDays: 5,
    staleDays: 0,
    labels: ["backend", "performance"],
    inSprint: true,
  },
  {
    projectKey: "TAP",
    title: "Chart re-renders on every tick and drops frames on mobile",
    description:
      "The candle chart rebuilds its whole series on each websocket message. Batch updates to one animation frame and mutate the last candle in place instead of replacing the array.",
    type: "BUG",
    priority: "HIGH",
    size: "M",
    severity: "MAJOR",
    column: "IN_PROGRESS",
    assignee: "steve",
    reporter: "divya",
    staleDays: 1,
    labels: ["frontend", "performance"],
    inSprint: true,
  },
  {
    projectKey: "TAP",
    title: "WalletConnect session drops when the app backgrounds on iOS",
    description:
      "iOS suspends the socket after roughly 30 seconds in the background and we never resume the session, so the next trade prompts a fresh pairing. Persist the session topic and reconnect on foreground.",
    type: "BUG",
    priority: "HIGH",
    size: "M",
    severity: "CRITICAL",
    column: "TODO",
    assignee: "steve",
    reporter: "divya",
    dueInDays: 5,
    staleDays: 2,
    labels: ["frontend"],
    inSprint: true,
  },
  {
    projectKey: "TAP",
    title: "Add a slippage guard to the one-tap buy path",
    description:
      "One-tap currently submits at whatever the pool gives. Cap at the user's configured tolerance and show a confirm sheet when the quote moves past it.",
    type: "TASK",
    priority: "HIGH",
    size: "S",
    column: "IN_REVIEW",
    assignee: "steve",
    reporter: "ragul",
    staleDays: 1,
    labels: ["frontend", "backend"],
    inSprint: true,
  },
  {
    projectKey: "TAP",
    title: "Backfill candle history for newly listed pairs",
    description:
      "New listings show an empty chart for the first hour because we only start recording at listing time. Backfill from the indexer on first request.",
    type: "CHORE",
    priority: "LOW",
    size: "M",
    column: "TODO",
    // Deliberately unowned and untouched for 13 days: the staleness agent should
    // treat "old and unassigned" as its clearest signal.
    reporter: "steve",
    staleDays: 13,
    labels: ["backend"],
  },

  // --- Prediction Market ----------------------------------------------------
  {
    projectKey: "PRED",
    title: "Design the AMM curve for binary outcome markets",
    description:
      "Compare LMSR against a constant-product pool on capital efficiency and worst-case loss for the market maker. Write up the recommendation with simulated order flow.",
    type: "TASK",
    priority: "HIGH",
    size: "L",
    column: "IN_PROGRESS",
    assignee: "aravind",
    reporter: "prashant",
    staleDays: 2,
    labels: ["research", "backend"],
  },
  {
    projectKey: "PRED",
    title: "Oracle resolution spec for sports markets",
    description:
      "Decide the resolution source, the dispute window and who can raise a dispute. Sports feeds disagree on postponed fixtures often enough that this needs a written rule, not a judgement call.",
    type: "TASK",
    priority: "MEDIUM",
    size: "M",
    column: "TODO",
    assignee: "steve",
    reporter: "aravind",
    staleDays: 8,
    labels: ["research"],
  },
  {
    projectKey: "PRED",
    title: "Prototype market creation UI",
    description:
      "Clickable prototype for creating a market: question, outcomes, resolution source, close time. Enough to put in front of five users before we commit to the contract interface.",
    type: "TASK",
    priority: "LOW",
    size: "M",
    column: "TODO",
    reporter: "ragul",
    staleDays: 4,
    labels: ["frontend"],
  },
] as const;

// ---------------------------------------------------------------------------
// QA — test cases, one run, and the bugs its failures produced
// ---------------------------------------------------------------------------

type TestStep = { action: string; expected: string };

type TestCaseSpec = {
  title: string;
  preconditions: string;
  steps: readonly TestStep[];
  /** `expectedResult` is derived from the final step so the two cannot disagree. */
  severity: Severity;
};

const QA_PROJECT_KEY = "AXP";

const TEST_CASES: readonly TestCaseSpec[] = [
  {
    title: "Send an INR to AED remittance with a live FX quote",
    preconditions: "Tier 2 verified sender with a funded INR balance and a saved AED beneficiary.",
    steps: [
      { action: "Open Send and pick the saved AED beneficiary", expected: "Beneficiary details and corridor INR to AED are shown" },
      { action: "Enter 25,000 INR", expected: "A live quote appears with the AED amount, the rate and a countdown" },
      { action: "Confirm before the quote countdown expires", expected: "Transfer moves to PROCESSING and a reference number is issued" },
      { action: "Wait for the partner callback", expected: "Transfer settles to COMPLETED and the sender balance drops by the quoted total" },
    ],
    severity: "BLOCKER",
  },
  {
    title: "Upgrade a user from KYC tier 1 to tier 2 with document upload",
    preconditions: "Tier 1 user who has hit the daily corridor limit.",
    steps: [
      { action: "Open Limits and start the tier 2 upgrade", expected: "Document requirements for the user's country are listed" },
      { action: "Upload a passport and a proof of address", expected: "Both documents upload and the case shows as SUBMITTED" },
      { action: "Approve the case in the provider sandbox", expected: "The decision webhook arrives and the user's tier updates to 2" },
      { action: "Reopen Limits", expected: "The new daily and monthly limits are shown" },
    ],
    severity: "CRITICAL",
  },
  {
    title: "Retry a payout webhook after the merchant returns 500",
    preconditions: "Merchant endpoint configured to return HTTP 500 for the first two deliveries.",
    steps: [
      { action: "Trigger a payout that completes", expected: "A payout.completed delivery is attempted" },
      { action: "Observe the first two attempts", expected: "Both fail and are scheduled with increasing backoff" },
      { action: "Let the endpoint start returning 200", expected: "The third attempt succeeds and the delivery is marked DELIVERED" },
    ],
    severity: "MAJOR",
  },
  {
    title: "Settlement report matches the ledger for a refunded payment",
    preconditions: "One captured payment and one full refund on the same day.",
    steps: [
      { action: "Capture a 500 AED payment", expected: "The ledger records one credit" },
      { action: "Refund the payment in full", expected: "The ledger records one offsetting debit" },
      { action: "Generate the daily settlement report", expected: "Net settlement for the merchant is zero and the refund appears exactly once" },
    ],
    severity: "CRITICAL",
  },
  {
    title: "Reject a transfer above the daily corridor limit",
    preconditions: "Tier 1 sender whose remaining daily allowance is 10,000 INR.",
    steps: [
      { action: "Enter 50,000 INR on the INR to AED corridor", expected: "A limit warning appears with the remaining allowance" },
      { action: "Attempt to confirm", expected: "Confirmation is blocked and the user is offered the tier upgrade flow" },
      { action: "Check the ledger", expected: "No transfer or hold was created" },
    ],
    severity: "MAJOR",
  },
  {
    title: "Fee breakdown matches the quote shown at checkout",
    preconditions: "Any corridor with a partner fee configured.",
    steps: [
      { action: "Request a quote for 1,000 AED", expected: "FX spread, fixed fee and partner fee are listed separately" },
      { action: "Add the three fee lines together", expected: "The total matches the fee total shown on the confirm screen" },
      { action: "Complete the transfer and open the receipt", expected: "The receipt repeats the same three lines and the same total" },
    ],
    severity: "MINOR",
  },
] as const;

const TEST_RUN_NAME = "AndX Pay v0.9 regression";
const TEST_RUN_BUILD = "v0.9.0-rc2";

type TestResultSpec = {
  /** Matches TestCaseSpec.title. */
  caseTitle: string;
  status: TestStatus;
  notes: string;
  /** Present only on FAIL — the bug this failure filed. Matched by ticket title. */
  bugTitle?: string;
};

const TEST_RESULTS: readonly TestResultSpec[] = [
  {
    caseTitle: "Send an INR to AED remittance with a live FX quote",
    status: "FAIL",
    notes: "Confirmed at 4 seconds left on the countdown. Transfer stayed in PENDING with no error surfaced to the sender.",
    bugTitle: "INR to AED remittance stalls in PENDING when the quote expires mid-confirm",
  },
  {
    caseTitle: "Upgrade a user from KYC tier 1 to tier 2 with document upload",
    status: "PASS",
    notes: "Webhook landed in under 30 seconds and limits updated without a refresh.",
  },
  {
    caseTitle: "Retry a payout webhook after the merchant returns 500",
    status: "BLOCKED",
    notes: "Backoff retries are not implemented yet, so there is nothing to verify. Blocked on the retry queue ticket.",
  },
  {
    caseTitle: "Settlement report matches the ledger for a refunded payment",
    status: "FAIL",
    notes: "Refund appears as two debit lines. Net settlement came out negative for the merchant.",
    bugTitle: "Refunded payment appears twice in the daily settlement report",
  },
  {
    caseTitle: "Reject a transfer above the daily corridor limit",
    status: "PASS",
    notes: "Blocked correctly and no hold was created.",
  },
  {
    caseTitle: "Fee breakdown matches the quote shown at checkout",
    status: "PASS",
    notes: "Receipt and confirm screen agree to the paisa.",
  },
] as const;

/** Bugs filed by the failing results above. Created in the QA project's TODO column. */
const QA_BUGS: readonly {
  title: string;
  description: string;
  severity: Severity;
  priority: Priority;
  size: TicketSize;
}[] = [
  {
    title: "INR to AED remittance stalls in PENDING when the quote expires mid-confirm",
    description:
      "Found in the v0.9 regression run. If the FX quote expires between the confirm tap and the partner call, the transfer is created but never advances and the sender sees no error. Expire the quote server-side and fail the request loudly instead.",
    severity: "BLOCKER",
    priority: "URGENT",
    size: "M",
  },
  {
    title: "Refunded payment appears twice in the daily settlement report",
    description:
      "Found in the v0.9 regression run. A full refund writes both a reversal row and a refund row, and the report sums both, so net settlement goes negative. De-duplicate on the ledger entry id.",
    severity: "CRITICAL",
    priority: "HIGH",
    size: "M",
  },
] as const;

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

/**
 * Wipe the AndX org and its seeded users. Deletes bottom-up rather than relying
 * on cascades, because Project.parentId is `onDelete: Restrict` (a parent cannot
 * be removed while children exist) and Ticket.columnId is too.
 */
async function reset(): Promise<void> {
  const org = await db.org.findUnique({ where: { slug: ORG_SLUG }, select: { id: true } });
  if (!org) {
    console.log("reset: no existing AndX org, nothing to remove");
    return;
  }
  const orgId = org.id;
  const inOrg = { project: { orgId } };

  await db.testResult.deleteMany({ where: { testRun: inOrg } });
  await db.testRun.deleteMany({ where: inOrg });
  await db.testCase.deleteMany({ where: inOrg });
  await db.activity.deleteMany({ where: { orgId } });
  await db.comment.deleteMany({ where: { ticket: inOrg } });
  await db.pullRequest.deleteMany({ where: { ticket: inOrg } });
  await db.ingestMessage.deleteMany({ where: { orgId } });
  await db.contextSubmission.deleteMany({ where: inOrg });
  await db.ticket.deleteMany({ where: inOrg });
  await db.label.deleteMany({ where: inOrg });
  await db.sprint.deleteMany({ where: inOrg });
  await db.column.deleteMany({ where: inOrg });
  await db.projectMember.deleteMany({ where: { project: { orgId } } });

  // Deepest first, so no project is ever deleted while it still has children.
  const projects = await db.project.findMany({
    where: { orgId },
    select: { id: true, depth: true },
    orderBy: { depth: "desc" },
  });
  for (const project of projects) await db.project.delete({ where: { id: project.id } });

  await db.invite.deleteMany({ where: { orgId } });
  await db.membership.deleteMany({ where: { orgId } });

  // User accounts are deliberately retained. A seeded person may also belong
  // to another tenant, so deleting by a familiar email would cascade unrelated
  // memberships, tickets, notifications and credentials outside this org.
  await db.org.delete({ where: { id: orgId } });

  console.log("reset: removed the existing AndX org; user accounts were preserved");
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The sample-data seed is disabled in production. Provision accounts through invites.");
  }
  if (process.argv.includes("--reset")) await reset();

  // --- Org ------------------------------------------------------------------
  const org = await db.org.upsert({
    where: { slug: ORG_SLUG },
    update: { name: ORG_NAME, contextCadenceDays: CONTEXT_CADENCE_DAYS },
    create: { name: ORG_NAME, slug: ORG_SLUG, contextCadenceDays: CONTEXT_CADENCE_DAYS },
  });

  // --- Users and org memberships -------------------------------------------
  // The bootstrap password is used only when a local user is first created.
  // Ordinary reruns must never undo a password rotation.
  const userIds = new Map<string, string>();
  for (const spec of USERS) {
    const passwordHash = await hash(SEED_PASSWORD, BCRYPT_COST);
    const user = await db.user.upsert({
      where: { email: spec.email },
      update: {
        name: spec.name,
        username: spec.username,
        onboardedAt: spec.onboarded ? NOW : null,
      },
      create: {
        email: spec.email,
        name: spec.name,
        username: spec.username,
        passwordHash,
        onboardedAt: spec.onboarded ? NOW : null,
      },
    });
    userIds.set(spec.username, user.id);

    await db.membership.upsert({
      where: { userId_orgId: { userId: user.id, orgId: org.id } },
      update: { role: spec.orgRole },
      create: { userId: user.id, orgId: org.id, role: spec.orgRole },
    });
  }

  const userId = (username: string): string => {
    const id = userIds.get(username);
    if (!id) throw new Error(`Seed refers to unknown user "${username}"`);
    return id;
  };

  // --- Project tree ---------------------------------------------------------
  // PROJECTS is ordered parents-first, so a parent's id and path are always known
  // by the time a child needs them to build its own materialized path.
  const projectIds = new Map<string, string>();
  const projectPaths = new Map<string, string>();

  for (const spec of PROJECTS) {
    const parentId = spec.parentKey ? projectIds.get(spec.parentKey) ?? null : null;
    const parentPath = spec.parentKey ? projectPaths.get(spec.parentKey) ?? null : null;
    const depth = depthOf(spec.key);

    const project = await db.project.upsert({
      where: { orgId_key: { orgId: org.id, key: spec.key } },
      update: {
        name: spec.name,
        color: spec.color,
        description: spec.description,
        parentId,
        depth,
      },
      create: {
        orgId: org.id,
        key: spec.key,
        name: spec.name,
        color: spec.color,
        description: spec.description,
        parentId,
        depth,
      },
    });

    // `path` embeds the row's own id, so it can only be written once the row
    // exists. Write it back only when it actually differs to keep re-runs quiet.
    const path = buildPath(parentPath, project.id);
    if (project.path !== path) await db.project.update({ where: { id: project.id }, data: { path } });

    projectIds.set(spec.key, project.id);
    projectPaths.set(spec.key, path);
  }

  const projectId = (key: string): string => {
    const id = projectIds.get(key);
    if (!id) throw new Error(`Seed refers to unknown project "${key}"`);
    return id;
  };

  // --- Project members ------------------------------------------------------
  for (const spec of PROJECT_MEMBERS) {
    const uid = userId(spec.username);
    const pid = projectId(spec.projectKey);
    await db.projectMember.upsert({
      where: { userId_projectId: { userId: uid, projectId: pid } },
      update: { role: spec.role },
      create: { userId: uid, projectId: pid, role: spec.role },
    });
  }

  // --- Columns --------------------------------------------------------------
  // Column has no natural unique constraint, so find-or-create on (project, name).
  const columnIds = new Map<string, string>();
  for (const spec of PROJECTS) {
    const pid = projectId(spec.key);
    for (const column of DEFAULT_COLUMNS) {
      const existing = await db.column.findFirst({
        where: { projectId: pid, name: column.name },
        select: { id: true },
      });
      const row =
        existing ??
        (await db.column.create({
          data: { projectId: pid, name: column.name, category: column.category, order: column.order },
          select: { id: true },
        }));
      // Several visible QA stages intentionally share IN_REVIEW. Seeded work
      // belongs in the first one (Ready for QA), not whichever stage ran last.
      const categoryKey = `${spec.key}:${column.category}`;
      if (!columnIds.has(categoryKey)) columnIds.set(categoryKey, row.id);
    }
  }

  const columnId = (projectKey: string, category: ColumnCategory): string => {
    const id = columnIds.get(`${projectKey}:${category}`);
    if (!id) throw new Error(`No ${category} column on project "${projectKey}"`);
    return id;
  };

  // --- Labels ---------------------------------------------------------------
  const labelIds = new Map<string, string>();
  for (const spec of LABELS) {
    const pid = projectId(spec.projectKey);
    const label = await db.label.upsert({
      where: { projectId_name: { projectId: pid, name: spec.name } },
      update: { color: spec.color },
      create: { projectId: pid, name: spec.name, color: spec.color },
    });
    labelIds.set(`${spec.projectKey}:${spec.name}`, label.id);
  }

  // --- Sprints --------------------------------------------------------------
  const sprintIds = new Map<string, string>();
  for (const key of SPRINT_PROJECT_KEYS) {
    const pid = projectId(key);
    const existing = await db.sprint.findFirst({
      where: { projectId: pid, name: SPRINT_NAME },
      select: { id: true },
    });
    const sprint =
      existing ??
      (await db.sprint.create({
        data: {
          projectId: pid,
          name: SPRINT_NAME,
          goal: SPRINT_GOAL,
          status: "ACTIVE",
          startDate: NOW,
          endDate: daysFromNow(15),
        },
        select: { id: true },
      }));
    sprintIds.set(key, sprint.id);
  }

  // --- Tickets --------------------------------------------------------------
  // Identity is (projectId, title): the key itself comes from an atomic counter
  // and is therefore not reproducible, so it cannot be the idempotency handle.
  const ticketIds = new Map<string, string>();
  const orderByColumn = new Map<string, number>();

  const createTicket = async (input: {
    projectKey: string;
    title: string;
    description: string;
    type: TicketType;
    priority: Priority;
    size: TicketSize;
    severity?: Severity;
    column: ColumnCategory;
    assignee?: string;
    reporter: string;
    dueInDays?: number;
    staleDays?: number;
    labels?: readonly string[];
    inSprint?: boolean;
  }): Promise<string> => {
    const pid = projectId(input.projectKey);

    const existing = await db.ticket.findFirst({
      where: { projectId: pid, title: input.title },
      select: { id: true },
    });
    if (existing) {
      ticketIds.set(input.title, existing.id);
      return existing.id;
    }

    const cid = columnId(input.projectKey, input.column);
    const orderKey = `${input.projectKey}:${input.column}`;
    const order = orderByColumn.get(orderKey) ?? 0;
    orderByColumn.set(orderKey, order + 1);

    const key = await nextTicketKey(db, pid);
    const lastActivityAt = daysAgo(input.staleDays ?? 0);

    const ticket = await db.ticket.create({
      data: {
        key,
        projectId: pid,
        columnId: cid,
        type: input.type,
        title: input.title,
        description: input.description,
        severity: input.severity ?? null,
        priority: input.priority,
        size: input.size,
        order,
        dueDate: input.dueInDays === undefined ? null : daysFromNow(input.dueInDays),
        assigneeId: input.assignee ? userId(input.assignee) : null,
        reporterId: userId(input.reporter),
        sprintId: input.inSprint ? sprintIds.get(input.projectKey) ?? null : null,
        // A ticket in the Done column is closed; nothing else carries a close date.
        closedAt: input.column === "DONE" ? daysAgo(input.staleDays ?? 0) : null,
        lastActivityAt,
        labels: input.labels?.length
          ? {
              connect: input.labels.map((name) => {
                const id = labelIds.get(`${input.projectKey}:${name}`);
                if (!id) throw new Error(`No label "${name}" on project "${input.projectKey}"`);
                return { id };
              }),
            }
          : undefined,
      },
      select: { id: true },
    });

    ticketIds.set(input.title, ticket.id);
    return ticket.id;
  };

  for (const spec of TICKETS) await createTicket(spec);

  // --- QA: test cases -------------------------------------------------------
  const qaProjectId = projectId(QA_PROJECT_KEY);
  const divyaId = userId("divya");
  const testCaseIds = new Map<string, string>();

  for (const spec of TEST_CASES) {
    const existing = await db.testCase.findFirst({
      where: { projectId: qaProjectId, title: spec.title },
      select: { id: true },
    });
    const data = {
      projectId: qaProjectId,
      title: spec.title,
      preconditions: spec.preconditions,
      steps: spec.steps.map((s) => ({ action: s.action, expected: s.expected })),
      expectedResult: spec.steps[spec.steps.length - 1]?.expected ?? null,
      severity: spec.severity,
      createdById: divyaId,
    };
    const row = existing
      ? await db.testCase.update({ where: { id: existing.id }, data, select: { id: true } })
      : await db.testCase.create({ data, select: { id: true } });
    testCaseIds.set(spec.title, row.id);
  }

  // --- QA: bugs filed by the failing results --------------------------------
  for (const bug of QA_BUGS) {
    await createTicket({
      projectKey: QA_PROJECT_KEY,
      title: bug.title,
      description: bug.description,
      type: "BUG",
      priority: bug.priority,
      size: bug.size,
      severity: bug.severity,
      column: "TODO",
      assignee: "yogesh",
      reporter: "divya",
      staleDays: 1,
      labels: ["backend"],
      inSprint: true,
    });
  }

  // --- QA: the run and its results ------------------------------------------
  const existingRun = await db.testRun.findFirst({
    where: { projectId: qaProjectId, name: TEST_RUN_NAME },
    select: { id: true },
  });
  const testRun =
    existingRun ??
    (await db.testRun.create({
      data: {
        projectId: qaProjectId,
        sprintId: sprintIds.get(QA_PROJECT_KEY) ?? null,
        name: TEST_RUN_NAME,
        buildLabel: TEST_RUN_BUILD,
        status: "COMPLETED",
        startedAt: daysAgo(2),
        completedAt: daysAgo(1),
        createdById: divyaId,
      },
      select: { id: true },
    }));

  for (const spec of TEST_RESULTS) {
    const testCaseId = testCaseIds.get(spec.caseTitle);
    if (!testCaseId) throw new Error(`Test result refers to unknown case "${spec.caseTitle}"`);
    const bugTicketId = spec.bugTitle ? ticketIds.get(spec.bugTitle) ?? null : null;
    if (spec.bugTitle && !bugTicketId) throw new Error(`Test result refers to unknown bug "${spec.bugTitle}"`);

    await db.testResult.upsert({
      where: { testRunId_testCaseId: { testRunId: testRun.id, testCaseId } },
      update: {
        status: spec.status,
        notes: spec.notes,
        bugTicketId,
        executedById: divyaId,
        executedAt: daysAgo(1),
      },
      create: {
        testRunId: testRun.id,
        testCaseId,
        status: spec.status,
        notes: spec.notes,
        bugTicketId,
        executedById: divyaId,
        executedAt: daysAgo(1),
      },
    });
  }

  // --- Activity feed --------------------------------------------------------
  // Enough rows that the org feed and the tree roll-ups have something to show
  // on a fresh install. Identity is (verb, ticket, actor), which is unique here.
  type ActivitySpec = {
    verb: string;
    projectKey: string;
    ticketTitle: string;
    actor: string;
    meta: Record<string, string>;
    daysAgo: number;
  };

  const ACTIVITIES: readonly ActivitySpec[] = [
    {
      verb: "ticket.created",
      projectKey: "AXIA",
      ticketTitle: "Move signing key reconstruction into the enclave",
      actor: "prashant",
      meta: { key: "AXIA-1", type: "TASK" },
      daysAgo: 6,
    },
    {
      verb: "ticket.created",
      projectKey: "AXP",
      ticketTitle: "Wire KYC tier upgrade flow to the provider webhook",
      actor: "pranav",
      meta: { key: "AXP-3", type: "TASK" },
      daysAgo: 5,
    },
    {
      verb: "ticket.created",
      projectKey: "TAP",
      ticketTitle: "Cut order execution latency below 400ms at p95",
      actor: "prashant",
      meta: { key: "TAP-1", type: "TASK" },
      daysAgo: 4,
    },
    {
      verb: "ticket.moved",
      projectKey: "AXP",
      ticketTitle: "Cache FX rates with a 60s TTL and stale-while-revalidate",
      actor: "ritik",
      meta: { from: "To do", to: "In progress" },
      daysAgo: 2,
    },
    {
      verb: "ticket.moved",
      projectKey: "TAP",
      ticketTitle: "Add a slippage guard to the one-tap buy path",
      actor: "steve",
      meta: { from: "In progress", to: "Ready for QA" },
      daysAgo: 1,
    },
    {
      verb: "ticket.moved",
      projectKey: "AXIA",
      ticketTitle: "Pin enclave image digest in the deploy pipeline",
      actor: "ritik",
      meta: { from: "In progress", to: "Ready for QA" },
      daysAgo: 1,
    },
    {
      verb: "test.failed",
      projectKey: "AXP",
      ticketTitle: "INR to AED remittance stalls in PENDING when the quote expires mid-confirm",
      actor: "divya",
      meta: { run: TEST_RUN_NAME, case: "Send an INR to AED remittance with a live FX quote", severity: "BLOCKER" },
      daysAgo: 1,
    },
    {
      verb: "test.failed",
      projectKey: "AXP",
      ticketTitle: "Refunded payment appears twice in the daily settlement report",
      actor: "divya",
      meta: { run: TEST_RUN_NAME, case: "Settlement report matches the ledger for a refunded payment", severity: "CRITICAL" },
      daysAgo: 1,
    },
  ] as const;

  for (const spec of ACTIVITIES) {
    const ticketId = ticketIds.get(spec.ticketTitle);
    if (!ticketId) throw new Error(`Activity refers to unknown ticket "${spec.ticketTitle}"`);
    const actorId = userId(spec.actor);

    const existing = await db.activity.findFirst({
      where: { orgId: org.id, verb: spec.verb, ticketId, actorId },
      select: { id: true },
    });
    if (!existing) {
      await db.activity.create({
        data: {
          orgId: org.id,
          projectId: projectId(spec.projectKey),
          ticketId,
          actorId,
          verb: spec.verb,
          meta: spec.meta,
          createdAt: daysAgo(spec.daysAgo),
        },
      });
    }
  }

  // --- Summary --------------------------------------------------------------
  // Report what is actually in the database rather than what this run wrote, so
  // a second run prints the same numbers as the first. That is the cheapest
  // possible proof that the seed stayed idempotent.
  const inOrg = { project: { orgId: org.id } };
  const totals: ReadonlyArray<readonly [string, number]> = [
    ["orgs", 1],
    ["users", await db.user.count({ where: { memberships: { some: { orgId: org.id } } } })],
    ["memberships", await db.membership.count({ where: { orgId: org.id } })],
    ["projects", await db.project.count({ where: { orgId: org.id } })],
    ["projectMembers", await db.projectMember.count({ where: { project: { orgId: org.id } } })],
    ["columns", await db.column.count({ where: inOrg })],
    ["labels", await db.label.count({ where: inOrg })],
    ["sprints", await db.sprint.count({ where: inOrg })],
    ["tickets", await db.ticket.count({ where: inOrg })],
    ["testCases", await db.testCase.count({ where: inOrg })],
    ["testRuns", await db.testRun.count({ where: inOrg })],
    ["testResults", await db.testResult.count({ where: { testRun: inOrg } })],
    ["activities", await db.activity.count({ where: { orgId: org.id } })],
  ];

  const stale = await db.ticket.count({
    where: { ...inOrg, lastActivityAt: { lt: daysAgo(7) } },
  });

  console.log("");
  console.log("AndX Board seed complete");
  console.log("------------------------");
  for (const [entity, total] of totals) {
    console.log(`  ${entity.padEnd(15)} ${String(total).padStart(3)}`);
  }
  console.log(`  ${"stale tickets".padEnd(15)} ${String(stale).padStart(3)}  (no activity in 7+ days)`);
  console.log("");
  console.log(`  Sign in as ${ADMIN_EMAIL}`);
  console.log(
    process.env.SEED_ADMIN_PASSWORD
      ? "  Password: the value of SEED_ADMIN_PASSWORD in your environment"
      : '  Password: "changeme123" (set SEED_ADMIN_PASSWORD to override)',
  );
  console.log("  The password is applied only to newly created local seed accounts.");
  console.log("");
}

/**
 * Depth is derived from the spec tree rather than stored twice, so the literal
 * data above cannot disagree with itself.
 */
function depthOf(key: string): number {
  let depth = 0;
  let current = PROJECTS.find((p) => p.key === key);
  while (current?.parentKey) {
    depth += 1;
    current = PROJECTS.find((p) => p.key === current?.parentKey);
  }
  return depth;
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
