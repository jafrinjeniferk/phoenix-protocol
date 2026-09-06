import { runPhoenixAgentPipeline } from "@/lib/phoenix-agents";
import { addIncidentEvent } from "@/lib/incident-events";

export type IncidentCategory =
  | "DATABASE"
  | "SECURITY"
  | "NETWORK"
  | "APPLICATION"
  | "INFRASTRUCTURE";

export type IncidentSeverity =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW";

export type IncidentAnalysis = {
  text: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  confidence: number;
};

function containsAny(text: string, keywords: string[]) {
  return keywords.some((keyword) => text.includes(keyword));
}

/*
 * Convert common spoken numbers into digits.
 *
 * Examples:
 *
 * "ninety five"  -> "95"
 * "ninety-five"  -> "95"
 * "one hundred"  -> "100"
 * "eighty five"  -> "85"
 *
 * This is especially useful because Agora speech-to-text
 * may return spoken numbers instead of "95%".
 */
function normalizeSpokenNumbers(text: string): string {
  const numberWords: Record<string, number> = {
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
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
    hundred: 100,
  };

  const words = text
    .toLowerCase()
    .replace(/-/g, " ")
    .split(/\s+/);

  const result: string[] = [];

  let i = 0;

  while (i < words.length) {
    const current = words[i];

    /*
     * Handle combinations such as:
     *
     * ninety five
     * eighty five
     * seventy two
     */
    if (
      i + 1 < words.length &&
      numberWords[current] !== undefined &&
      numberWords[words[i + 1]] !== undefined &&
      numberWords[current] >= 20 &&
      numberWords[current] <= 90 &&
      numberWords[words[i + 1]] < 10
    ) {
      const value =
        numberWords[current] +
        numberWords[words[i + 1]];

      result.push(String(value));

      i += 2;
      continue;
    }

    /*
     * Handle:
     *
     * one hundred
     * two hundred
     * three hundred
     */
    if (
      i + 1 < words.length &&
      numberWords[current] !== undefined &&
      numberWords[words[i + 1]] === 100 &&
      numberWords[current] >= 1 &&
      numberWords[current] <= 9
    ) {
      result.push(
        String(numberWords[current] * 100),
      );

      i += 2;
      continue;
    }

    result.push(current);

    i++;
  }

  return result.join(" ");
}

/*
 * Normalize common speech-to-text variations.
 *
 * Example:
 *
 * "ninety five percentage"
 * becomes:
 *
 * "95 percent"
 */
function normalizeIncidentText(text: string): string {
  let normalized = normalizeSpokenNumbers(text);

  normalized = normalized
    .replace(/\bpercentage\b/g, "percent")
    .replace(/\bper cent\b/g, "percent")
    .replace(/\bpercentages\b/g, "percent")
    .replace(/\bpercent\b/g, "%");

  return normalized;
}

/*
 * Extract a percentage from text.
 *
 * Supports:
 *
 * 95%
 * 95 percent
 * 95 %
 *
 * after normalization.
 */
function extractPercentage(text: string): number | null {
  const match = text.match(
    /\b(\d{1,3})\s*%/,
  );

  if (!match) {
    return null;
  }

  const value = Number(match[1]);

  if (value < 0 || value > 100) {
    return null;
  }

  return value;
}

