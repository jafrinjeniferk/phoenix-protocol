/**
 * PHOENIX GOVERNANCE ENGINE
 *
 * Controls how much autonomy Phoenix is allowed to use.
 * This file is independent from Agora.
 */

export type AutonomyLevel = 0 | 1 | 2 | 3;

export type AuthorizationStatus =
  | "NOT_REQUIRED"
  | "PENDING"
  | "APPROVED"
  | "REJECTED";

export type ActionStatus =
  | "NOT_STARTED"
  | "WAITING_FOR_APPROVAL"
  | "APPROVED"
  | "EXECUTING"
  | "COMPLETED"
  | "FAILED";

export type OutcomeStatus =
  | "UNKNOWN"
  | "MONITORING"
  | "SUCCESS"
  | "PARTIAL"
  | "FAILURE";

export type GovernanceDecision =
  | "BLOCKED"
  | "OBSERVE_ONLY"
  | "CONTROLLED_RESPONSE"
  | "AUTONOMOUS_RESPONSE";

export interface GovernanceInput {
  severity?: string;
  confidence?: number;
  evidenceStatus?: string;
  evidenceCount?: number;
  criticalEvidenceCount?: number;
  conflictStatus?: string;
  consensusStatus?: string;
  consensusConfidence?: number;
  requestedAction?: string;
  authorizationRequired?: boolean;
}

export interface GovernanceResult {
  level: AutonomyLevel;
  levelLabel: "BLOCKED" | "SUPERVISED" | "CONTROLLED" | "AUTONOMOUS";
  decision: GovernanceDecision;
  reason: string;
  authorization: AuthorizationStatus;
  actionStatus: ActionStatus;
  outcome: OutcomeStatus;
  riskScore: number;
  requiresHumanApproval: boolean;
  recommendedAction: string;
}

export interface GovernanceRecord {
  incidentId: string;
  timestamp: number;
  level: AutonomyLevel;
  decision: GovernanceDecision;
  authorization: AuthorizationStatus;
  actionStatus: ActionStatus;
  outcome: OutcomeStatus;
  riskScore: number;
  reason: string;
  action: string;
  approvedBy?: string;
  outcomeNote?: string;
}

export const GOVERNANCE_STATE_KEY = "phoenix-governance-state";
export const GOVERNANCE_HISTORY_KEY = "phoenix-governance-history";
const GOVERNANCE_EVENT = "phoenix-governance-update";

function normalize(value?: string): string {
  return (value ?? "").trim().toUpperCase();
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function riskScore(input: GovernanceInput): number {
  const severity = normalize(input.severity);
  const evidence = normalize(input.evidenceStatus);
  const conflict = normalize(input.conflictStatus);
  const consensus = normalize(input.consensusStatus);
  const confidence = clamp(input.confidence ?? 0);

  let score = 20;

  if (severity === "CRITICAL") score += 55;
  else if (severity === "HIGH") score += 40;
  else if (severity === "MEDIUM") score += 25;
  else score += 10;

  if (evidence === "VERIFIED") score += 5;
  else if (evidence === "WARNING" || evidence === "PARTIAL") score += 15;
  else score += 25;

  if (conflict === "CONFLICT" || conflict === "CONFIRMED_CONFLICT") score += 25;
  else if (conflict === "POTENTIAL_CONFLICT") score += 12;

  if (consensus === "AGREED") score += 5;
  else score += 20;

  score -= Math.round((confidence - 50) / 5);
  return clamp(score);
}

export function calculateGovernance(input: GovernanceInput): GovernanceResult {
  const severity = normalize(input.severity);
  const evidence = normalize(input.evidenceStatus);
  const conflict = normalize(input.conflictStatus);
  const consensus = normalize(input.consensusStatus);
  const confidence = clamp(input.confidence ?? 0);
  const consensusConfidence = clamp(
    input.consensusConfidence ?? confidence,
  );

  const risk = riskScore(input);
  const hasEvidence =
    (input.evidenceCount ?? 0) > 0 ||
    (input.criticalEvidenceCount ?? 0) > 0;

  const conflictDetected =
    conflict === "CONFLICT" ||
    conflict === "CONFIRMED_CONFLICT";

  const verified = evidence === "VERIFIED";
  const agreed = consensus === "AGREED" && consensusConfidence >= 85;

  // L0: do not act.
  if (
    !hasEvidence ||
    !verified ||
    conflictDetected ||
    confidence < 60 ||
    consensus === "DISAGREED"
  ) {
    return {
      level: 0,
      levelLabel: "BLOCKED",
      decision: "BLOCKED",
      reason:
        "Phoenix cannot safely act because evidence is insufficient, confidence is too low, or agent findings conflict.",
      authorization: "PENDING",
      actionStatus: "WAITING_FOR_APPROVAL",
      outcome: "UNKNOWN",
      riskScore: risk,
      requiresHumanApproval: true,
      recommendedAction:
        input.requestedAction ??
        "Collect additional evidence and resolve disagreement before acting.",
    };
  }

  // L1: investigate/monitor under supervision.
  if (!agreed || confidence < 85 || severity === "CRITICAL") {
    return {
      level: 1,
      levelLabel: "SUPERVISED",
      decision: "OBSERVE_ONLY",
      reason:
        "Phoenix has useful evidence but the conditions are not strong enough for a controlled action without human supervision.",
      authorization: "PENDING",
      actionStatus: "WAITING_FOR_APPROVAL",
      outcome: "UNKNOWN",
      riskScore: risk,
      requiresHumanApproval: true,
      recommendedAction:
        input.requestedAction ??
        "Continue investigation and request operator approval for remediation.",
    };
  }

  // L2: verified high-risk response with explicit operator approval.
  if (
    severity === "HIGH" ||
    input.authorizationRequired === true ||
    risk >= 55
  ) {
    return {
      level: 2,
      levelLabel: "CONTROLLED",
      decision: "CONTROLLED_RESPONSE",
      reason:
        "Verified evidence and strong agent consensus permit a controlled response, but human authorization is required before execution.",
      authorization: "PENDING",
      actionStatus: "WAITING_FOR_APPROVAL",
      outcome: "UNKNOWN",
      riskScore: risk,
      requiresHumanApproval: true,
      recommendedAction:
        input.requestedAction ??
        "Stabilize the affected system using a bounded and reversible response.",
    };
  }

  // L3: low-risk high-confidence autonomous response.
  return {
    level: 3,
    levelLabel: "AUTONOMOUS",
    decision: "AUTONOMOUS_RESPONSE",
    reason:
      "Evidence is verified, confidence is high, consensus is strong, and the risk profile permits autonomous action.",
    authorization: "NOT_REQUIRED",
    actionStatus: "APPROVED",
    outcome: "UNKNOWN",
    riskScore: risk,
    requiresHumanApproval: false,
    recommendedAction:
      input.requestedAction ??
      "Execute the predefined low-risk stabilization action and verify the outcome.",
  };
}

function emitUpdate(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(GOVERNANCE_EVENT));
}

