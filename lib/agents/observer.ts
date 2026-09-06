export type ObserverResult = {
  agent: "OBSERVER";
  status: "ACTIVE" | "IDLE";
  incidentDetected: boolean;
  category: string;
  signals: string[];
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  confidence: number;
  summary: string;
};

export function observeIncident(text: string): ObserverResult {
  const message = text.trim().toLowerCase();

  if (!message) {
    return {
      agent: "OBSERVER",
      status: "IDLE",
      incidentDetected: false,
      category: "UNKNOWN",
      signals: [],
      severity: "LOW",
      confidence: 0,
      summary: "No incident information received.",
    };
  }

  const signals: string[] = [];

  // Infrastructure signals
  if (
    message.includes("server") ||
    message.includes("down") ||
    message.includes("crash") ||
    message.includes("unavailable")
  ) {
    signals.push("Infrastructure instability detected");
  }

  // Database signals
  if (
    message.includes("database") ||
    message.includes("db") ||
    message.includes("query") ||
    message.includes("timeout")
  ) {
    signals.push("Database-related signal detected");
  }

  // Security signals
  if (
    message.includes("attack") ||
    message.includes("hack") ||
    message.includes("breach") ||
    message.includes("unauthorized") ||
    message.includes("suspicious")
  ) {
    signals.push("Potential security threat detected");
  }

  // Application signals
  if (
    message.includes("error") ||
    message.includes("500") ||
    message.includes("503") ||
    message.includes("failure")
  ) {
    signals.push("Application failure signal detected");
  }

  // User impact signals
  if (
    message.includes("users") ||
    message.includes("customers") ||
    message.includes("production") ||
    message.includes("customers cannot")
  ) {
    signals.push("Potential user/customer impact detected");
  }

  let category = "GENERAL";
  let severity: ObserverResult["severity"] = "LOW";

  if (
    message.includes("attack") ||
    message.includes("hack") ||
    message.includes("breach") ||
    message.includes("unauthorized")
  ) {
    category = "SECURITY";
    severity = "CRITICAL";
  } else if (
    message.includes("production") &&
    (message.includes("down") ||
      message.includes("error") ||
      message.includes("failure"))
  ) {
    category = "PRODUCTION";
    severity = "CRITICAL";
  } else if (
    message.includes("database") ||
    message.includes("timeout")
  ) {
    category = "DATABASE";
    severity = "HIGH";
  } else if (
    message.includes("server") ||
    message.includes("500") ||
    message.includes("503")
  ) {
    category = "INFRASTRUCTURE";
    severity = "HIGH";
  } else if (signals.length > 0) {
    category = "APPLICATION";
    severity = "MEDIUM";
  }

  const incidentDetected = signals.length > 0;

  const confidence = incidentDetected
    ? Math.min(95, 60 + signals.length * 8)
    : 20;

  return {
    agent: "OBSERVER",
    status: "ACTIVE",
    incidentDetected,
    category,
    signals,
    severity,
    confidence,
    summary: incidentDetected
      ? `Potential ${category.toLowerCase()} incident detected from operator input.`
      : "No strong incident signals detected.",
  };
}