function classifyCategory(text: string): IncidentCategory {
  const lower = text.toLowerCase();

  /*
   * IMPORTANT:
   *
   * Infrastructure/resource signals are checked BEFORE
   * application signals.
   *
   * If the user says:
   *
   * "production server CPU is 95% and application is slow"
   *
   * the root cause is infrastructure, not application.
   */

  const cpuSignal =
    /\b(cpu|processor|processing power)\b/.test(lower);

  const memorySignal =
    /\b(memory|ram)\b/.test(lower);

  const diskSignal =
    /\b(disk|storage|disk space)\b/.test(lower);

  const serverSignal =
    /\b(server|production server|host|machine)\b/.test(
      lower,
    );

  const infrastructureSignal =
    containsAny(lower, [
      "infrastructure",
      "server down",
      "server overload",
      "server overloaded",
      "system overload",
      "system overloaded",
      "resource pressure",
      "resource usage",
      "high load",
      "system load",
      "website slow",
      "website is slow",
      "website down",
      "website is down",
      "site is slow",
      "site is down",
    ]);

  const percentage = extractPercentage(lower);

  /*
   * High CPU percentage is a strong infrastructure signal.
   *
   * Examples:
   * CPU 95%
   * CPU usage 92%
   * processor usage 97%
   */
  const highCpuPercentage =
    cpuSignal &&
    percentage !== null &&
    percentage >= 85;

  if (
    highCpuPercentage ||
    cpuSignal ||
    memorySignal ||
    diskSignal ||
    serverSignal ||
    infrastructureSignal
  ) {
    return "INFRASTRUCTURE";
  }

  /*
   * Database
   */
  if (
    containsAny(lower, [
      "database",
      " db ",
      "sql",
      "query",
      "postgres",
      "postgresql",
      "mysql",
      "mongodb",
      "mongo",
      "redis",
      "deadlock",
      "connection pool",
      "database unavailable",
      "database is down",
    ]) ||
    lower.startsWith("db ") ||
    lower.endsWith(" db")
  ) {
    return "DATABASE";
  }

  /*
   * Security
   */
  if (
    containsAny(lower, [
      "hack",
      "hacked",
      "attack",
      "malware",
      "ransomware",
      "breach",
      "unauthorized",
      "security",
      "suspicious login",
      "intrusion",
      "credential theft",
      "stolen credentials",
      "unauthorized access",
    ])
  ) {
    return "SECURITY";
  }

  /*
   * Network
   */
  if (
    containsAny(lower, [
      "network",
      "latency",
      "packet loss",
      "packetloss",
      "dns",
      "router",
      "firewall",
      "connectivity",
      "connection failure",
      "network failure",
    ])
  ) {
    return "NETWORK";
  }

  /*
   * Application
   *
   * This is checked after infrastructure so that:
   *
   * "server CPU 95% causing application slowdown"
   *
   * remains INFRASTRUCTURE.
   */
  if (
    containsAny(lower, [
      "application",
      "application crash",
      "app crash",
      "exception",
      "bug",
      "api error",
      "http 500",
      "500 error",
      "service error",
      "application error",
      "application failure",
    ])
  ) {
    return "APPLICATION";
  }

  return "INFRASTRUCTURE";
}

function classifySeverity(text: string): IncidentSeverity {
  const lower = text.toLowerCase();

  const percentage = extractPercentage(lower);

  const cpuSignal =
    /\b(cpu|processor)\b/.test(lower);

  const memorySignal =
    /\b(memory|ram)\b/.test(lower);

  const diskSignal =
    /\b(disk|storage)\b/.test(lower);

  /*
   * CRITICAL signals
   */
  if (
    containsAny(lower, [
      "critical",
      "complete outage",
      "total outage",
      "data loss",
      "data breach",
      "ransomware",
      "production down",
      "production is down",
      "all servers down",
      "all server down",
      "service completely down",
      "system completely down",
      "entire system down",
      "entire service down",
    ])
  ) {
    return "CRITICAL";
  }

  /*
   * Very high CPU / memory / resource utilization.
   *
   * 95% CPU => HIGH
   * 90% CPU => HIGH
   * 85% CPU => HIGH
   *
   * This is now detected even if the text came from speech.
   */
  if (
    cpuSignal &&
    percentage !== null &&
    percentage >= 85
  ) {
    return "HIGH";
  }

  if (
    memorySignal &&
    percentage !== null &&
    percentage >= 90
  ) {
    return "HIGH";
  }

  if (
    diskSignal &&
    percentage !== null &&
    percentage >= 90
  ) {
    return "HIGH";
  }

  /*
   * Other HIGH signals.
   */
  if (
    containsAny(lower, [
      "very high",
      "extremely high",
      "severe",
      "high cpu",
      "cpu usage is very high",
      "cpu is very high",
      "memory usage is very high",
      "ram usage is very high",
      "disk is full",
      "disk space is full",
      "server overloaded",
      "server is overloaded",
      "server overload",
      "system overloaded",
      "system overload",
      "website is down",
      "website down",
      "site is down",
      "site down",
      "service is down",
      "service down",
      "major outage",
      "significant outage",
      "database unavailable",
      "database is down",
      "security breach",
      "unauthorized access",
      "active attack",
    ])
  ) {
    return "HIGH";
  }

  /*
   * MEDIUM signals.
   */
  if (
    containsAny(lower, [
      "slow",
      "latency",
      "degraded",
      "timeout",
      "error",
      "errors",
      "warning",
      "increased",
      "performance issue",
      "high usage",
      "high load",
      "resource pressure",
      "failure",
      "application becoming slow",
      "application is slow",
      "app is slow",
      "response time increased",
    ])
  ) {
    return "MEDIUM";
  }

  return "LOW";
}

