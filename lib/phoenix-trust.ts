/**
 * PHOENIX TRUST LEDGER
 *
 * Records the outcome of Phoenix actions and updates
 * the trust score used to influence future autonomy.
 *
 * Independent of Agora.
 */

export type TrustOutcome =
  | "SUCCESS"
  | "PARTIAL"
  | "FAILURE";

export interface TrustLedgerEntry {
  incidentId: string;
  timestamp: number;
  action: string;
  outcome: TrustOutcome;
  previousTrust: number;
  trustChange: number;
  newTrust: number;
  confidence: number;
  autonomyLevel: number;
  note: string;
}

export interface TrustState {
  score: number;
  totalActions: number;
  successfulActions: number;
  partialActions: number;
  failedActions: number;
  successRate: number;
  lastUpdated: number;
}

export const TRUST_STATE_KEY =
  "phoenix-trust-state";

export const TRUST_LEDGER_KEY =
  "phoenix-trust-ledger";

const TRUST_UPDATE_EVENT =
  "phoenix-trust-update";

const DEFAULT_TRUST = 75;

function clamp(value: number): number {
  return Math.max(
    0,
    Math.min(100, Math.round(value)),
  );
}

function emitTrustUpdate(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(
      TRUST_UPDATE_EVENT,
    ),
  );
}

export function getTrustState(): TrustState {
  if (
    typeof window === "undefined"
  ) {
    return {
      score: DEFAULT_TRUST,
      totalActions: 0,
      successfulActions: 0,
      partialActions: 0,
      failedActions: 0,
      successRate: 0,
      lastUpdated: 0,
    };
  }

  const raw =
    localStorage.getItem(
      TRUST_STATE_KEY,
    );

  if (!raw) {
    return {
      score: DEFAULT_TRUST,
      totalActions: 0,
      successfulActions: 0,
      partialActions: 0,
      failedActions: 0,
      successRate: 0,
      lastUpdated: Date.now(),
    };
  }

  try {
    const parsed: unknown =
      JSON.parse(raw);

    if (
      !parsed ||
      typeof parsed !== "object"
    ) {
      throw new Error(
        "Invalid trust state",
      );
    }

    const state =
      parsed as Partial<TrustState>;

    return {
      score:
        typeof state.score === "number"
          ? clamp(state.score)
          : DEFAULT_TRUST,

      totalActions:
        typeof state.totalActions ===
        "number"
          ? state.totalActions
          : 0,

      successfulActions:
        typeof state.successfulActions ===
        "number"
          ? state.successfulActions
          : 0,

      partialActions:
        typeof state.partialActions ===
        "number"
          ? state.partialActions
          : 0,

      failedActions:
        typeof state.failedActions ===
        "number"
          ? state.failedActions
          : 0,

      successRate:
        typeof state.successRate ===
        "number"
          ? state.successRate
          : 0,

      lastUpdated:
        typeof state.lastUpdated ===
        "number"
          ? state.lastUpdated
          : Date.now(),
    };
  } catch {
    return {
      score: DEFAULT_TRUST,
      totalActions: 0,
      successfulActions: 0,
      partialActions: 0,
      failedActions: 0,
      successRate: 0,
      lastUpdated: Date.now(),
    };
  }
}

export function getTrustLedger():
  TrustLedgerEntry[] {
  if (
    typeof window === "undefined"
  ) {
    return [];
  }

  const raw =
    localStorage.getItem(
      TRUST_LEDGER_KEY,
    );

  if (!raw) {
    return [];
  }

  try {
    const parsed: unknown =
      JSON.parse(raw);

    return Array.isArray(parsed)
      ? (parsed as TrustLedgerEntry[])
      : [];
  } catch {
    return [];
  }
}

function calculateTrustChange(
  outcome: TrustOutcome,
  confidence: number,
): number {
  const safeConfidence =
    clamp(confidence);

  if (outcome === "SUCCESS") {
    if (safeConfidence >= 90) {
      return 5;
    }

    if (safeConfidence >= 80) {
      return 4;
    }

    return 3;
  }

  if (outcome === "PARTIAL") {
    return -2;
  }

  if (safeConfidence >= 90) {
    return -8;
  }

  return -5;
}

export function recordTrustOutcome(
  input: {
    incidentId: string;
    action: string;
    outcome: TrustOutcome;
    confidence: number;
    autonomyLevel: number;
    note?: string;
  },
): TrustLedgerEntry {
  const current =
    getTrustState();

  const change =
    calculateTrustChange(
      input.outcome,
      input.confidence,
    );

  const previousTrust =
    current.score;

  const newTrust =
    clamp(
      previousTrust + change,
    );

  const entry:
    TrustLedgerEntry = {
    incidentId:
      input.incidentId,

    timestamp:
      Date.now(),

    action:
      input.action,

    outcome:
      input.outcome,

    previousTrust,

    trustChange:
      change,

    newTrust,

    confidence:
      clamp(input.confidence),

    autonomyLevel:
      input.autonomyLevel,

    note:
      input.note ??
      "Phoenix updated its trust ledger using the observed action outcome.",
  };

  const updatedTotal =
    current.totalActions + 1;

  const successful =
    current.successfulActions +
    (input.outcome ===
    "SUCCESS"
      ? 1
      : 0);

  const partial =
    current.partialActions +
    (input.outcome ===
    "PARTIAL"
      ? 1
      : 0);

  const failed =
    current.failedActions +
    (input.outcome ===
    "FAILURE"
      ? 1
      : 0);

  const successRate =
    updatedTotal > 0
      ? Math.round(
          (successful /
            updatedTotal) *
            100,
        )
      : 0;

  const updatedState:
    TrustState = {
    score: newTrust,
    totalActions:
      updatedTotal,
    successfulActions:
      successful,
    partialActions:
      partial,
    failedActions:
      failed,
    successRate,
    lastUpdated:
      Date.now(),
  };

  if (
    typeof window !==
    "undefined"
  ) {
    const ledger =
      getTrustLedger();

    ledger.push(entry);

    localStorage.setItem(
      TRUST_LEDGER_KEY,
      JSON.stringify(ledger),
    );

    localStorage.setItem(
      TRUST_STATE_KEY,
      JSON.stringify(
        updatedState,
      ),
    );

    emitTrustUpdate();
  }

  return entry;
}

export function getTrustImpactLabel(
  change: number,
): string {
  if (change > 0) {
    return "TRUST INCREASED";
  }

  if (change < 0) {
    return "TRUST DECREASED";
  }

  return "TRUST UNCHANGED";
}

export function getRecommendedAutonomyFromTrust(
  trustScore: number,
): number {
  const score =
    clamp(trustScore);

  if (score < 40) {
    return 0;
  }

  if (score < 60) {
    return 1;
  }

  if (score < 85) {
    return 2;
  }

  return 3;
}

export function clearTrustLedger(): void {
  if (
    typeof window ===
    "undefined"
  ) {
    return;
  }

  localStorage.removeItem(
    TRUST_STATE_KEY,
  );

  localStorage.removeItem(
    TRUST_LEDGER_KEY,
  );

  emitTrustUpdate();
}