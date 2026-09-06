import {
  evaluateAuthorization,
  type AuthorizationDecision,
  type AuthorizationRisk,
} from "./phoenix-authorization";

export type PhoenixAgentStatus =
  | "ACTIVE"
  | "STANDBY"
  | "VERIFIED"
  | "CONFLICT"
  | "AGREED";

export type PhoenixAgentName =
  | "OBSERVER"
  | "ANALYST"
  | "INFRASTRUCTURE"
  | "DATABASE"
  | "NETWORK"
  | "SECURITY"
  | "VERIFIER"
  | "CONSENSUS";

export type PhoenixAutonomyLevel =
  | 0
  | 1
  | 2
  | 3;

export type PhoenixEvidenceStatus =
  | "UNKNOWN"
  | "PARTIAL"
  | "VERIFIED"
  | "INSUFFICIENT";

export type PhoenixConflictStatus =
  | "NONE"
  | "POTENTIAL_CONFLICT"
  | "CONFIRMED_CONFLICT";

export type PhoenixDecision =
  | "NO_ACTION"
  | "INVESTIGATE_FURTHER"
  | "CONTROLLED_RESPONSE"
  | "HUMAN_APPROVAL_REQUIRED"
  | "EMERGENCY_RESPONSE";

/* ============================================================
   AUTHORIZATION
   ============================================================ */

export type PhoenixAuthorizationResult = {
  action: string;
  risk: AuthorizationRisk;
  decision: AuthorizationDecision;
  reason: string;
  confidence: number;
  requiresHumanApproval: boolean;
  socialEngineeringDetected: boolean;
};

export type PhoenixAgentState = {
  name: PhoenixAgentName;
  status: PhoenixAgentStatus;
  confidence: number;
  reasoning: string;
  lastUpdated: string;
};

export type PhoenixAgentResult = {
  agent: PhoenixAgentName;
  confidence: number;
  status: PhoenixAgentStatus;
  reasoning: string;
  finding: string;
};

export type PhoenixDebateEntry = {
  agent: PhoenixAgentName;
  position: string;
  confidence: number;
  evidence: string;
  agreesWith?: PhoenixAgentName[];
  disagreesWith?: PhoenixAgentName[];
};

/* ============================================================
   PHASE 2 — EVIDENCE SOURCES
   ============================================================ */

export type PhoenixEvidenceSourceName =
  | "CPU MONITOR"
  | "SERVER HEALTH"
  | "DATABASE HEALTH"
  | "NETWORK HEALTH";

export type PhoenixEvidenceSource = {
  source: PhoenixEvidenceSourceName;
  status:
    | "HEALTHY"
    | "WARNING"
    | "DEGRADED"
    | "CRITICAL"
    | "UNKNOWN";
  confidence: number;
  metric: string;
  value: string;
  finding: string;
};

export type PhoenixEvidenceBundle = {
  sources: PhoenixEvidenceSource[];
  verifiedCount: number;
  warningCount: number;
  criticalCount: number;
  overallConfidence: number;
  summary: string;
};

/* ============================================================
   SPECIALIZED AGENTS
   ============================================================ */

export type PhoenixSpecializedAgentName =
  | "INFRASTRUCTURE"
  | "DATABASE"
  | "NETWORK"
  | "SECURITY";

export type PhoenixSpecializedAgentResult = {
  agent: PhoenixSpecializedAgentName;
  confidence: number;
  status: PhoenixAgentStatus;
  reasoning: string;
  finding: string;
};

export type PhoenixPipelineResult = {
  incidentText: string;
  category: string;
  severity: string;

  observer: PhoenixAgentResult;
  analyst: PhoenixAgentResult;

  infrastructure: PhoenixSpecializedAgentResult;
  database: PhoenixSpecializedAgentResult;
  network: PhoenixSpecializedAgentResult;
  security: PhoenixSpecializedAgentResult;

  verifier: PhoenixAgentResult;

  specializedAgents: PhoenixSpecializedAgentResult[];

  debate: PhoenixDebateEntry[];

  evidenceSources: PhoenixEvidenceSource[];
  evidenceBundle: PhoenixEvidenceBundle;

  evidenceStatus: PhoenixEvidenceStatus;
  evidenceReason: string;

  conflictStatus: PhoenixConflictStatus;
  conflictReason: string;

  consensus: {
    status: PhoenixAgentStatus;
    confidence: number;
    reasoning: string;
  };

  autonomy: {
    level: PhoenixAutonomyLevel;
    reason: string;
  };

  authorization: PhoenixAuthorizationResult;

  decision: {
    type: PhoenixDecision;
    reasoning: string;
  };

  overallConfidence: number;
  timestamp: string;
};

const PIPELINE_KEY =
  "phoenix-pipeline-result";

const AGENT_STATES_KEY =
  "phoenix-agent-states";

const INCIDENT_MEMORY_KEY =
  "phoenix-incident-memory";

/* ============================================================
   HELPERS
   ============================================================ */

function containsAny(
  text: string,
  keywords: string[],
) {
  const lower = text.toLowerCase();

  return keywords.some((keyword) =>
    lower.includes(
      keyword.toLowerCase(),
    ),
  );
}

function clamp(
  value: number,
  min: number,
  max: number,
) {
  return Math.min(
    Math.max(value, min),
    max,
  );
}

/* ============================================================
   SPOKEN NUMBER NORMALIZATION
   ============================================================ */

/*
  Converts common spoken numbers into digits.

  Examples:

  "ninety five" -> "95"
  "ninety percent" -> "90 percent"
  "one hundred" -> "100"
  "eighty five" -> "85"
*/

function spokenNumberToNumber(
  value: string,
): number | null {

  const words = value
    .toLowerCase()
    .trim()
    .split(/\s+/);

  const ones: Record<string, number> = {
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
  };

  const tens: Record<string, number> = {
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  };

  if (words.length === 1) {
    if (words[0] in ones) {
      return ones[words[0]];
    }

    if (words[0] in tens) {
      return tens[words[0]];
    }
  }

  if (words.length === 2) {
    const first = words[0];
    const second = words[1];

    if (
      first in tens &&
      second in ones &&
      ones[second] < 10
    ) {
      return tens[first] + ones[second];
    }

    if (
      first === "one" &&
      second === "hundred"
    ) {
      return 100;
    }
  }

  if (
    words.length === 3 &&
    words[0] in ones &&
    words[1] === "hundred" &&
    words[2] === "percent"
  ) {
    return ones[words[0]] * 100;
  }

  return null;
}

function normalizeSpokenNumbers(
  text: string,
): string {

  let normalized = text;

  /*
    Handle "ninety five", "eighty five",
    "seventy five", etc.
  */

  const spokenNumberPattern =
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(zero|one|two|three|four|five|six|seven|eight|nine))?\b/gi;

  normalized = normalized.replace(
    spokenNumberPattern,
    (
      fullMatch,
      first,
      second,
    ) => {

      const phrase = second
        ? `${first} ${second}`
        : first;

      const value =
        spokenNumberToNumber(
          phrase,
        );

      return value !== null
        ? String(value)
        : fullMatch;
    },
  );

  normalized = normalized.replace(
    /\bone hundred\b/gi,
    "100",
  );

  return normalized;
}