function calculateConfidence(
  text: string,
  category: IncidentCategory,
  severity: IncidentSeverity,
) {
  const lower = text.toLowerCase();

  let confidence = 60;

  const percentage = extractPercentage(lower);

  const strongSignals = [
    "cpu",
    "cpu usage",
    "memory",
    "memory usage",
    "ram",
    "ram usage",
    "disk",
    "disk space",
    "disk is full",
    "database",
    "sql",
    "postgres",
    "postgresql",
    "mysql",
    "mongodb",
    "redis",
    "ransomware",
    "malware",
    "breach",
    "packet loss",
    "dns",
    "latency",
    "server down",
    "server overload",
    "server overloaded",
    "website is down",
    "service is down",
  ];

  const operationalSignals = [
    "very high",
    "extremely high",
    "high cpu",
    "high memory",
    "high load",
    "overloaded",
    "slow",
    "timeout",
    "failure",
    "error",
    "outage",
    "attack",
    "unauthorized",
    "degraded",
    "warning",
    "resource pressure",
  ];

  const strongSignalCount =
    strongSignals.filter((signal) =>
      lower.includes(signal),
    ).length;

  const operationalSignalCount =
    operationalSignals.filter((signal) =>
      lower.includes(signal),
    ).length;

  if (strongSignalCount >= 2) {
    confidence = 95;
  } else if (strongSignalCount === 1) {
    confidence = 90;
  } else if (operationalSignalCount >= 2) {
    confidence = 85;
  } else if (operationalSignalCount === 1) {
    confidence = 80;
  }

  /*
   * A concrete resource percentage increases confidence.
   *
   * Example:
   *
   * CPU = 95%
   */
  if (
    percentage !== null &&
    percentage >= 85
  ) {
    confidence = Math.max(confidence, 94);
  }

  /*
   * Infrastructure + CPU percentage is especially strong.
   */
  if (
    category === "INFRASTRUCTURE" &&
    percentage !== null &&
    /\b(cpu|processor)\b/.test(lower)
  ) {
    confidence = Math.max(confidence, 95);
  }

  if (severity === "CRITICAL") {
    confidence = Math.max(confidence, 95);
  }

  if (severity === "HIGH") {
    confidence = Math.max(confidence, 90);
  }

  return Math.min(confidence, 98);
}

export function analyzeIncident(
  text: string,
): IncidentAnalysis {
  const cleanText = text.trim();

  /*
   * Normalize speech-to-text before analysis.
   *
   * Example:
   *
   * "The production server CPU usage is ninety five percentage
   *  the application is becoming very slow."
   *
   * becomes internally:
   *
   * "the production server cpu usage is 95 % the application
   *  is becoming very slow."
   */
  const normalizedText =
    normalizeIncidentText(cleanText);

  const category =
    classifyCategory(normalizedText);

  const severity =
    classifySeverity(normalizedText);

  const confidence =
    calculateConfidence(
      normalizedText,
      category,
      severity,
    );

  return {
    /*
     * Keep the original user transcript in the returned
     * analysis so the dashboard displays what the operator
     * actually said.
     */
    text: cleanText,
    category,
    severity,
    confidence,
  };
}

export function analyzeAndRecordIncident(
  text: string,
): IncidentAnalysis {
  const analysis = analyzeIncident(text);

  /*
   * Run the Phoenix multi-agent pipeline.
   *
   * Observer → Analyst → Evidence → Verifier
   * → Conflict Engine → Consensus → Autonomy → Decision
   */
  runPhoenixAgentPipeline(text);

  /*
   * Record the analysis in the incident timeline.
   */
  addIncidentEvent(
    "ANALYSIS",
    `Category: ${analysis.category} | Severity: ${analysis.severity} | Confidence: ${analysis.confidence}% | ${getAnalysisMessage(
      analysis,
    )}`,
  );

  return analysis;
}

function getAnalysisMessage(
  analysis: IncidentAnalysis,
) {
  switch (analysis.category) {
    case "DATABASE":
      return "Database-related incident detected.";

    case "SECURITY":
      return "Security incident detected.";

    case "NETWORK":
      return "Network incident detected.";

    case "APPLICATION":
      return "Application incident detected.";

    case "INFRASTRUCTURE":
      return "Infrastructure incident detected.";

    default:
      return "Incident detected.";
  }
}