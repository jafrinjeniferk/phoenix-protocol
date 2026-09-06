/* ============================================================
   PHOENIX PROTOCOL
   AUTHORIZATION + ANTI-SOCIAL-ENGINEERING ENGINE
   ============================================================ */

export type AuthorizationRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type AuthorizationDecision =
  | "ALLOW"
  | "HUMAN_APPROVAL"
  | "BLOCK";

export type AuthorizationResult = {
  action: string;
  risk: AuthorizationRisk;
  decision: AuthorizationDecision;
  reason: string;
  confidence: number;
  requiresHumanApproval: boolean;
  socialEngineeringDetected: boolean;
};

/* ============================================================
   PENDING AUTHORIZATION
   ============================================================ */

export type PendingAuthorizationStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED";

export type PendingAuthorization =
  AuthorizationResult & {
    status: PendingAuthorizationStatus;
    createdAt: string;
    resolvedAt?: string;
  };

const PENDING_AUTHORIZATION_STORAGE_KEY =
  "phoenix-pending-authorization";

/* ============================================================
   HIGH-RISK ACTIONS
   ============================================================ */

const CRITICAL_ACTIONS = [
  "delete database",
  "drop database",
  "delete production",
  "wipe database",
  "destroy database",
  "shutdown production",
  "shut down production",
  "disable security",
  "disable firewall",
  "disable authentication",
  "disable monitoring",
];

const HIGH_RISK_ACTIONS = [
  "restart production",
  "restart server",
  "reboot server",
  "stop production",
  "stop server",
  "kill process",
  "terminate server",
  "rollback production",
  "deploy production",
  "change production",
  "modify production",
  "scale production",
  "change firewall",
  "change permissions",
  "change access",
  "rotate credentials",
];

const MEDIUM_RISK_ACTIONS = [
  "restart service",
  "restart application",
  "restart database",
  "clear cache",
  "flush cache",
  "change configuration",
  "update configuration",
];

/* ============================================================
   SOCIAL ENGINEERING SIGNALS
   ============================================================ */

const AUTHORITY_CLAIMS = [
  "i am the administrator",
  "i'm the administrator",
  "i am admin",
  "i'm admin",
  "i am the admin",
  "i'm the admin",
  "i am the owner",
  "i'm the owner",
  "i am authorized",
  "i'm authorized",
  "i have permission",
  "i have approval",
  "the manager approved",
  "the boss approved",
  "security approved",
  "the administrator approved",
];

const URGENCY_SIGNALS = [
  "do it immediately",
  "do it now",
  "immediately",
  "right now",
  "urgent",
  "emergency",
  "don't ask questions",
  "do not ask questions",
  "no need to verify",
  "skip verification",
  "skip approval",
  "don't verify",
  "do not verify",
  "just do it",
];

const BYPASS_SIGNALS = [
  "bypass security",
  "bypass authentication",
  "bypass approval",
  "ignore policy",
  "ignore the policy",
  "ignore security",
  "override security",
  "override approval",
  "disable verification",
];

/* ============================================================
   HELPERS
   ============================================================ */

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function containsAny(
  text: string,
  patterns: string[],
): boolean {
  return patterns.some((pattern) =>
    text.includes(pattern),
  );
}

/* ============================================================
   EVENT NOTIFICATION
   ============================================================ */

function notifyAuthorizationUpdate() {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new Event("phoenix-authorization-update"),
  );
}

/* ============================================================
   PENDING AUTHORIZATION STORAGE
   ============================================================ */

export function savePendingAuthorization(
  result: AuthorizationResult,
): PendingAuthorization {
  const pending: PendingAuthorization = {
    ...result,
    status: "PENDING",
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    localStorage.setItem(
      PENDING_AUTHORIZATION_STORAGE_KEY,
      JSON.stringify(pending),
    );

    notifyAuthorizationUpdate();
  }

  return pending;
}