function persist(record: GovernanceRecord): void {
  if (typeof window === "undefined") return;

  localStorage.setItem(GOVERNANCE_STATE_KEY, JSON.stringify(record));

  const history = getGovernanceHistory();
  const index = history.findIndex(
    (item) => item.incidentId === record.incidentId,
  );

  if (index >= 0) history[index] = record;
  else history.push(record);

  localStorage.setItem(GOVERNANCE_HISTORY_KEY, JSON.stringify(history));
  emitUpdate();
}

export function saveGovernanceState(
  state: GovernanceResult,
  incidentId: string,
  action?: string,
): GovernanceRecord {
  const record: GovernanceRecord = {
    incidentId,
    timestamp: Date.now(),
    level: state.level,
    decision: state.decision,
    authorization: state.authorization,
    actionStatus: state.actionStatus,
    outcome: state.outcome,
    riskScore: state.riskScore,
    reason: state.reason,
    action: action ?? state.recommendedAction,
  };

  persist(record);
  return record;
}

export function getGovernanceState(): GovernanceRecord | null {
  if (typeof window === "undefined") return null;

  const raw = localStorage.getItem(GOVERNANCE_STATE_KEY);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as GovernanceRecord)
      : null;
  } catch {
    return null;
  }
}

export function getGovernanceHistory(): GovernanceRecord[] {
  if (typeof window === "undefined") return [];

  const raw = localStorage.getItem(GOVERNANCE_HISTORY_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as GovernanceRecord[])
      : [];
  } catch {
    return [];
  }
}

export function approveGovernanceAction(
  incidentId: string,
  approvedBy = "Operator",
): GovernanceRecord | null {
  const current = getGovernanceState();
  if (!current || current.incidentId !== incidentId) return null;
  if (current.level < 1) return null;

  const updated: GovernanceRecord = {
    ...current,
    authorization: "APPROVED",
    actionStatus: "APPROVED",
    approvedBy,
    timestamp: Date.now(),
  };

  persist(updated);
  return updated;
}

export function rejectGovernanceAction(
  incidentId: string,
): GovernanceRecord | null {
  const current = getGovernanceState();
  if (!current || current.incidentId !== incidentId) return null;

  const updated: GovernanceRecord = {
    ...current,
    authorization: "REJECTED",
    actionStatus: "FAILED",
    timestamp: Date.now(),
  };

  persist(updated);
  return updated;
}

export function startGovernanceAction(
  incidentId: string,
): GovernanceRecord | null {
  const current = getGovernanceState();
  if (!current || current.incidentId !== incidentId) return null;
  if (current.authorization !== "APPROVED") return null;

  const updated: GovernanceRecord = {
    ...current,
    actionStatus: "EXECUTING",
    outcome: "MONITORING",
    timestamp: Date.now(),
  };

  persist(updated);
  return updated;
}

export function completeGovernanceAction(
  incidentId: string,
  outcome: "SUCCESS" | "PARTIAL" | "FAILURE" = "SUCCESS",
  outcomeNote = "",
): GovernanceRecord | null {
  const current = getGovernanceState();
  if (!current || current.incidentId !== incidentId) return null;

  const updated: GovernanceRecord = {
    ...current,
    actionStatus: outcome === "FAILURE" ? "FAILED" : "COMPLETED",
    outcome,
    outcomeNote,
    timestamp: Date.now(),
  };

  persist(updated);
  return updated;
}

export function clearGovernanceState(): void {
  if (typeof window === "undefined") return;

  localStorage.removeItem(GOVERNANCE_STATE_KEY);
  emitUpdate();
}