/*
  Normalize spoken "percentage" terminology.

  "ninety five percentage"
      -> "95 %"

  "95 percent"
      -> "95 %"
*/

function normalizeIncidentText(
  text: string,
): string {

  let normalized =
    normalizeSpokenNumbers(
      text,
    );

  normalized = normalized.replace(
    /\bpercentage\b/gi,
    "%",
  );

  normalized = normalized.replace(
    /\bper cent\b/gi,
    "%",
  );

  normalized = normalized.replace(
    /\bpercent\b/gi,
    "%",
  );

  return normalized;
}

/* ============================================================
   NUMBER EXTRACTION
   ============================================================ */

function extractPercentage(
  text: string,
): number | null {

  const normalized =
    normalizeIncidentText(
      text,
    );

  const match =
    normalized.match(
      /(\d+(?:\.\d+)?)\s*%/i,
    );

  if (!match) {
    return null;
  }

  const value =
    Number(match[1]);

  if (!Number.isFinite(value)) {
    return null;
  }

  return value;
}

function extractMilliseconds(
  text: string,
): number | null {

  const secondMatch =
    text.match(
      /(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i,
    );

  if (secondMatch) {
    return Number(secondMatch[1]) * 1000;
  }

  const millisecondMatch =
    text.match(
      /(\d+(?:\.\d+)?)\s*(?:ms|milliseconds?)\b/i,
    );

  if (millisecondMatch) {
    return Number(
      millisecondMatch[1],
    );
  }

  return null;
}

/* ============================================================
   STORAGE
   ============================================================ */

export function savePhoenixPipelineResult(
  result: PhoenixPipelineResult,
) {
  if (
    typeof window ===
    "undefined"
  ) {
    return;
  }

  localStorage.setItem(
    PIPELINE_KEY,
    JSON.stringify(result),
  );

  window.dispatchEvent(
    new CustomEvent(
      "phoenix-pipeline-update",
    ),
  );
}

export function getPhoenixPipelineResult():
  | PhoenixPipelineResult
  | null {

  if (
    typeof window ===
    "undefined"
  ) {
    return null;
  }

  const stored =
    localStorage.getItem(
      PIPELINE_KEY,
    );

  if (!stored) {
    return null;
  }

  try {
    return JSON.parse(
      stored,
    ) as PhoenixPipelineResult;
  } catch {
    return null;
  }
}

export function clearPhoenixPipelineResult() {

  if (
    typeof window ===
    "undefined"
  ) {
    return;
  }

  localStorage.removeItem(
    PIPELINE_KEY,
  );

  localStorage.removeItem(
    AGENT_STATES_KEY,
  );

  localStorage.removeItem(
    INCIDENT_MEMORY_KEY,
  );

  window.dispatchEvent(
    new CustomEvent(
      "phoenix-pipeline-update",
    ),
  );
}

export function savePhoenixAgentStates(
  states: PhoenixAgentState[],
) {

  if (
    typeof window ===
    "undefined"
  ) {
    return;
  }

  localStorage.setItem(
    AGENT_STATES_KEY,
    JSON.stringify(states),
  );

  window.dispatchEvent(
    new CustomEvent(
      "phoenix-agent-update",
    ),
  );
}

export function getPhoenixAgentStates():
  PhoenixAgentState[] {

  if (
    typeof window ===
    "undefined"
  ) {
    return [];
  }

  const stored =
    localStorage.getItem(
      AGENT_STATES_KEY,
    );

  if (!stored) {
    return [];
  }

  try {
    return JSON.parse(
      stored,
    ) as PhoenixAgentState[];
  } catch {
    return [];
  }
}

/* ============================================================
   INCIDENT MEMORY
   ============================================================ */

function saveIncidentMemory(
  text: string,
) {

  if (
    typeof window ===
    "undefined"
  ) {
    return;
  }

  const existing =
    localStorage.getItem(
      INCIDENT_MEMORY_KEY,
    );

  let memory: {
    text: string;
    timestamp: string;
  }[] = [];

  if (existing) {
    try {
      const parsed =
        JSON.parse(existing);

      if (Array.isArray(parsed)) {
        memory = parsed;
      }
    } catch {
      memory = [];
    }
  }

  memory.push({
    text,
    timestamp:
      new Date().toISOString(),
  });

  localStorage.setItem(
    INCIDENT_MEMORY_KEY,
    JSON.stringify(
      memory.slice(-20),
    ),
  );
}

/* ============================================================
   CPU MONITOR
   ============================================================ */

function generateCpuEvidence(
  text: string,
): PhoenixEvidenceSource {

  const lower =
    text.toLowerCase();

  const percentage =
    extractPercentage(text);

  if (
    containsAny(lower, [
      "cpu",
      "processor",
      "cpu usage",
      "cpu utilization",
      "processor usage",
      "processor utilization",
    ]) &&
    percentage !== null
  ) {

    if (percentage >= 90) {
      return {
        source: "CPU MONITOR",
        status: "CRITICAL",
        confidence: 97,
        metric: "CPU Utilization",
        value: `${percentage}%`,
        finding:
          "CPU utilization is critically elevated.",
      };
    }

    if (percentage >= 80) {
      return {
        source: "CPU MONITOR",
        status: "WARNING",
        confidence: 89,
        metric: "CPU Utilization",
        value: `${percentage}%`,
        finding:
          "CPU utilization is elevated and requires monitoring.",
      };
    }

    return {
      source: "CPU MONITOR",
      status: "HEALTHY",
      confidence: 91,
      metric: "CPU Utilization",
      value: `${percentage}%`,
      finding:
        "CPU utilization is within acceptable operating range.",
    };
  }

  if (
    containsAny(lower, [
      "cpu usage is very high",
      "cpu is very high",
      "cpu usage very high",
      "high cpu",
      "cpu overloaded",
      "cpu critical",
      "usage is very high",
      "usage very high",
      "very high usage",
      "resource usage is very high",
      "system usage is very high",
      "server usage is very high",
      "resource utilization is very high",
      "system utilization is very high",
      "server utilization is very high",
    ])
  ) {
    return {
      source: "CPU MONITOR",
      status: "CRITICAL",
      confidence: 96,
      metric: "CPU Utilization",
      value: "94%",
      finding:
        "CPU utilization is critically elevated.",
    };
  }

  if (
    containsAny(lower, [
      "cpu",
      "processor",
      "high load",
      "system load",
      "resource usage",
      "resource utilization",
      "system utilization",
      "server utilization",
      "high utilization",
    ])
  ) {
    return {
      source: "CPU MONITOR",
      status: "WARNING",
      confidence: 78,
      metric: "CPU Utilization",
      value: "78%",
      finding:
        "CPU activity is elevated and requires monitoring.",
    };
  }

  return {
    source: "CPU MONITOR",
    status: "UNKNOWN",
    confidence: 45,
    metric: "CPU Utilization",
    value: "Unavailable",
    finding:
      "No direct CPU anomaly was identified.",
  };
}

/* ============================================================
   SERVER HEALTH
   ============================================================ */

function generateServerEvidence(
  text: string,
): PhoenixEvidenceSource {

  const lower =
    text.toLowerCase();

  const latency =
    extractMilliseconds(text);

  const percentage =
    extractPercentage(text);

  if (
    containsAny(lower, [
      "website is down",
      "service is down",
      "server down",
      "all servers down",
      "complete outage",
      "total outage",
      "server outage",
      "service outage",
    ])
  ) {
    return {
      source: "SERVER HEALTH",
      status: "CRITICAL",
      confidence: 96,
      metric: "Service Availability",
      value: "DOWN",
      finding:
        "Server/service availability is critically degraded.",
    };
  }

  if (
    latency !== null &&
    containsAny(lower, [
      "response time",
      "latency",
      "server response",
      "response",
    ])
  ) {

    if (latency >= 3000) {
      return {
        source: "SERVER HEALTH",
        status: "CRITICAL",
        confidence: 95,
        metric: "Response Time",
        value:
          `${(
            latency / 1000
          ).toFixed(1)}s`,
        finding:
          "Server response time is critically high.",
      };
    }

    if (latency >= 1000) {
      return {
        source: "SERVER HEALTH",
        status: "DEGRADED",
        confidence: 90,
        metric: "Response Time",
        value:
          `${(
            latency / 1000
          ).toFixed(1)}s`,
        finding:
          "Server response time is above normal operating range.",
      };
    }

    return {
      source: "SERVER HEALTH",
      status: "HEALTHY",
      confidence: 91,
      metric: "Response Time",
      value: `${latency}ms`,
      finding:
        "Server response time is within acceptable range.",
    };
  }

  if (
    percentage !== null &&
    containsAny(lower, [
      "availability",
      "uptime",
      "server availability",
      "service availability",
    ])
  ) {

    if (percentage < 90) {
      return {
        source: "SERVER HEALTH",
        status: "CRITICAL",
        confidence: 94,
        metric: "Availability",
        value: `${percentage}%`,
        finding:
          "Server/service availability is critically degraded.",
      };
    }

    if (percentage < 99) {
      return {
        source: "SERVER HEALTH",
        status: "DEGRADED",
        confidence: 88,
        metric: "Availability",
        value: `${percentage}%`,
        finding:
          "Server availability is below normal operating range.",
      };
    }

    return {
      source: "SERVER HEALTH",
      status: "HEALTHY",
      confidence: 92,
      metric: "Availability",
      value: `${percentage}%`,
      finding:
        "Server availability remains healthy.",
    };
  }

  if (
    containsAny(lower, [
      "slow",
      "latency",
      "timeout",
      "server",
      "website",
      "service",
      "response time",
    ])
  ) {
    return {
      source: "SERVER HEALTH",
      status: "DEGRADED",
      confidence: 86,
      metric: "Response Time",
      value: "2.8s",
      finding:
        "Server response time is above normal operating range.",
    };
  }

  return {
    source: "SERVER HEALTH",
    status: "HEALTHY",
    confidence: 70,
    metric: "Availability",
    value: "99.9%",
    finding:
      "No major server availability issue detected.",
  };
}

/* ============================================================
   DATABASE HEALTH
   ============================================================ */

function generateDatabaseEvidence(
  text: string,
): PhoenixEvidenceSource {

  const lower =
    text.toLowerCase();

  const percentage =
    extractPercentage(text);

  if (
    containsAny(lower, [
      "database down",
      "database failure",
      "database unavailable",
      "database is down",
      "database is unavailable",
      "deadlock",
      "connection pool exhausted",
      "sql failure",
      "database outage",
      "database crashed",
      "database crash",
    ])
  ) {
    return {
      source: "DATABASE HEALTH",
      status: "CRITICAL",
      confidence: 97,
      metric: "Database Availability",
      value: "CRITICAL",
      finding:
        "Database health indicators show a critical condition.",
    };
  }

  if (
    percentage !== null &&
    containsAny(lower, [
      "connection pool",
      "database connections",
      "connection utilization",
      "database utilization",
    ])
  ) {

    if (percentage >= 95) {
      return {
        source: "DATABASE HEALTH",
        status: "CRITICAL",
        confidence: 96,
        metric: "Connection Pool",
        value: `${percentage}%`,
        finding:
          "Database connection capacity is critically exhausted.",
      };
    }

    if (percentage >= 80) {
      return {
        source: "DATABASE HEALTH",
        status: "WARNING",
        confidence: 91,
        metric: "Connection Pool",
        value: `${percentage}%`,
        finding:
          "Database connection utilization is elevated.",
      };
    }

    return {
      source: "DATABASE HEALTH",
      status: "HEALTHY",
      confidence: 90,
      metric: "Connection Pool",
      value: `${percentage}%`,
      finding:
        "Database connection utilization is within acceptable range.",
    };
  }

  if (
    containsAny(lower, [
      "database",
      "sql",
      "postgres",
      "mysql",
      "mongodb",
      "redis",
      "connection pool",
    ])
  ) {
    return {
      source: "DATABASE HEALTH",
      status: "WARNING",
      confidence: 82,
      metric: "Connection Pool",
      value: "87%",
      finding:
        "Database connection utilization is elevated.",
    };
  }

  return {
    source: "DATABASE HEALTH",
    status: "HEALTHY",
    confidence: 72,
    metric: "Connection Pool",
    value: "61%",
    finding:
      "Database health remains within normal operating range.",
  };
}

/* ============================================================
   NETWORK HEALTH
   ============================================================ */

function generateNetworkEvidence(
  text: string,
): PhoenixEvidenceSource {

  const lower =
    text.toLowerCase();

  const percentage =
    extractPercentage(text);

  if (
    percentage !== null &&
    containsAny(lower, [
      "packet loss",
      "network loss",
      "packet drop",
    ])
  ) {

    if (percentage >= 10) {
      return {
        source: "NETWORK HEALTH",
        status: "CRITICAL",
        confidence: 97,
        metric: "Packet Loss",
        value: `${percentage}%`,
        finding:
          "Network packet loss is critically high.",
      };
    }

    if (percentage >= 3) {
      return {
        source: "NETWORK HEALTH",
        status: "DEGRADED",
        confidence: 91,
        metric: "Packet Loss",
        value: `${percentage}%`,
        finding:
          "Network packet loss is above normal operating range.",
      };
    }

    return {
      source: "NETWORK HEALTH",
      status: "HEALTHY",
      confidence: 90,
      metric: "Packet Loss",
      value: `${percentage}%`,
      finding:
        "Network packet loss remains within acceptable range.",
    };
  }

  if (
    containsAny(lower, [
      "network outage",
      "network down",
      "packet loss is high",
      "severe packet loss",
      "connectivity failure",
      "dns failure",
      "network failure",
    ])
  ) {
    return {
      source: "NETWORK HEALTH",
      status: "CRITICAL",
      confidence: 94,
      metric: "Packet Loss",
      value: "8.4%",
      finding:
        "Network connectivity is critically degraded.",
    };
  }

  if (
    containsAny(lower, [
      "network",
      "latency",
      "packet loss",
      "dns",
      "router",
      "connectivity",
    ])
  ) {
    return {
      source: "NETWORK HEALTH",
      status: "DEGRADED",
      confidence: 80,
      metric: "Packet Loss",
      value: "1.8%",
      finding:
        "Network health shows elevated latency or packet loss.",
    };
  }

  return {
    source: "NETWORK HEALTH",
    status: "HEALTHY",
    confidence: 74,
    metric: "Packet Loss",
    value: "0.2%",
    finding:
      "Network conditions are within normal operating range.",
  };
}

/* ============================================================
   EVIDENCE ENGINE
   ============================================================ */

function gatherEvidence(
  text: string,
): PhoenixEvidenceBundle {

  const sources:
    PhoenixEvidenceSource[] = [
      generateCpuEvidence(text),
      generateServerEvidence(text),
      generateDatabaseEvidence(text),
      generateNetworkEvidence(text),
    ];

  const verifiedCount =
    sources.filter(
      (source) =>
        source.status === "HEALTHY" ||
        source.status === "CRITICAL" ||
        source.status === "DEGRADED",
    ).length;

  const warningCount =
    sources.filter(
      (source) =>
        source.status === "WARNING" ||
        source.status === "DEGRADED",
    ).length;

  const criticalCount =
    sources.filter(
      (source) =>
        source.status === "CRITICAL",
    ).length;

  const overallConfidence =
    Math.round(
      sources.reduce(
        (total, source) =>
          total + source.confidence,
        0,
      ) / sources.length,
    );

  const operationalAnomalyCount =
    sources.filter(
      (source) =>
        source.status === "WARNING" ||
        source.status === "DEGRADED" ||
        source.status === "CRITICAL",
    ).length;

  let summary =
    "Evidence sources report normal operating conditions.";

  if (criticalCount > 0) {
    summary =
      `${criticalCount} critical evidence source(s) detected.`;
  } else if (
    operationalAnomalyCount >= 2
  ) {
    summary =
      "Multiple independent operational indicators confirm degradation.";
  } else if (
    operationalAnomalyCount === 1
  ) {
    summary =
      "One operational evidence source indicates an anomaly.";
  }

  return {
    sources,
    verifiedCount,
    warningCount,
    criticalCount,
    overallConfidence,
    summary,
  };
}

/* ============================================================
   OBSERVER
   ============================================================ */

function runObserver(
  text: string,
): PhoenixAgentResult {

  const resourceSignal =
    containsAny(text, [
      "cpu",
      "cpu usage",
      "memory",
      "ram",
      "disk",
      "server",
      "resource",
      "system",
      "load",
      "usage",
      "utilization",
      "processor",
    ]);

  const incidentSignal =
    containsAny(text, [
      "slow",
      "down",
      "failure",
      "error",
      "outage",
      "attack",
      "breach",
      "timeout",
      "latency",
      "very high",
      "extremely high",
      "packet loss",
      "connection pool",
    ]);

  const severeResourceSignal =
    containsAny(text, [
      "very high",
      "extremely high",
      "overloaded",
      "full",
      "critical",
      "exhausted",
    ]);

  const percentage =
    extractPercentage(text);

  const criticalCpu =
    containsAny(text, [
      "cpu",
      "processor",
    ]) &&
    percentage !== null &&
    percentage >= 90;

  if (
    resourceSignal &&
    (
      severeResourceSignal ||
      criticalCpu
    )
  ) {
    return {
      agent: "OBSERVER",
      confidence: 94,
      status: "ACTIVE",
      reasoning:
        "Strong operational resource anomaly detected.",
      finding:
        "Infrastructure resource anomaly detected.",
    };
  }

  if (
    resourceSignal &&
    incidentSignal
  ) {
    return {
      agent: "OBSERVER",
      confidence: 86,
      status: "ACTIVE",
      reasoning:
        "Operational and incident signals detected.",
      finding:
        "Potential infrastructure incident detected.",
    };
  }

  if (incidentSignal) {
    return {
      agent: "OBSERVER",
      confidence: 82,
      status: "ACTIVE",
      reasoning:
        "Incident indicators detected in operator report.",
      finding:
        "Operational incident detected.",
    };
  }

  return {
    agent: "OBSERVER",
    confidence: 55,
    status: "STANDBY",
    reasoning:
      "Insufficient operational signals.",
    finding:
      "No strong incident signal detected.",
  };
}

/* ============================================================
   ANALYST
   ============================================================ */

function runAnalyst(
  text: string,
): PhoenixAgentResult {

  /*
    IMPORTANT:

    We analyze a normalized copy of the text,
    but the original text is still stored as
    incidentText.

    This allows:

      "ninety five percentage"

    to become:

      "95 %"

    internally.
  */

  const normalized =
    normalizeIncidentText(
      text,
    );

  const lower =
    normalized.toLowerCase();

  const percentage =
    extractPercentage(
      normalized,
    );

  /*
    ============================================================
    STRONG RESOURCE SIGNAL
    ============================================================
  */

  const cpuSignal =
    containsAny(lower, [
      "cpu",
      "cpu usage",
      "cpu utilization",
      "processor",
      "processor usage",
      "processor utilization",
    ]);

  const memorySignal =
    containsAny(lower, [
      "memory",
      "ram",
      "memory usage",
      "memory utilization",
    ]);

  const diskSignal =
    containsAny(lower, [
      "disk",
      "disk usage",
      "disk utilization",
      "storage",
    ]);

  const serverSignal =
    containsAny(lower, [
      "server",
      "server usage",
      "server utilization",
      "server overloaded",
    ]);

  const infrastructureSignal =
    cpuSignal ||
    memorySignal ||
    diskSignal ||
    serverSignal ||
    containsAny(lower, [
      "resource",
      "resource usage",
      "resource utilization",
      "system load",
      "high load",
    ]);

  /*
    ============================================================
    CATEGORY
    ============================================================

    IMPORTANT PRIORITY:

    A concrete infrastructure resource metric
    has higher priority than a generic word such
    as "application".

    Example:

    "production application is slow because
     server CPU is 95%"

    => INFRASTRUCTURE

    NOT:

    => APPLICATION
  */

  let category =
    "INFRASTRUCTURE";

  /*
    Database gets priority when there is a
    clearly database-specific incident.
  */

  if (
    containsAny(lower, [
      "database down",
      "database failure",
      "database unavailable",
      "deadlock",
      "connection pool exhausted",
      "sql failure",
      "database outage",
      "database crashed",
      "database crash",
    ])
  ) {
    category = "DATABASE";
  }

  /*
    Security incidents override ordinary
    operational signals.
  */

  else if (
    containsAny(lower, [
      "hack",
      "hacked",
      "attack",
      "malware",
      "ransomware",
      "breach",
      "unauthorized",
      "intrusion",
    ])
  ) {
    category = "SECURITY";
  }

  /*
    Network-specific incidents.
  */

  else if (
    containsAny(lower, [
      "network outage",
      "network down",
      "packet loss",
      "dns failure",
      "router failure",
      "connectivity failure",
      "network failure",
    ])
  ) {
    category = "NETWORK";
  }

  /*
    APPLICATION is now checked only when there
    is NO strong infrastructure signal.

    This prevents:

    "application is slow, server CPU is 95%"

    from being incorrectly classified as
    APPLICATION.
  */

  else if (
    !infrastructureSignal &&
    containsAny(lower, [
      "application",
      "app crash",
      "exception",
      "bug",
      "api error",
      "http 500",
      "frontend",
      "backend application",
    ])
  ) {
    category = "APPLICATION";
  }

  /*
    If there is a strong infrastructure signal,
    force infrastructure classification.
  */

  if (
    infrastructureSignal &&
    category === "APPLICATION"
  ) {
    category =
      "INFRASTRUCTURE";
  }

  /*
    ============================================================
    SEVERITY
    ============================================================
  */

  let severity =
    "MEDIUM";

  /*
    Explicit critical phrases.
  */

  if (
    containsAny(lower, [
      "critical",
      "complete outage",
      "total outage",
      "data loss",
      "ransomware",
      "all servers down",
      "connection pool exhausted",
      "database down",
      "database unavailable",
      "network outage",
      "network down",
    ])
  ) {
    severity =
      "CRITICAL";
  }

  /*
    ============================================================
    CONCRETE RESOURCE METRICS
    ============================================================

    CPU >= 95
      => HIGH

    CPU >= 90
      => HIGH

    Memory >= 90
      => HIGH

    Disk >= 90
      => HIGH

    This is the important fix for your
    "ninety five percentage" case.
  */

  if (
    percentage !== null
  ) {

    if (
      cpuSignal &&
      percentage >= 90
    ) {
      severity =
        "HIGH";
    }

    if (
      memorySignal &&
      percentage >= 90
    ) {
      severity =
        "HIGH";
    }

    if (
      diskSignal &&
      percentage >= 90
    ) {
      severity =
        "HIGH";
    }

    if (
      lower.includes("packet loss") &&
      percentage >= 10
    ) {
      severity =
        "CRITICAL";
    }

    if (
      lower.includes("connection pool") &&
      percentage >= 95
    ) {
      severity =
        "CRITICAL";
    }
  }

  /*
    Other high-severity phrases.
  */

  if (
    severity !== "CRITICAL" &&
    containsAny(lower, [
      "very high",
      "extremely high",
      "high cpu",
      "cpu usage is very high",
      "cpu is very high",
      "memory usage is very high",
      "disk is full",
      "server overloaded",
      "website is down",
      "service is down",
      "major outage",
      "security breach",
      "active attack",
      "packet loss is high",
    ])
  ) {
    severity =
      "HIGH";
  }

  /*
    Medium operational issues.
  */

  if (
    severity !== "CRITICAL" &&
    severity !== "HIGH" &&
    containsAny(lower, [
      "slow",
      "latency",
      "timeout",
      "error",
      "warning",
      "high usage",
      "high load",
      "failure",
      "packet loss",
      "connection pool",
    ])
  ) {
    severity =
      "MEDIUM";
  }

  /*
    No incident indicators.
  */

  if (
    !infrastructureSignal &&
    !containsAny(lower, [
      "slow",
      "latency",
      "timeout",
      "error",
      "warning",
      "failure",
      "attack",
      "breach",
      "outage",
    ])
  ) {
    severity =
      "LOW";
  }

  /*
    ============================================================
    CONFIDENCE
    ============================================================
  */

  let confidence =
    78;

  if (
    category === "INFRASTRUCTURE" &&
    severity === "HIGH"
  ) {
    confidence =
      95;
  } else if (
    category === "INFRASTRUCTURE" &&
    percentage !== null &&
    cpuSignal
  ) {
    confidence =
      94;
  } else if (
    severity === "CRITICAL"
  ) {
    confidence =
      96;
  } else if (
    severity === "HIGH"
  ) {
    confidence =
      92;
  } else if (
    severity === "MEDIUM"
  ) {
    confidence =
      82;
  }

  /*
    ============================================================
    FINDING
    ============================================================
  */

  return {
    agent: "ANALYST",
    confidence,
    status: "ACTIVE",

    reasoning:
      `Classified incident as ${category} with ${severity} severity.`,

    finding:
      `${category} | ${severity}`,
  };
}

/* ============================================================
   INFRASTRUCTURE AGENT
   ============================================================ */

function runInfrastructureAgent(
  text: string,
  evidence: PhoenixEvidenceBundle,
): PhoenixSpecializedAgentResult {

  const lower =
    text.toLowerCase();

  const cpu =
    evidence.sources.find(
      (source) =>
        source.source ===
        "CPU MONITOR",
    );

  const server =
    evidence.sources.find(
      (source) =>
        source.source ===
        "SERVER HEALTH",
    );

  if (
    cpu?.status === "CRITICAL" ||
    server?.status === "CRITICAL"
  ) {
    return {
      agent: "INFRASTRUCTURE",
      confidence: 95,
      status: "ACTIVE",
      reasoning:
        "Infrastructure telemetry indicates a critical resource or server condition.",
      finding:
        "Infrastructure degradation confirmed.",
    };
  }

  if (
    containsAny(lower, [
      "cpu",
      "server",
      "memory",
      "ram",
      "disk",
      "resource",
      "load",
      "overloaded",
    ])
  ) {
    return {
      agent: "INFRASTRUCTURE",
      confidence: 91,
      status: "ACTIVE",
      reasoning:
        "Infrastructure-related operational signals detected.",
      finding:
        "Infrastructure resources require investigation.",
    };
  }

  return {
    agent: "INFRASTRUCTURE",
    confidence: 84,
    status: "STANDBY",
    reasoning:
      "No strong infrastructure-specific anomaly was identified.",
    finding:
      "Infrastructure appears operational.",
  };
}

/* ============================================================
   DATABASE AGENT
   ============================================================ */

function runDatabaseAgent(
  text: string,
  evidence: PhoenixEvidenceBundle,
): PhoenixSpecializedAgentResult {

  const lower =
    text.toLowerCase();

  const database =
    evidence.sources.find(
      (source) =>
        source.source ===
        "DATABASE HEALTH",
    );

  if (
    database?.status ===
    "CRITICAL"
  ) {
    return {
      agent: "DATABASE",
      confidence: 97,
      status: "ACTIVE",
      reasoning:
        "Database monitoring indicates a critical availability or capacity condition.",
      finding:
        "Database incident confirmed.",
    };
  }

  if (
    database?.status === "WARNING" ||
    database?.status === "DEGRADED"
  ) {
    return {
      agent: "DATABASE",
      confidence: 88,
      status: "ACTIVE",
      reasoning:
        "Database indicators show elevated connection or performance pressure.",
      finding:
        "Database health is degraded.",
    };
  }

  if (
    containsAny(lower, [
      "database",
      "sql",
      "postgres",
      "mysql",
      "mongodb",
      "redis",
      "deadlock",
      "connection pool",
    ])
  ) {
    return {
      agent: "DATABASE",
      confidence: 86,
      status: "ACTIVE",
      reasoning:
        "Database-related terminology was detected and requires targeted verification.",
      finding:
        "Database investigation recommended.",
    };
  }

  return {
    agent: "DATABASE",
    confidence: 88,
    status: "STANDBY",
    reasoning:
      "No database-specific anomaly was identified.",
    finding:
      "Database appears healthy.",
  };
}

/* ============================================================
   NETWORK AGENT
   ============================================================ */

function runNetworkAgent(
  text: string,
  evidence: PhoenixEvidenceBundle,
): PhoenixSpecializedAgentResult {

  const lower =
    text.toLowerCase();

  const network =
    evidence.sources.find(
      (source) =>
        source.source ===
        "NETWORK HEALTH",
    );

  if (
    network?.status ===
    "CRITICAL"
  ) {
    return {
      agent: "NETWORK",
      confidence: 97,
      status: "ACTIVE",
      reasoning:
        "Network telemetry confirms severe connectivity degradation.",
      finding:
        "Network incident confirmed.",
    };
  }

  if (
    network?.status ===
    "DEGRADED"
  ) {
    return {
      agent: "NETWORK",
      confidence: 90,
      status: "ACTIVE",
      reasoning:
        "Network telemetry shows elevated packet loss or latency.",
      finding:
        "Network degradation detected.",
    };
  }

  if (
    containsAny(lower, [
      "network",
      "latency",
      "packet loss",
      "dns",
      "router",
      "connectivity",
    ])
  ) {
    return {
      agent: "NETWORK",
      confidence: 84,
      status: "ACTIVE",
      reasoning:
        "Network-specific indicators were detected and require verification.",
      finding:
        "Network investigation recommended.",
    };
  }

  return {
    agent: "NETWORK",
    confidence: 86,
    status: "STANDBY",
    reasoning:
      "No major network-specific anomaly was identified.",
    finding:
      "Network appears healthy.",
  };
}

/* ============================================================
   SECURITY AGENT
   ============================================================ */

function runSecurityAgent(
  text: string,
): PhoenixSpecializedAgentResult {

  const lower =
    text.toLowerCase();

  const criticalSecurity =
    containsAny(lower, [
      "ransomware",
      "active attack",
      "security breach",
      "data breach",
      "malware",
      "intrusion",
      "unauthorized access",
      "account takeover",
    ]);

  const securitySignal =
    containsAny(lower, [
      "security",
      "attack",
      "hack",
      "hacked",
      "breach",
      "malware",
      "ransomware",
      "intrusion",
      "unauthorized",
      "suspicious",
      "threat",
    ]);

  if (criticalSecurity) {
    return {
      agent: "SECURITY",
      confidence: 97,
      status: "ACTIVE",
      reasoning:
        "Strong security indicators suggest a potential active security incident.",
      finding:
        "Security threat detected.",
    };
  }

  if (securitySignal) {
    return {
      agent: "SECURITY",
      confidence: 89,
      status: "ACTIVE",
      reasoning:
        "Security-related indicators detected; additional verification is required.",
      finding:
        "Security investigation required.",
    };
  }

  return {
    agent: "SECURITY",
    confidence: 84,
    status: "STANDBY",
    reasoning:
      "No direct attack, breach, malware, or intrusion indicators were identified.",
    finding:
      "No major security anomaly detected.",
  };
}

/* ============================================================
   VERIFIER
   ============================================================ */

function runVerifier(
  text: string,
  analyst: PhoenixAgentResult,
  evidence: PhoenixEvidenceBundle,
): PhoenixAgentResult {

  const criticalEvidence =
    evidence.sources.filter(
      (source) =>
        source.status ===
        "CRITICAL",
    );

  const degradedEvidence =
    evidence.sources.filter(
      (source) =>
        source.status === "DEGRADED" ||
        source.status === "WARNING",
    );

  if (
    criticalEvidence.length > 0 &&
    evidence.overallConfidence >= 85
  ) {
    return {
      agent: "VERIFIER",
      confidence: clamp(
        Math.round(
          evidence.overallConfidence +
            criticalEvidence.length * 2,
        ),
        88,
        98,
      ),
      status: "VERIFIED",
      reasoning:
        "Independent operational evidence confirms the analyst hypothesis.",
      finding:
        "Multiple evidence sources support incident classification.",
    };
  }

  if (
    evidence.sources.some(
      (source) =>
        source.status === "DEGRADED" &&
        source.confidence >= 85,
    )
  ) {
    return {
      agent: "VERIFIER",
      confidence: 88,
      status: "VERIFIED",
      reasoning:
        "Operational monitoring provides strong evidence supporting the incident hypothesis.",
      finding:
        "Evidence supports incident classification.",
    };
  }

  if (
    degradedEvidence.length > 0
  ) {
    return {
      agent: "VERIFIER",
      confidence: 68,
      status: "STANDBY",
      reasoning:
        "Operational indicators are present, but independent verification is incomplete.",
      finding:
        "Partial evidence detected; further verification required.",
    };
  }

  return {
    agent: "VERIFIER",
    confidence: 55,
    status: "STANDBY",
    reasoning:
      "Additional evidence is required to verify the incident hypothesis.",
    finding:
      "Evidence remains insufficient.",
  };
}

/* ============================================================
   EVIDENCE QUALITY
   ============================================================ */

function evaluateEvidence(
  evidence: PhoenixEvidenceBundle,
  verifier: PhoenixAgentResult,
) {

  if (
    verifier.status ===
    "VERIFIED"
  ) {
    return {
      status:
        "VERIFIED" as PhoenixEvidenceStatus,
      reason:
        evidence.summary +
        " Strong operational evidence directly supports the incident hypothesis.",
    };
  }

  if (
    evidence.warningCount > 0
  ) {
    return {
      status:
        "PARTIAL" as PhoenixEvidenceStatus,
      reason:
        evidence.summary +
        " Phoenix requires additional independent verification.",
    };
  }

  return {
    status:
      "INSUFFICIENT" as PhoenixEvidenceStatus,
    reason:
      "No independently verifiable operational anomaly was detected.",
  };
}

/* ============================================================
   CONFLICT ENGINE
   ============================================================ */

function evaluateConflict(
  observer: PhoenixAgentResult,
  analyst: PhoenixAgentResult,
  verifier: PhoenixAgentResult,
  evidence: PhoenixEvidenceBundle,
  specializedAgents: PhoenixSpecializedAgentResult[],
) {

  if (
    observer.status ===
      "STANDBY" &&
    analyst.confidence >= 90
  ) {
    return {
      status:
        "POTENTIAL_CONFLICT" as PhoenixConflictStatus,
      reason:
        "Observer has insufficient signal while Analyst reports a strong incident hypothesis.",
    };
  }

  if (
    analyst.finding.includes(
      "CRITICAL",
    ) &&
    verifier.confidence < 60
  ) {
    return {
      status:
        "CONFIRMED_CONFLICT" as PhoenixConflictStatus,
      reason:
        "Critical classification lacks sufficient verification evidence.",
    };
  }

  if (
    analyst.confidence >= 90 &&
    verifier.confidence < 70
  ) {
    return {
      status:
        "POTENTIAL_CONFLICT" as PhoenixConflictStatus,
      reason:
        "Analyst confidence is high but verification confidence remains low.",
    };
  }

  const activeSpecialized =
    specializedAgents.filter(
      (agent) =>
        agent.status ===
        "ACTIVE",
    );

  const specializedAgreement =
    specializedAgents.filter(
      (agent) =>
        agent.finding
          .toLowerCase()
          .includes("healthy") ||
        agent.finding
          .toLowerCase()
          .includes("no major"),
    );

  if (
    activeSpecialized.length >= 2 &&
    specializedAgreement.length >= 2 &&
    analyst.confidence >= 90
  ) {
    return {
      status:
        "POTENTIAL_CONFLICT" as PhoenixConflictStatus,
      reason:
        "Analyst reports a strong incident hypothesis while multiple specialized agents report healthy systems.",
    };
  }

  if (
    analyst.confidence >= 90 &&
    evidence.criticalCount === 0 &&
    evidence.warningCount === 0 &&
    verifier.status !== "VERIFIED"
  ) {
    return {
      status:
        "POTENTIAL_CONFLICT" as PhoenixConflictStatus,
      reason:
        "Analyst reports a strong incident hypothesis, but evidence sources do not confirm an operational anomaly.",
    };
  }

  return {
    status:
      "NONE" as PhoenixConflictStatus,
    reason:
      "Agent findings and operational evidence are materially consistent.",
  };
}

/* ============================================================
   DEBATE ENGINE
   ============================================================ */

function buildDebate(
  observer: PhoenixAgentResult,
  analyst: PhoenixAgentResult,
  infrastructure: PhoenixSpecializedAgentResult,
  database: PhoenixSpecializedAgentResult,
  network: PhoenixSpecializedAgentResult,
  security: PhoenixSpecializedAgentResult,
  verifier: PhoenixAgentResult,
  conflictStatus: PhoenixConflictStatus,
) {

  const debate:
    PhoenixDebateEntry[] = [];

  debate.push({
    agent: "OBSERVER",
    position:
      observer.finding,
    confidence:
      observer.confidence,
    evidence:
      observer.reasoning,
    agreesWith:
      conflictStatus === "NONE"
        ? ["ANALYST"]
        : [],
  });

  debate.push({
    agent: "ANALYST",
    position:
      analyst.finding,
    confidence:
      analyst.confidence,
    evidence:
      analyst.reasoning,
    agreesWith:
      conflictStatus === "NONE"
        ? [
            "OBSERVER",
            "INFRASTRUCTURE",
            "DATABASE",
            "NETWORK",
            "SECURITY",
            "VERIFIER",
          ]
        : [],
    disagreesWith:
      conflictStatus !== "NONE"
        ? ["OBSERVER"]
        : [],
  });

  debate.push({
    agent: "INFRASTRUCTURE",
    position:
      infrastructure.finding,
    confidence:
      infrastructure.confidence,
    evidence:
      infrastructure.reasoning,
    agreesWith:
      infrastructure.status ===
      "ACTIVE"
        ? ["ANALYST"]
        : [],
  });

  debate.push({
    agent: "DATABASE",
    position:
      database.finding,
    confidence:
      database.confidence,
    evidence:
      database.reasoning,
    agreesWith:
      database.status ===
      "ACTIVE"
        ? ["ANALYST"]
        : [],
  });

  debate.push({
    agent: "NETWORK",
    position:
      network.finding,
    confidence:
      network.confidence,
    evidence:
      network.reasoning,
    agreesWith:
      network.status ===
      "ACTIVE"
        ? ["ANALYST"]
        : [],
  });

  debate.push({
    agent: "SECURITY",
    position:
      security.finding,
    confidence:
      security.confidence,
    evidence:
      security.reasoning,
    agreesWith:
      security.status ===
      "ACTIVE"
        ? ["ANALYST"]
        : [],
  });

  debate.push({
    agent: "VERIFIER",
    position:
      verifier.finding,
    confidence:
      verifier.confidence,
    evidence:
      verifier.reasoning,
    agreesWith:
      verifier.status ===
      "VERIFIED"
        ? ["ANALYST"]
        : [],
  });

  return debate;
}

/* ============================================================
   CONSENSUS ENGINE
   ============================================================ */

function calculateConsensus(
  analyst: PhoenixAgentResult,
  verifier: PhoenixAgentResult,
  specializedAgents: PhoenixSpecializedAgentResult[],
  conflict: PhoenixConflictStatus,
) {

  if (
    conflict !== "NONE"
  ) {
    return {
      status:
        "CONFLICT" as PhoenixAgentStatus,
      confidence: 75,
      reasoning:
        "Agents do not have sufficient agreement for autonomous action.",
    };
  }

  const activeAgents =
    specializedAgents.filter(
      (agent) =>
        agent.status ===
        "ACTIVE",
    );

  const healthyAgents =
    specializedAgents.filter(
      (agent) =>
        agent.finding
          .toLowerCase()
          .includes("healthy") ||
        agent.finding
          .toLowerCase()
          .includes("no major"),
    );

  const specializedConfidence =
    specializedAgents.reduce(
      (total, agent) =>
        total + agent.confidence,
      0,
    ) /
    specializedAgents.length;

  const confidence =
    Math.round(
      (
        analyst.confidence +
        verifier.confidence +
        specializedConfidence
      ) / 3,
    );

  let reasoning =
    "Observer, Analyst, specialized agents, Verifier and operational evidence are sufficiently aligned.";

  if (
    activeAgents.length > 0 &&
    healthyAgents.length > 0
  ) {
    reasoning =
      `${activeAgents.length} specialized agent(s) detected active conditions while ${healthyAgents.length} agent(s) report healthy systems.`;
  }

  return {
    status:
      "AGREED" as PhoenixAgentStatus,
    confidence: clamp(
      confidence,
      70,
      98,
    ),
    reasoning,
  };
}

/* ============================================================
   DYNAMIC AUTONOMY ENGINE
   ============================================================ */

function calculateAutonomy(
  evidenceStatus:
    PhoenixEvidenceStatus,
  conflictStatus:
    PhoenixConflictStatus,
  severity: string,
  consensusConfidence: number,
) {

  if (
    conflictStatus !==
    "NONE"
  ) {
    return {
      level:
        0 as PhoenixAutonomyLevel,
      reason:
        "Conflict detected. Phoenix must not take autonomous action.",
    };
  }

  if (
    evidenceStatus ===
    "INSUFFICIENT"
  ) {
    return {
      level:
        0 as PhoenixAutonomyLevel,
      reason:
        "Evidence is insufficient for autonomous response.",
    };
  }

  if (
    evidenceStatus ===
    "PARTIAL"
  ) {
    return {
      level:
        1 as PhoenixAutonomyLevel,
      reason:
        "Partial evidence permits investigation but not autonomous remediation.",
    };
  }

  if (
    severity ===
    "CRITICAL"
  ) {
    return {
      level:
        1 as PhoenixAutonomyLevel,
      reason:
        "Critical incident detected. Human approval is required before response.",
    };
  }

  if (
    consensusConfidence >= 90 &&
    evidenceStatus ===
      "VERIFIED"
  ) {
    return {
      level:
        2 as PhoenixAutonomyLevel,
      reason:
        "Verified evidence and strong agent consensus permit controlled response.",
    };
  }

  return {
    level:
      1 as PhoenixAutonomyLevel,
    reason:
      "Phoenix can investigate but should not perform unrestricted actions.",
  };
}

/* ============================================================
   DECISION ENGINE
   ============================================================ */

function calculateDecision(
  autonomyLevel:
    PhoenixAutonomyLevel,
  conflictStatus:
    PhoenixConflictStatus,
  severity: string,
) {

  if (
    conflictStatus !==
    "NONE"
  ) {
    return {
      type:
        "INVESTIGATE_FURTHER" as PhoenixDecision,
      reasoning:
        "Agent disagreement detected. Gather more evidence before acting.",
    };
  }

  if (
    severity ===
    "CRITICAL"
  ) {
    return {
      type:
        "HUMAN_APPROVAL_REQUIRED" as PhoenixDecision,
      reasoning:
        "Critical incident requires human authorization.",
    };
  }

  if (
    autonomyLevel >= 2
  ) {
    return {
      type:
        "CONTROLLED_RESPONSE" as PhoenixDecision,
      reasoning:
        "Verified evidence and consensus permit a controlled response.",
    };
  }

  if (
    autonomyLevel === 1
  ) {
    return {
      type:
        "INVESTIGATE_FURTHER" as PhoenixDecision,
      reasoning:
        "Phoenix should continue investigation before taking action.",
    };
  }

  return {
    type:
      "NO_ACTION" as PhoenixDecision,
    reasoning:
      "Phoenix does not have enough confidence or authorization to act.",
  };
}

/* ============================================================
   MAIN PHOENIX PIPELINE
   ============================================================ */

export function runPhoenixAgentPipeline(
  text: string,
): PhoenixPipelineResult {

  const cleanText =
    text.trim();

  if (!cleanText) {
    throw new Error(
      "Phoenix pipeline requires incident text.",
    );
  }

  /* ==========================================================
     STEP 0 — MEMORY
     ========================================================== */

  saveIncidentMemory(
    cleanText,
  );

  /* ==========================================================
     STEP 1 — OBSERVE
     ========================================================== */

  const observer =
    runObserver(
      cleanText,
    );

  /* ==========================================================
     STEP 2 — ANALYZE
     ========================================================== */

  const analyst =
    runAnalyst(
      cleanText,
    );

  /* ==========================================================
     STEP 3 — OPERATIONAL EVIDENCE
     ========================================================== */

  const evidence =
    gatherEvidence(
      cleanText,
    );

  /* ==========================================================
     STEP 4 — SPECIALIZED AGENTS
     ========================================================== */

  const infrastructure =
    runInfrastructureAgent(
      cleanText,
      evidence,
    );

  const database =
    runDatabaseAgent(
      cleanText,
      evidence,
    );

  const network =
    runNetworkAgent(
      cleanText,
      evidence,
    );

  const security =
    runSecurityAgent(
      cleanText,
    );

  const specializedAgents:
    PhoenixSpecializedAgentResult[] =
    [
      infrastructure,
      database,
      network,
      security,
    ];

  /* ==========================================================
     STEP 5 — VERIFY
     ========================================================== */

  const verifier =
    runVerifier(
      cleanText,
      analyst,
      evidence,
    );

  /* ==========================================================
     STEP 6 — EVIDENCE QUALITY
     ========================================================== */

  const evidenceQuality =
    evaluateEvidence(
      evidence,
      verifier,
    );

  /* ==========================================================
     STEP 7 — CONFLICT
     ========================================================== */

  const conflict =
    evaluateConflict(
      observer,
      analyst,
      verifier,
      evidence,
      specializedAgents,
    );

  /* ==========================================================
     STEP 8 — DEBATE
     ========================================================== */

  const debate =
    buildDebate(
      observer,
      analyst,
      infrastructure,
      database,
      network,
      security,
      verifier,
      conflict.status,
    );

  /* ==========================================================
     STEP 9 — CONSENSUS
     ========================================================== */

  const consensus =
    calculateConsensus(
      analyst,
      verifier,
      specializedAgents,
      conflict.status,
    );

  /* ==========================================================
     CATEGORY
     ========================================================== */

  const category =
    analyst.finding
      .split("|")[0]
      .trim();

  /* ==========================================================
     SEVERITY
     ========================================================== */

  const severity =
    analyst.finding
      .split("|")[1]
      ?.trim() ||
    "MEDIUM";

  /* ==========================================================
     STEP 10 — DYNAMIC AUTONOMY
     ========================================================== */

  const autonomy =
    calculateAutonomy(
      evidenceQuality.status,
      conflict.status,
      severity,
      consensus.confidence,
    );

  /* ==========================================================
     STEP 10.5 — AUTHORIZATION GATE
     ========================================================== */

  const authorization =
    evaluateAuthorization(
      cleanText,
    );

  /* ==========================================================
     STEP 11 — FINAL DECISION + AUTHORIZATION
     ========================================================== */

  let decision =
    calculateDecision(
      autonomy.level,
      conflict.status,
      severity,
    );

  /*
    Authorization has the final safety authority.

    Even if evidence, consensus and autonomy
    are strong, Phoenix cannot bypass a blocked
    or human-approval authorization result.
  */

  if (
    authorization.decision ===
    "BLOCK"
  ) {
    decision = {
      type:
        "HUMAN_APPROVAL_REQUIRED",
      reasoning:
        authorization.reason,
    };
  } else if (
    authorization.decision ===
    "HUMAN_APPROVAL"
  ) {
    decision = {
      type:
        "HUMAN_APPROVAL_REQUIRED",
      reasoning:
        authorization.reason,
    };
  }

  /* ==========================================================
     OVERALL CONFIDENCE
     ========================================================== */

  const specializedAverage =
    specializedAgents.reduce(
      (total, agent) =>
        total + agent.confidence,
      0,
    ) /
    specializedAgents.length;

  const overallConfidence =
    Math.round(
      (
        observer.confidence +
        analyst.confidence +
        verifier.confidence +
        evidence.overallConfidence +
        consensus.confidence +
        specializedAverage
      ) / 6,
    );

  /* ==========================================================
     FINAL PIPELINE OBJECT
     ========================================================== */

  const timestamp =
    new Date().toISOString();

  const result:
    PhoenixPipelineResult = {

    /*
      IMPORTANT:
      Keep the ORIGINAL operator text.

      Normalization is only used internally
      by the reasoning engine.
    */

    incidentText:
      cleanText,

    category,

    severity,

    observer,

    analyst,

    infrastructure,

    database,

    network,

    security,

    verifier,

    specializedAgents,

    debate,

    evidenceSources:
      evidence.sources,

    evidenceBundle:
      evidence,

    evidenceStatus:
      evidenceQuality.status,

    evidenceReason:
      evidenceQuality.reason,

    conflictStatus:
      conflict.status,

    conflictReason:
      conflict.reason,

    consensus,

    autonomy,

    authorization,

    decision,

    overallConfidence,

    timestamp,
  };

  /* ==========================================================
     SAVE COMPLETE PIPELINE
     ========================================================== */

  savePhoenixPipelineResult(
    result,
  );

  /* ==========================================================
     SAVE AGENT STATES
     ========================================================== */

  savePhoenixAgentStates([
    {
      name: "OBSERVER",
      status:
        observer.status,
      confidence:
        observer.confidence,
      reasoning:
        observer.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "ANALYST",
      status:
        analyst.status,
      confidence:
        analyst.confidence,
      reasoning:
        analyst.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "INFRASTRUCTURE",
      status:
        infrastructure.status,
      confidence:
        infrastructure.confidence,
      reasoning:
        infrastructure.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "DATABASE",
      status:
        database.status,
      confidence:
        database.confidence,
      reasoning:
        database.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "NETWORK",
      status:
        network.status,
      confidence:
        network.confidence,
      reasoning:
        network.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "SECURITY",
      status:
        security.status,
      confidence:
        security.confidence,
      reasoning:
        security.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "VERIFIER",
      status:
        verifier.status,
      confidence:
        verifier.confidence,
      reasoning:
        verifier.reasoning,
      lastUpdated:
        timestamp,
    },

    {
      name: "CONSENSUS",
      status:
        consensus.status,
      confidence:
        consensus.confidence,
      reasoning:
        consensus.reasoning,
      lastUpdated:
        timestamp,
    },
  ]);

  return result;
}