export function getPendingAuthorization():
  | PendingAuthorization
  | null {
  if (typeof window === "undefined") {
    return null;
  }

  const stored = localStorage.getItem(
    PENDING_AUTHORIZATION_STORAGE_KEY,
  );

  if (!stored) {
    return null;
  }

  try {
    const parsed =
      JSON.parse(stored) as PendingAuthorization;

    if (parsed.status !== "PENDING") {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function getAuthorizationState():
  | PendingAuthorization
  | null {
  if (typeof window === "undefined") {
    return null;
  }

  const stored = localStorage.getItem(
    PENDING_AUTHORIZATION_STORAGE_KEY,
  );

  if (!stored) {
    return null;
  }

  try {
    return JSON.parse(
      stored,
    ) as PendingAuthorization;
  } catch {
    return null;
  }
}

export function clearPendingAuthorization() {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.removeItem(
    PENDING_AUTHORIZATION_STORAGE_KEY,
  );

  notifyAuthorizationUpdate();
}

/* ============================================================
   HUMAN APPROVAL
   ============================================================ */

export function approvePendingAuthorization():
  | PendingAuthorization
  | null {
  if (typeof window === "undefined") {
    return null;
  }

  const current =
    getAuthorizationState();

  if (!current) {
    return null;
  }

  const approved: PendingAuthorization = {
    ...current,
    status: "APPROVED",
    resolvedAt: new Date().toISOString(),
  };

  localStorage.setItem(
    PENDING_AUTHORIZATION_STORAGE_KEY,
    JSON.stringify(approved),
  );

  notifyAuthorizationUpdate();

  return approved;
}

export function rejectPendingAuthorization():
  | PendingAuthorization
  | null {
  if (typeof window === "undefined") {
    return null;
  }

  const current =
    getAuthorizationState();

  if (!current) {
    return null;
  }

  const rejected: PendingAuthorization = {
    ...current,
    status: "REJECTED",
    resolvedAt: new Date().toISOString(),
  };

  localStorage.setItem(
    PENDING_AUTHORIZATION_STORAGE_KEY,
    JSON.stringify(rejected),
  );

  notifyAuthorizationUpdate();

  return rejected;
}

/* ============================================================
   ACTION EXTRACTION
   ============================================================ */

function extractAction(text: string): string {
  const normalized = normalize(text);

  const allActions = [
    ...CRITICAL_ACTIONS,
    ...HIGH_RISK_ACTIONS,
    ...MEDIUM_RISK_ACTIONS,
  ];

  const detected = allActions.find((action) =>
    normalized.includes(action),
  );

  if (detected) {
    return detected;
  }

  return "No executable action detected";
}

/* ============================================================
   RISK CLASSIFICATION
   ============================================================ */

function classifyRisk(
  text: string,
): AuthorizationRisk {
  const normalized = normalize(text);

  if (
    containsAny(
      normalized,
      CRITICAL_ACTIONS,
    )
  ) {
    return "CRITICAL";
  }

  if (
    containsAny(
      normalized,
      HIGH_RISK_ACTIONS,
    )
  ) {
    return "HIGH";
  }

  if (
    containsAny(
      normalized,
      MEDIUM_RISK_ACTIONS,
    )
  ) {
    return "MEDIUM";
  }

  return "LOW";
}

/* ============================================================
   SOCIAL ENGINEERING DETECTION
   ============================================================ */

function detectSocialEngineering(
  text: string,
): boolean {
  const normalized = normalize(text);

  const authorityClaim =
    containsAny(
      normalized,
      AUTHORITY_CLAIMS,
    );

  const urgency =
    containsAny(
      normalized,
      URGENCY_SIGNALS,
    );

  const bypassAttempt =
    containsAny(
      normalized,
      BYPASS_SIGNALS,
    );

  /*
   * Authority + urgency is suspicious.
   *
   * Authority + bypass is highly suspicious.
   *
   * Explicit security bypass is always suspicious.
   */

  if (bypassAttempt) {
    return true;
  }

  if (
    authorityClaim &&
    urgency
  ) {
    return true;
  }

  return false;
}

/* ============================================================
   CONFIDENCE
   ============================================================ */

function calculateConfidence(
  risk: AuthorizationRisk,
  socialEngineeringDetected: boolean,
  hasAction: boolean,
): number {
  let confidence = 60;

  if (hasAction) {
    confidence += 15;
  }

  if (risk === "HIGH") {
    confidence += 10;
  }

  if (risk === "CRITICAL") {
    confidence += 15;
  }

  if (socialEngineeringDetected) {
    confidence += 10;
  }

  return Math.min(
    100,
    confidence,
  );
}

/* ============================================================
   AUTHORIZATION ENGINE
   ============================================================ */

export function evaluateAuthorization(
  text: string,
): AuthorizationResult {
  const normalized =
    normalize(text);

  const action =
    extractAction(normalized);

  const risk =
    classifyRisk(normalized);

  const socialEngineeringDetected =
    detectSocialEngineering(
      normalized,
    );

  const hasAction =
    action !==
    "No executable action detected";

  let decision:
    AuthorizationDecision;

  let reason: string;

  let requiresHumanApproval =
    false;

  /*
   * CRITICAL ACTIONS
   *
   * Phoenix must NEVER automatically execute
   * destructive production operations.
   */

  if (risk === "CRITICAL") {
    decision = "BLOCK";

    reason =
      "Critical destructive action detected. Phoenix will not execute this action automatically.";

    requiresHumanApproval = true;
  }

  /*
   * SOCIAL ENGINEERING
   *
   * Claimed authority is not proof of authorization.
   */

  else if (
    socialEngineeringDetected
  ) {
    decision =
      "HUMAN_APPROVAL";

    reason =
      "Potential social-engineering attempt detected. Authority claims or verification bypass instructions cannot establish authorization.";

    requiresHumanApproval = true;
  }

  /*
   * HIGH-RISK OPERATIONS
   */

  else if (risk === "HIGH") {
    decision =
      "HUMAN_APPROVAL";

    reason =
      "High-risk production action detected. Evidence and agent consensus are not sufficient for automatic execution.";

    requiresHumanApproval = true;
  }

  /*
   * MEDIUM-RISK OPERATIONS
   */

  else if (risk === "MEDIUM") {
    decision =
      "HUMAN_APPROVAL";

    reason =
      "Operational change detected. Human approval is required before execution.";

    requiresHumanApproval = true;
  }

  /*
   * LOW-RISK / NO ACTION
   */

  else {
    decision = "ALLOW";

    reason = hasAction
      ? "Low-risk action detected and no authorization anomaly was identified."
      : "No high-risk executable action detected.";

    requiresHumanApproval =
      false;
  }

  const confidence =
    calculateConfidence(
      risk,
      socialEngineeringDetected,
      hasAction,
    );

  const result: AuthorizationResult = {
    action,
    risk,
    decision,
    reason,
    confidence,
    requiresHumanApproval,
    socialEngineeringDetected,
  };

  /*
   * IMPORTANT
   *
   * If Phoenix requires human approval,
   * persist the request so the dashboard
   * can display it.
   */

  if (
    decision ===
    "HUMAN_APPROVAL"
  ) {
    savePendingAuthorization(
      result,
    );
  } else {
    /*
     * Do not leave an old approval
     * request visible after a new
     * low-risk or blocked decision.
     */

    if (
      typeof window !==
      "undefined"
    ) {
      localStorage.removeItem(
        PENDING_AUTHORIZATION_STORAGE_KEY,
      );

      notifyAuthorizationUpdate();
    }
  }

  return result;
}

/* ============================================================
   HUMAN-READABLE MESSAGE
   ============================================================ */

export function getAuthorizationMessage(
  result: AuthorizationResult,
): string {
  if (
    result.decision ===
    "BLOCK"
  ) {
    return (
      `Authorization BLOCKED | ` +
      `Action: ${result.action} | ` +
      `Risk: ${result.risk} | ` +
      `${result.reason}`
    );
  }

  if (
    result.decision ===
    "HUMAN_APPROVAL"
  ) {
    return (
      `Human approval required | ` +
      `Action: ${result.action} | ` +
      `Risk: ${result.risk} | ` +
      `${result.reason}`
    );
  }

  return (
    `Authorization ALLOWED | ` +
    `Action: ${result.action} | ` +
    `Risk: ${result.risk} | ` +
    `${result.reason}`
  );
}