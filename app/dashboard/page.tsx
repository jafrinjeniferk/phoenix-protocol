"use client";

import { useEffect, useMemo, useState } from "react";

import type { Incident } from "@/lib/incident";

import {
  getIncidentEvents,
  type IncidentEvent,
} from "@/lib/incident-events";

import {
  getPhoenixAgentStates,
  getPhoenixPipelineResult,
  type PhoenixAgentState,
  type PhoenixPipelineResult,
} from "@/lib/phoenix-agents";

import {
  approveGovernanceAction,
  calculateGovernance,
  completeGovernanceAction,
  getGovernanceState,
  rejectGovernanceAction,
  saveGovernanceState,
  startGovernanceAction,
  type GovernanceRecord,
  type GovernanceResult,
} from "@/lib/phoenix-governance";

import {
  getTrustState,
  getTrustLedger,
  recordTrustOutcome,
  getRecommendedAutonomyFromTrust,
  getTrustImpactLabel,
  type TrustLedgerEntry,
  type TrustState,
} from "@/lib/phoenix-trust";



/* =========================================================
   DASHBOARD-LOCAL TYPES
========================================================= */

type DashboardDebateEntry = {
  agent: string;
  confidence: number;
  position: string;
  evidence: string;
  agreesWith?: string[];
  disagreesWith?: string[];
};

type DashboardEvidenceSource = {
  source: string;
  status: string;
  metric: string;
  value: string | number;
  finding: string;
  confidence: number;
};

function normalizeDebateEntries(value: unknown): DashboardDebateEntry[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item: unknown): DashboardDebateEntry | null => {
      if (!item || typeof item !== "object") return null;

      const raw = item as Record<string, unknown>;

      return {
        agent: typeof raw.agent === "string" ? raw.agent : "UNKNOWN",
        confidence:
          typeof raw.confidence === "number"
            ? raw.confidence
            : Number(raw.confidence) || 0,
        position:
          typeof raw.position === "string"
            ? raw.position
            : typeof raw.finding === "string"
              ? raw.finding
              : "No position available.",
        evidence:
          typeof raw.evidence === "string"
            ? raw.evidence
            : "No evidence summary available.",
        agreesWith: Array.isArray(raw.agreesWith)
          ? raw.agreesWith.filter((item): item is string => typeof item === "string")
          : undefined,
        disagreesWith: Array.isArray(raw.disagreesWith)
          ? raw.disagreesWith.filter((item): item is string => typeof item === "string")
          : undefined,
      };
    })
    .filter(
      (item: DashboardDebateEntry | null): item is DashboardDebateEntry =>
        item !== null,
    );
}

function normalizeEvidenceSources(value: unknown): DashboardEvidenceSource[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item: unknown): DashboardEvidenceSource | null => {
      if (!item || typeof item !== "object") return null;

      const raw = item as Record<string, unknown>;

      if (
        typeof raw.source !== "string" ||
        typeof raw.status !== "string" ||
        typeof raw.metric !== "string" ||
        (typeof raw.value !== "string" && typeof raw.value !== "number") ||
        typeof raw.finding !== "string"
      ) {
        return null;
      }

      return {
        source: raw.source,
        status: raw.status,
        metric: raw.metric,
        value: raw.value,
        finding: raw.finding,
        confidence:
          typeof raw.confidence === "number"
            ? raw.confidence
            : Number(raw.confidence) || 0,
      };
    })
    .filter(
      (item: DashboardEvidenceSource | null): item is DashboardEvidenceSource =>
        item !== null,
    );
}


/* =========================================================
   HELPERS
========================================================= */

function getSeverityFromFinding(
  finding?: string,
): string {
  if (!finding) return "UNKNOWN";

  const match = finding.match(
    /Severity:\s*([A-Z_]+)/i,
  );

  if (match?.[1]) {
    return match[1].toUpperCase();
  }

  return "UNKNOWN";
}

function getCategoryFromFinding(
  finding?: string,
): string {
  if (!finding) return "UNKNOWN";

  const match = finding.match(
    /Category:\s*([A-Z_]+)/i,
  );

  if (match?.[1]) {
    return match[1].toUpperCase();
  }

  return "UNKNOWN";
}

function getTimestampNumber(
  timestamp: number | string,
): number {
  if (typeof timestamp === "number") {
    return timestamp;
  }

  const numericTimestamp = Number(
    timestamp,
  );

  if (!Number.isNaN(numericTimestamp)) {
    return numericTimestamp;
  }

  const parsedDate = new Date(
    timestamp,
  ).getTime();

  if (!Number.isNaN(parsedDate)) {
    return parsedDate;
  }

  return 0;
}

function formatTime(
  timestamp: number | string,
): string {
  const time =
    getTimestampNumber(timestamp);

  if (!time) {
    return "--:--:--";
  }

  return new Date(time).toLocaleTimeString();
}

function formatStartedAt(
  startedAt: string,
): string {
  if (!startedAt) {
    return "Unknown";
  }

  const date = new Date(startedAt);

  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }

  return date.toLocaleString();
}

function getAgentState(
  states: PhoenixAgentState[],
  name: PhoenixAgentState["name"],
) {
  return states.find(
    (state) => state.name === name,
  );
}

/* =========================================================
   STATUS BADGE
========================================================= */

function StatusBadge({
  status,
}: {
  status?: string;
}) {
  const normalized =
    status?.toUpperCase() ??
    "WAITING";

  let className =
    "border-slate-300 bg-slate-100 text-slate-600";

  if (
    normalized === "ACTIVE" ||
    normalized === "VERIFIED" ||
    normalized === "AGREED" ||
    normalized === "HEALTHY"
  ) {
    className =
      "border-green-500/20 bg-green-500/10 text-green-400";
  }

  if (
    normalized === "CRITICAL" ||
    normalized === "CONFLICT" ||
    normalized === "CONFIRMED_CONFLICT"
  ) {
    className =
      "border-red-500/20 bg-red-500/10 text-red-400";
  }

  if (
    normalized === "WARNING" ||
    normalized === "POTENTIAL_CONFLICT"
  ) {
    className =
      "border-orange-500/20 bg-orange-500/10 text-orange-400";
  }

  if (
    normalized === "DEGRADED"
  ) {
    className =
      "border-yellow-500/20 bg-yellow-500/10 text-yellow-400";
  }

  if (
    normalized === "STANDBY" ||
    normalized === "UNKNOWN"
  ) {
    className =
      "border-slate-300 bg-slate-100 text-slate-600";
  }

  return (
    <span
      className={`rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-wider ${className}`}
    >
      {normalized.replaceAll(
        "_",
        " ",
      )}
    </span>
  );
}

/* =========================================================
   AGENT CARD
========================================================= */

function AgentCard({
  number,
  name,
  state,
  result,
  accent,
}: {
  number: string;
  name: PhoenixAgentState["name"];
  state?: PhoenixAgentState;
  result?: {
    confidence: number;
    status: string;
    reasoning: string;
    finding: string;
  };
  accent: string;
}) {
  const confidence =
    state?.confidence ??
    result?.confidence ??
    0;

  const status =
    state?.status ??
    result?.status ??
    "STANDBY";

  const finding =
    result?.finding ??
    "Waiting for agent analysis.";

  const reasoning =
    result?.reasoning ??
    state?.reasoning ??
    "Waiting for incident signals.";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">

      <div className="flex items-center justify-between">

        <div>

          <p className="text-[10px] uppercase tracking-widest text-slate-400">
            Agent {number}
          </p>

          <h3 className="mt-1 font-bold">
            {name}
          </h3>

        </div>

        <StatusBadge
          status={status}
        />

      </div>

      <div className="mt-5">

        <p className="text-xs uppercase tracking-widest text-gray-600">
          Finding
        </p>

        <p className="mt-2 text-sm leading-6 text-slate-700">
          {finding}
        </p>

      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">

        <p className="text-[10px] uppercase tracking-widest text-slate-400">
          Reasoning
        </p>

        <p className="mt-2 text-xs leading-5 text-slate-500">
          {reasoning}
        </p>

      </div>

      <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">

        <span className="text-xs text-slate-500">
          Confidence
        </span>

        <span
          className={`text-sm font-bold ${accent}`}
        >
          {Math.round(
            confidence,
          )}
          %
        </span>

      </div>

    </div>
  );
}

/* =========================================================
   EVIDENCE SOURCE CARD
========================================================= */

function EvidenceSourceCard({
  evidence,
}: {
  evidence: DashboardEvidenceSource;
}) {
  const status =
    evidence.status.toUpperCase();

  let icon = "◉";

  if (
    evidence.source ===
    "CPU MONITOR"
  ) {
    icon = "CPU";
  } else if (
    evidence.source ===
    "SERVER HEALTH"
  ) {
    icon = "SRV";
  } else if (
    evidence.source ===
    "DATABASE HEALTH"
  ) {
    icon = "DB";
  } else if (
    evidence.source ===
    "NETWORK HEALTH"
  ) {
    icon = "NET";
  }

  let valueClass =
    "text-slate-700";

  if (
    status === "CRITICAL"
  ) {
    valueClass =
      "text-red-400";
  } else if (
    status === "DEGRADED"
  ) {
    valueClass =
      "text-yellow-400";
  } else if (
    status === "WARNING"
  ) {
    valueClass =
      "text-orange-400";
  } else if (
    status === "HEALTHY"
  ) {
    valueClass =
      "text-green-400";
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-white/20">

      {/* HEADER */}

      <div className="flex items-start justify-between gap-4">

        <div className="flex items-center gap-3">

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#080b12] text-[10px] font-bold text-slate-700">
            {icon}
          </div>

          <div>

            <p className="text-[10px] uppercase tracking-widest text-slate-400">
              Evidence Source
            </p>

            <h3 className="mt-1 text-sm font-bold text-slate-800">
              {evidence.source}
            </h3>

          </div>

        </div>

        <StatusBadge
          status={status}
        />

      </div>

      {/* METRIC */}

      <div className="mt-6">

        <p className="text-[10px] uppercase tracking-widest text-slate-400">
          {evidence.metric}
        </p>

        <p
          className={`mt-2 text-3xl font-bold ${valueClass}`}
        >
          {evidence.value}
        </p>

      </div>

      {/* FINDING */}

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">

        <p className="text-[10px] uppercase tracking-widest text-slate-400">
          Finding
        </p>

        <p className="mt-2 text-xs leading-5 text-slate-600">
          {evidence.finding}
        </p>

      </div>

      {/* CONFIDENCE */}

      <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">

        <span className="text-xs text-slate-500">
          Source Confidence
        </span>

        <span
          className={`text-sm font-bold ${valueClass}`}
        >
          {Math.round(
            evidence.confidence,
          )}
          %
        </span>

      </div>

    </div>
  );
}

/* =========================================================
   DASHBOARD
========================================================= */

export default function PhoenixDashboard() {
  const [incident, setIncident] =
    useState<Incident | null>(null);

  const [events, setEvents] =
    useState<IncidentEvent[]>([]);

  const [agentStates, setAgentStates] =
    useState<PhoenixAgentState[]>([]);

  const [pipeline, setPipeline] =
    useState<PhoenixPipelineResult | null>(
      null,
    );

  const [governanceRecord, setGovernanceRecord] =
    useState<GovernanceRecord | null>(null);

  const [actionBusy, setActionBusy] =
    useState(false);

  const [trustState, setTrustState] =
    useState<TrustState>({
      score: 75,
      totalActions: 0,
      successfulActions: 0,
      partialActions: 0,
      failedActions: 0,
      successRate: 0,
      lastUpdated: 0,
    });

  const [trustLedger, setTrustLedger] =
    useState<TrustLedgerEntry[]>([]);

  /* =======================================================
     LOAD DASHBOARD DATA
  ======================================================= */

  const loadDashboard = () => {
    try {
      /* -----------------------------------------------
         INCIDENT
      ------------------------------------------------ */

      const storedIncident =
        localStorage.getItem(
          "phoenix-active-incident",
        );

      if (storedIncident) {
        try {
          const parsed =
            JSON.parse(
              storedIncident,
            ) as Incident;

          setIncident(parsed);
        } catch {
          setIncident(null);
        }
      } else {
        setIncident(null);
      }

      /* -----------------------------------------------
         INCIDENT EVENTS
      ------------------------------------------------ */

      setEvents(
        getIncidentEvents(),
      );

      /* -----------------------------------------------
         AGENT STATES
      ------------------------------------------------ */

      setAgentStates(
        getPhoenixAgentStates(),
      );

      /* -----------------------------------------------
         PHOENIX PIPELINE
      ------------------------------------------------ */

      setPipeline(
        getPhoenixPipelineResult(),
      );

      setTrustState(getTrustState());
      setTrustLedger(getTrustLedger());
    } catch (error) {
      console.error(
        "Phoenix dashboard loading error:",
        error,
      );
    }
  };

  /* =======================================================
     INITIAL LOAD + LIVE REFRESH
  ======================================================= */

  useEffect(() => {
    loadDashboard();

    const interval =
      window.setInterval(() => {
        loadDashboard();
      }, 1000);

    const handleStorage = () => {
      loadDashboard();
    };

    const handlePhoenixEvent = () => {
      loadDashboard();
    };

    const handlePipelineUpdate = () => {
      loadDashboard();
    };

    window.addEventListener(
      "storage",
      handleStorage,
    );

    window.addEventListener(
      "phoenix-incident-event",
      handlePhoenixEvent,
    );

    window.addEventListener(
      "phoenix-pipeline-update",
      handlePipelineUpdate,
    );

    return () => {
      window.clearInterval(
        interval,
      );

      window.removeEventListener(
        "storage",
        handleStorage,
      );

      window.removeEventListener(
        "phoenix-incident-event",
        handlePhoenixEvent,
      );

      window.removeEventListener(
        "phoenix-pipeline-update",
        handlePipelineUpdate,
      );
    };
  }, []);

  /* =======================================================
     GOVERNANCE STATE
  ======================================================= */

  useEffect(() => {
    if (!incident || !pipeline) {
      setGovernanceRecord(null);
      return;
    }

    const existing = getGovernanceState();
    const sameIncident =
      existing?.incidentId === incident.id;

    const actionLocked =
      sameIncident &&
      (existing?.authorization === "APPROVED" ||
        existing?.authorization === "REJECTED" ||
        existing?.actionStatus === "EXECUTING" ||
        existing?.actionStatus === "COMPLETED" ||
        existing?.actionStatus === "FAILED");

    if (actionLocked) {
      setGovernanceRecord(existing);
      return;
    }

    const requestedAction =
      pipeline.decision?.reasoning ??
      "Stabilize the affected system using a bounded and reversible response.";

    const criticalEvidenceCount =
      normalizeEvidenceSources(
        pipeline.evidenceSources,
      ).filter(
        (source: DashboardEvidenceSource) =>
          source.status.toUpperCase() === "CRITICAL",
      ).length;

    const computed = calculateGovernance({
      severity: pipeline.severity,
      confidence: pipeline.overallConfidence,
      evidenceStatus: pipeline.evidenceStatus,
      evidenceCount: normalizeEvidenceSources(
        pipeline.evidenceSources,
      ).length,
      criticalEvidenceCount,
      conflictStatus: pipeline.conflictStatus,
      consensusStatus:
        pipeline.consensus?.status,
      consensusConfidence:
        pipeline.consensus?.confidence,
      requestedAction,
      authorizationRequired: pipeline.autonomy?.level === 2,
    });

    const saved = saveGovernanceState(
      computed,
      incident.id,
      computed.recommendedAction,
    );

    setGovernanceRecord(saved);
  }, [incident?.id, pipeline]);

  /* =======================================================
     GOVERNANCE ACTIONS
  ======================================================= */

  const refreshGovernance = () => {
    setGovernanceRecord(getGovernanceState());
  };

  const handleApproveAction = () => {
    if (!incident) return;

    const approved = approveGovernanceAction(
      incident.id,
      "Operator",
    );

    if (approved) {
      setGovernanceRecord(approved);
    }
  };

  const handleRejectAction = () => {
    if (!incident) return;

    const rejected = rejectGovernanceAction(
      incident.id,
    );

    if (rejected) {
      setGovernanceRecord(rejected);
    }
  };

  const handleExecuteAction = () => {
    if (!incident || actionBusy) return;

    const executing = startGovernanceAction(
      incident.id,
    );

    if (!executing) return;

    setGovernanceRecord(executing);
    setActionBusy(true);

    window.setTimeout(() => {
      const completed = completeGovernanceAction(
        incident.id,
        "SUCCESS",
        "Simulated infrastructure stabilization completed successfully. System health returned to the expected operating range.",
      );

      if (completed) {
        const alreadyRecorded = getTrustLedger().some(
          (entry) => entry.incidentId === incident.id,
        );

        if (!alreadyRecorded) {
          recordTrustOutcome({
            incidentId: incident.id,
            action: completed.action,
            outcome: "SUCCESS",
            confidence,
            autonomyLevel: completed.level,
            note: "Controlled response completed successfully and the simulated system returned to stable operation.",
          });
        }
      }

      setGovernanceRecord(completed);
      setTrustState(getTrustState());
      setTrustLedger(getTrustLedger());
      setActionBusy(false);
    }, 2500);
  };

  useEffect(() => {
    refreshGovernance();

    const handleGovernanceUpdate = () => {
      refreshGovernance();
      setTrustState(getTrustState());
      setTrustLedger(getTrustLedger());
    };

    const handleTrustUpdate = () => {
      setTrustState(getTrustState());
      setTrustLedger(getTrustLedger());
    };

    window.addEventListener(
      "phoenix-governance-update",
      handleGovernanceUpdate,
    );

    window.addEventListener(
      "phoenix-trust-update",
      handleTrustUpdate,
    );

    return () => {
      window.removeEventListener(
        "phoenix-governance-update",
        handleGovernanceUpdate,
      );

      window.removeEventListener(
        "phoenix-trust-update",
        handleTrustUpdate,
      );
    };
  }, []);

  /* =======================================================
     AGENT RESULTS
  ======================================================= */

  const observerResult =
    pipeline?.observer;

  const analystResult =
    pipeline?.analyst;

  const verifierResult =
    pipeline?.verifier;

  const consensusResult =
    pipeline?.consensus;

  /* =======================================================
     AGENT STATES
  ======================================================= */

  const observerState =
    getAgentState(
      agentStates,
      "OBSERVER",
    );

  const analystState =
    getAgentState(
      agentStates,
      "ANALYST",
    );

  const verifierState =
    getAgentState(
      agentStates,
      "VERIFIER",
    );

  const consensusState =
    getAgentState(
      agentStates,
      "CONSENSUS",
    );

  /* =======================================================
     CATEGORY
  ======================================================= */

  const category = useMemo(() => {
    if (pipeline?.category) {
      return pipeline.category;
    }

    return getCategoryFromFinding(
      analystResult?.finding,
    );
  }, [
    pipeline?.category,
    analystResult?.finding,
  ]);

  /* =======================================================
     SEVERITY
  ======================================================= */

  const severity = useMemo(() => {
    if (pipeline?.severity) {
      return pipeline.severity;
    }

    return getSeverityFromFinding(
      analystResult?.finding,
    );
  }, [
    pipeline?.severity,
    analystResult?.finding,
  ]);

  /* =======================================================
     CONFIDENCE
  ======================================================= */

  const confidence =
    pipeline
      ? Math.round(
          pipeline.overallConfidence,
        )
      : 0;

  /* =======================================================
     EVIDENCE
  ======================================================= */

  const evidenceStatus =
    pipeline?.evidenceStatus ??
    "UNKNOWN";

  const evidenceReason =
    pipeline?.evidenceReason ??
    "Waiting for evidence.";

  const evidenceSources: DashboardEvidenceSource[] =
    normalizeEvidenceSources(pipeline?.evidenceSources);

  const evidenceBundle =
    pipeline?.evidenceBundle;

  const criticalEvidenceCount =
    evidenceSources.filter(
      (source: DashboardEvidenceSource) =>
        source.status.toUpperCase() === "CRITICAL",
    ).length;

  /* =======================================================
     CONFLICT
  ======================================================= */

  const conflictStatus =
    pipeline?.conflictStatus ??
    "NONE";

  const conflictReason =
    pipeline?.conflictReason ??
    "No conflict analysis available.";

  /* =======================================================
     AUTONOMY
  ======================================================= */

  const autonomyLevel =
    pipeline?.autonomy?.level ??
    0;

  const autonomyReason =
    pipeline?.autonomy?.reason ??
    "Phoenix is waiting for sufficient evidence.";

  /* =======================================================
     DECISION
  ======================================================= */

  const decision =
    pipeline?.decision?.type ??
    "NO_ACTION";

  const decisionReason =
    pipeline?.decision?.reasoning ??
    "No decision has been generated.";

  const governance: GovernanceResult =
    governanceRecord
      ? {
          level: governanceRecord.level,
          levelLabel:
            governanceRecord.level === 0
              ? "BLOCKED"
              : governanceRecord.level === 1
                ? "SUPERVISED"
                : governanceRecord.level === 2
                  ? "CONTROLLED"
                  : "AUTONOMOUS",
          decision: governanceRecord.decision,
          reason: governanceRecord.reason,
          authorization: governanceRecord.authorization,
          actionStatus: governanceRecord.actionStatus,
          outcome: governanceRecord.outcome,
          riskScore: governanceRecord.riskScore,
          requiresHumanApproval:
            governanceRecord.level < 3,
          recommendedAction:
            governanceRecord.action,
        }
      : {
          level: 0,
          levelLabel: "BLOCKED",
          decision: "BLOCKED",
          reason: "Waiting for governance evaluation.",
          authorization: "PENDING",
          actionStatus: "WAITING_FOR_APPROVAL",
          outcome: "UNKNOWN",
          riskScore: 100,
          requiresHumanApproval: true,
          recommendedAction:
            "Waiting for verified incident evidence.",
        };

  /* =======================================================
     INCIDENT STATUS
  ======================================================= */

  const isActive =
    incident?.status === "ACTIVE";

  /* =======================================================
     DEBATE
  ======================================================= */

  const debate: DashboardDebateEntry[] =
    normalizeDebateEntries(pipeline?.debate);

  /* =======================================================
     TIMELINE
  ======================================================= */

  const latestEvents =
    [...events]
      .sort(
        (a, b) =>
          getTimestampNumber(
            b.timestamp,
          ) -
          getTimestampNumber(
            a.timestamp,
          ),
      )
      .slice(0, 15);

  const navigationItems: Array<{
    icon: string;
    label: string;
    href: string;
    active: boolean;
  }> = [
    { icon: "⌂", label: "Command Center", href: "/dashboard", active: true },
    { icon: "△", label: "Active Incidents", href: "/conversation", active: false },
    { icon: "◉", label: "Evidence", href: "#evidence", active: false },
    { icon: "◌", label: "Agent Debate", href: "#debate", active: false },
    { icon: "◎", label: "Consensus", href: "#consensus", active: false },
    { icon: "◈", label: "Governance", href: "#governance", active: false },
    { icon: "ϟ", label: "Action Log", href: "#action", active: false },
    { icon: "◷", label: "History", href: "/dashboard/history", active: false },
    { icon: "▤", label: "Reports", href: "#reports", active: false },
    { icon: "⚙", label: "Settings", href: "#settings", active: false },
  ];

  /* =======================================================
     RETURN
  ======================================================= */

  return (
    <main className="min-h-screen bg-[#eef4f8] text-slate-900">
      {/* =========================================================
          HEADER
      ========================================================= */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center gap-4 px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#073b4c] text-lg font-black text-white shadow-sm">
              P
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900 md:text-xl">
                  PHOENIX PROTOCOL
                </h1>
                <span className="hidden rounded-full bg-[#dff7f1] px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.14em] text-[#0f766e] sm:inline-flex">
                  Command Center
                </span>
              </div>
              <p className="truncate text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                AI Incident Command System
              </p>
            </div>
          </div>

          <div className="ml-auto hidden w-full max-w-[460px] lg:block">
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-[#f7fafc] px-4 py-2.5 shadow-sm">
              <span className="text-slate-400">⌕</span>
              <span className="flex-1 text-xs text-slate-400">
                Search incidents, evidence, agents, or commands...
              </span>
              <span className="rounded-lg bg-white px-2 py-1 text-[10px] font-semibold text-slate-400 shadow-sm">
                ⌘ K
              </span>
            </div>
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm">
              ♧
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-right shadow-sm">
              <p className="text-[10px] font-bold text-slate-700">
                INCIDENT OPS
              </p>
              <p className="text-[9px] text-slate-400">
                Real-time monitoring
              </p>
            </div>
            <div
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 shadow-sm ${
                isActive
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-white text-slate-500"
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isActive ? "bg-emerald-500" : "bg-slate-400"
                }`}
              />
              <div>
                <p className="text-[10px] font-bold">
                  {isActive ? "SYSTEM ACTIVE" : "SYSTEM STANDBY"}
                </p>
                <p className="text-[9px] opacity-70">
                  Autonomy L{autonomyLevel}
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1600px] grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* =======================================================
            SIDEBAR
        ======================================================== */}
        <aside className="border-b border-slate-200 bg-white p-4 lg:min-h-[calc(100vh-73px)] lg:border-b-0 lg:border-r">
          <nav className="space-y-1">
            {navigationItems.map(({ icon, label, href, active }) => (
              <a
                key={label}
                href={href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#c9f4eb] text-[#075985] shadow-sm"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-50 text-sm text-slate-500">
                  {icon}
                </span>
                <span className="flex-1">{label}</span>
                {label === "Active Incidents" && incident && (
                  <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-600">
                    1
                  </span>
                )}
                {label === "Evidence" && (
                  <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600">
                    {evidenceSources.length}
                  </span>
                )}
                {label === "Agent Debate" && (
                  <span className="rounded-full bg-cyan-50 px-1.5 py-0.5 text-[9px] font-bold text-cyan-600">
                    {debate.length}
                  </span>
                )}
                {label === "Governance" && (
                  <span className="rounded-full bg-violet-50 px-1.5 py-0.5 text-[9px] font-bold text-violet-600">
                    L{governance.level}
                  </span>
                )}
              </a>
            ))}
          </nav>

          <div className="mt-6 rounded-2xl bg-[#063b49] p-4 text-white shadow-lg">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-100">
              Phoenix Intelligence
            </p>
            <p className="mt-2 text-sm font-extrabold leading-5">
              Evidence first.
              <br />
              Decisions with control.
            </p>
            <p className="mt-3 text-[10px] leading-5 text-cyan-100/70">
              Governance turns model confidence into bounded operational authority.
            </p>
          </div>
        </aside>

        {/* =======================================================
            MAIN COMMAND CENTER
        ======================================================== */}
        <div className="min-w-0 bg-[#eef4f8] p-4 md:p-6">
          {/* PAGE TITLE */}
          <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                Operational Overview
              </p>
              <h2 className="mt-1 text-3xl font-black tracking-tight text-slate-900">
                {incident?.title ?? "Awaiting incident"}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Phoenix turns a live incident conversation into verified evidence, independent reasoning, governed autonomy, and controlled response.
              </p>
            </div>
            <div className="flex gap-2">
              <a
                href="/dashboard/history"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 shadow-sm transition hover:border-slate-300"
              >
                View History
              </a>
              <a
                href="/conversation"
                className="rounded-xl bg-[#0f766e] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#115e59]"
              >
                Start Investigation
              </a>
            </div>
          </div>

          {/* =======================================================
              KPI CARDS
          ======================================================== */}
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Active Incidents
                  </p>
                  <p className="mt-2 text-3xl font-black text-slate-900">
                    {incident ? 1 : 0}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-lg text-emerald-600">
                  ◉
                </div>
              </div>
              <p className="mt-4 text-[10px] font-semibold text-emerald-600">
                Live incident room
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Critical Evidence
                  </p>
                  <p className="mt-2 text-3xl font-black text-slate-900">
                    {criticalEvidenceCount}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-lg text-rose-600">
                  ⚠
                </div>
              </div>
              <p className="mt-4 text-[10px] font-semibold text-rose-600">
                Independent sources verified
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    AI Confidence
                  </p>
                  <p className="mt-2 text-3xl font-black text-slate-900">
                    {confidence}%
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 text-lg text-cyan-700">
                  ✦
                </div>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#18a999] transition-all duration-500"
                  style={{ width: `${Math.min(confidence, 100)}%` }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Autonomy Level
                  </p>
                  <p className="mt-2 text-3xl font-black text-slate-900">
                    {governance.level}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-lg text-violet-600">
                  ◈
                </div>
              </div>
              <p className="mt-4 text-[10px] font-semibold text-violet-600">
                {governance.levelLabel}
              </p>
              <div className="mt-3 flex gap-1">
                {[0, 1, 2, 3].map((level) => (
                  <span
                    key={level}
                    className={`h-1.5 flex-1 rounded-full ${
                      level <= governance.level
                        ? "bg-[#1aa896]"
                        : "bg-slate-100"
                    }`}
                  />
                ))}
              </div>
            </div>
          </section>

          {/* =======================================================
              FAST AUTHORIZATION GATE
          ======================================================== */}
          <section id="authorization" className="mt-5 rounded-2xl border border-violet-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-violet-600">Authorization Gate</p>
                <h3 className="mt-1 text-lg font-black text-slate-900">Human Approval Required</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {governance.level >= 2
                    ? "Phoenix has verified evidence and consensus. Approve the bounded response before execution."
                    : "Authorization becomes available only when Phoenix reaches a controlled governance decision."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-violet-700">
                  LEVEL {governance.level}
                </span>
                <span className={`rounded-full border px-3 py-1.5 text-[10px] font-black uppercase tracking-wider ${
                  governance.authorization === "APPROVED"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : governance.authorization === "REJECTED"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                }`}>
                  {governance.authorization}
                </span>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-violet-100 bg-violet-50/60 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-violet-500">Proposed Action</p>
                  <p className="mt-1 text-sm font-semibold leading-6 text-slate-700">{governance.recommendedAction}</p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {governance.level >= 2 && governance.authorization === "PENDING" ? (
                    <>
                      <button
                        type="button"
                        onClick={handleApproveAction}
                        className="rounded-xl bg-[#149b86] px-5 py-3 text-xs font-black uppercase tracking-wider text-white shadow-sm transition hover:bg-[#0f766e]"
                      >
                        Approve Action
                      </button>
                      <button
                        type="button"
                        onClick={handleRejectAction}
                        className="rounded-xl border border-rose-200 bg-white px-5 py-3 text-xs font-black uppercase tracking-wider text-rose-600 transition hover:bg-rose-50"
                      >
                        Reject Action
                      </button>
                    </>
                  ) : governance.authorization === "APPROVED" ? (
                    <button
                      type="button"
                      onClick={handleExecuteAction}
                      disabled={actionBusy || governance.actionStatus !== "APPROVED"}
                      className="rounded-xl bg-[#073b4c] px-5 py-3 text-xs font-black uppercase tracking-wider text-white shadow-sm transition hover:bg-[#052c39] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {actionBusy ? "Executing..." : "Execute Controlled Action"}
                    </button>
                  ) : (
                    <span className="rounded-xl border border-slate-300 bg-slate-100 px-5 py-3 text-xs font-black uppercase tracking-wider text-slate-600">
                      Waiting for controlled governance
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* =======================================================
              ACTIVE INCIDENT + AI COMMAND CENTER
          ======================================================== */}
          <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
                    ⌘
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                      Active Incident
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-black text-slate-900">
                        {incident?.id ?? "NO-ACTIVE-INCIDENT"}
                      </h3>
                      <StatusBadge status={incident ? "ACTIVE" : "STANDBY"} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {incident?.title ?? "Waiting for the next investigation to begin."}
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Started
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-700">
                    {incident ? formatStartedAt(incident.startedAt) : "—"}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid border-y border-slate-100 sm:grid-cols-3">
                <div className="border-b border-slate-100 px-4 py-4 sm:border-b-0 sm:border-r">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Category
                  </p>
                  <p className="mt-2 text-sm font-black text-slate-800">
                    {category}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Analyst classification
                  </p>
                </div>
                <div className="border-b border-slate-100 px-4 py-4 sm:border-b-0 sm:border-r">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Severity
                  </p>
                  <p
                    className={`mt-2 text-sm font-black ${
                      severity === "CRITICAL"
                        ? "text-rose-600"
                        : severity === "HIGH"
                          ? "text-orange-500"
                          : severity === "MEDIUM"
                            ? "text-amber-500"
                            : "text-slate-700"
                    }`}
                  >
                    {severity}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Risk classification
                  </p>
                </div>
                <div className="px-4 py-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    AI Confidence
                  </p>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="text-sm font-black text-slate-800">
                      {confidence}%
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1aa896]"
                        style={{ width: `${Math.min(confidence, 100)}%` }}
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Phoenix intelligence confidence
                  </p>
                </div>
              </div>

              {/* DECISION CHAIN */}
              <div className="mt-5 rounded-2xl border border-slate-200 bg-[#f8fbfd] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
                      Decision Chain
                    </p>
                    <p className="mt-1 text-sm font-black text-slate-800">
                      Phoenix governance pipeline
                    </p>
                  </div>
                  <span className="rounded-full bg-cyan-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-cyan-700">
                    Live State
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-11">
                  {[
                    "DETECT",
                    "OBSERVE",
                    "ANALYZE",
                    "VERIFY",
                    "DEBATE",
                    "CONSENSUS",
                    "RISK",
                    "AUTH",
                    "ACTION",
                    "OUTCOME",
                    "TRUST",
                  ].map((step, index) => {
                    const completed =
                      index <= 6 ||
                      (index === 7 && governance.authorization === "APPROVED") ||
                      (index === 8 &&
                        (governance.actionStatus === "EXECUTING" ||
                          governance.actionStatus === "COMPLETED")) ||
                      (index === 9 && governance.actionStatus === "COMPLETED") ||
                      (index === 10 && trustLedger.length > 0);

                    return (
                      <div key={`${step}-${index}`} className="flex min-w-0 flex-col items-center gap-2">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-full border text-xs font-black shadow-sm ${
                            completed
                              ? "border-[#17a794] bg-[#dff7f1] text-[#0f766e]"
                              : "border-slate-300 bg-slate-50 text-slate-500"
                          }`}
                        >
                          {completed ? "✓" : index + 1}
                        </div>
                        <span className={`text-center text-[8px] font-bold tracking-[0.08em] ${completed ? "text-slate-700" : "text-slate-500"}`}>
                          {step}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* AI COMMAND CENTER */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
                    AI Command Center
                  </p>
                  <h3 className="mt-1 text-base font-black text-slate-900">
                    Multi-Agent Operations
                  </h3>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-emerald-600">
                  All Systems Operational
                </span>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {[
                  ["Observer", observerState, observerResult, "bg-cyan-500"],
                  ["Analyst", analystState, analystResult, "bg-sky-500"],
                  ["Verifier", verifierState, verifierResult, "bg-emerald-500"],
                  ["Infrastructure", agentStates.find((s) => s.name === "INFRASTRUCTURE"), undefined, "bg-emerald-500"],
                  ["Database", agentStates.find((s) => s.name === "DATABASE"), undefined, "bg-emerald-500"],
                  ["Network", agentStates.find((s) => s.name === "NETWORK"), undefined, "bg-emerald-500"],
                  ["Security", agentStates.find((s) => s.name === "SECURITY"), undefined, "bg-emerald-500"],
                  ["Consensus", consensusState, consensusResult, "bg-teal-500"],
                ].map(([label, state, result, dot]) => {
                  const typedState = state as PhoenixAgentState | undefined;
                  const typedResult = result as { confidence: number; status: string } | undefined;
                  const rowConfidence = typedState?.confidence ?? typedResult?.confidence ?? 0;
                  const rowStatus = typedState?.status ?? typedResult?.status ?? "STANDBY";
                  return (
                    <div key={label as string} className="flex items-center gap-3 py-3">
                      <span className={`h-2.5 w-2.5 rounded-full ${dot as string}`} />
                      <div className="min-w-0 w-[110px]">
                        <p className="truncate text-xs font-bold text-slate-800">{label as string}</p>
                        <p className="text-[9px] text-slate-400">{String(rowStatus)}</p>
                      </div>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-[#1aa896]" style={{ width: `${Math.min(rowConfidence, 100)}%` }} />
                      </div>
                      <span className="w-8 text-right text-[10px] font-bold text-slate-500">{Math.round(rowConfidence)}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* =======================================================
              EVIDENCE / CONFLICT / GOVERNANCE / TRUST / ACTIVITY
          ======================================================== */}
          <section className="mt-5 grid gap-4 xl:grid-cols-[1.2fr_0.9fr_1fr_1fr]">
            <div id="evidence" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Evidence Overview</p>
                  <h3 className="mt-1 text-base font-black">{evidenceSources.length} Sources</h3>
                </div>
                <span className="text-[10px] font-bold text-slate-400">{evidenceStatus}</span>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2">
                {[
                  ["Critical", criticalEvidenceCount, "bg-rose-500"],
                  ["Warning", evidenceSources.filter((e) => e.status.toUpperCase() === "WARNING" || e.status.toUpperCase() === "DEGRADED").length, "bg-orange-400"],
                  ["Healthy", evidenceSources.filter((e) => e.status.toUpperCase() === "HEALTHY").length, "bg-emerald-500"],
                ].map(([label, value, color]) => (
                  <div key={label as string} className="rounded-xl bg-slate-50 p-3 text-center">
                    <span className={`mx-auto block h-2 w-2 rounded-full ${color as string}`} />
                    <p className="mt-2 text-xl font-black">{value as number}</p>
                    <p className="text-[9px] font-semibold text-slate-400">{label as string}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-xl bg-[#f6fbfa] p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">Evidence Engine</p>
                <p className="mt-1 text-xs leading-5 text-slate-600">{evidenceReason}</p>
              </div>
            </div>

            <div id="consensus" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Conflict Status</p>
                  <h3 className={`mt-1 text-base font-black ${conflictStatus === "NONE" ? "text-emerald-600" : "text-orange-500"}`}>
                    {conflictStatus.replaceAll("_", " ")}
                  </h3>
                </div>
                <div className={`flex h-11 w-11 items-center justify-center rounded-full ${conflictStatus === "NONE" ? "bg-emerald-50 text-emerald-600" : "bg-orange-50 text-orange-600"}`}>
                  {conflictStatus === "NONE" ? "✓" : "!"}
                </div>
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-500">{conflictReason}</p>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Consensus</p>
                <div className="mt-2 flex items-center justify-between">
                  <StatusBadge status={consensusResult?.status ?? consensusState?.status ?? "WAITING"} />
                  <span className="text-lg font-black text-slate-800">{Math.round(consensusResult?.confidence ?? consensusState?.confidence ?? 0)}%</span>
                </div>
              </div>
            </div>

            <div id="governance" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Governance / Authorization</p>
                  <h3 className="mt-1 text-base font-black">LEVEL {governance.level}</h3>
                </div>
                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-violet-700">
                  {governance.levelLabel}
                </span>
              </div>
              <div className="mt-4 rounded-xl bg-violet-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">Risk Score</span>
                  <span className="text-sm font-black text-violet-800">{governance.riskScore}%</span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-white">
                  <div className="h-full rounded-full bg-violet-500" style={{ width: `${governance.riskScore}%` }} />
                </div>
              </div>
              <div className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Authorization</span>
                  <StatusBadge status={governance.authorization} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Action Status</span>
                  <span className="font-bold text-slate-700">{governance.actionStatus.replaceAll("_", " ")}</span>
                </div>
              </div>
            </div>

            <div id="action" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Trust Ledger</p>
                  <h3 className="mt-1 text-base font-black">{trustState.score} / 100</h3>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-full border-8 border-emerald-100 text-xs font-black text-emerald-700">
                  {trustState.score}
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Success Rate</p>
                  <p className="mt-1 text-lg font-black text-emerald-600">{trustState.successRate}%</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Total Actions</p>
                  <p className="mt-1 text-lg font-black text-slate-800">{trustState.totalActions}</p>
                </div>
              </div>
              {trustLedger[trustLedger.length - 1] && (
                <div className="mt-4 rounded-xl bg-emerald-50 p-3">
                  <p className="text-[10px] font-bold text-emerald-700">{getTrustImpactLabel(trustLedger[trustLedger.length - 1].trustChange)}</p>
                  <p className="mt-1 text-xs text-emerald-700/80">
                    {trustLedger[trustLedger.length - 1].trustChange > 0 ? "+" : ""}{trustLedger[trustLedger.length - 1].trustChange} points from the latest outcome.
                  </p>
                </div>
              )}
              <p className="mt-3 text-[10px] text-slate-400">Trust-based future autonomy: LEVEL {getRecommendedAutonomyFromTrust(trustState.score)}</p>
            </div>
          </section>

          {/* =======================================================
              DEBATE
          ======================================================== */}
          <section id="debate" className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Phase 1 · Agent Debate</p>
                <h3 className="mt-1 text-lg font-black">Independent Multi-Agent Reasoning</h3>
                <p className="mt-1 text-xs text-slate-500">Different agents challenge the incident from separate operational perspectives before collective agreement.</p>
              </div>
              <div className="flex flex-wrap gap-2 text-[9px] font-bold uppercase tracking-[0.1em]">
                {debate.length > 0 ? debate.slice(0, 4).map((entry) => (
                  <span key={entry.agent} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">{entry.agent}</span>
                )) : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-400">Waiting</span>}
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {debate.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 xl:col-span-4">
                  No debate records available yet.
                </div>
              ) : (
                debate.map((entry) => (
                  <div key={`${entry.agent}-${entry.confidence}`} className="rounded-xl border border-slate-200 bg-[#fbfdfe] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-black text-slate-800">{entry.agent}</p>
                      <span className="text-[10px] font-black text-slate-500">{entry.confidence}%</span>
                    </div>
                    <p className="mt-3 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Position</p>
                    <p className="mt-1 text-xs leading-5 text-slate-700">{entry.position}</p>
                    <p className="mt-3 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Evidence</p>
                    <p className="mt-1 text-[10px] leading-5 text-slate-500">{entry.evidence}</p>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* =======================================================
              EVIDENCE SOURCES
          ======================================================== */}
          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Phase 2 · Evidence Intelligence</p>
                <h3 className="mt-1 text-lg font-black">Independent Evidence Sources</h3>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-emerald-700">{evidenceStatus}</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {evidenceSources.map((evidence) => (
                <EvidenceSourceCard key={`${evidence.source}-${evidence.metric}`} evidence={evidence} />
              ))}
            </div>
          </section>

          {/* =======================================================
              PHOENIX DECISION + GOVERNANCE ACTION
          ======================================================== */}
          <section className="mt-5 grid gap-4 xl:grid-cols-[1fr_420px]">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Phoenix Decision</p>
                  <h3 className="mt-1 text-2xl font-black uppercase tracking-tight text-slate-900">{decision.replaceAll("_", " ")}</h3>
                  <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-500">{decisionReason}</p>
                </div>
                <div className="rounded-2xl bg-slate-50 px-4 py-3 text-center">
                  <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Autonomy</p>
                  <p className="mt-1 text-xl font-black">L{governance.level}</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-violet-600">Governance Gate</p>
                  <h3 className="mt-1 text-base font-black">Authorization & Controlled Action</h3>
                </div>
                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.1em] text-violet-700">Risk {governance.riskScore}%</span>
              </div>

              <div className="mt-4 rounded-xl bg-[#f7f4ff] p-3">
                <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-violet-500">Proposed Action</p>
                <p className="mt-1 text-xs leading-5 text-slate-700">{governance.recommendedAction}</p>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <p className="text-[8px] font-bold uppercase tracking-[0.1em] text-slate-400">Authorization</p>
                  <p className="mt-1 text-[10px] font-black text-slate-700">{governance.authorization}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <p className="text-[8px] font-bold uppercase tracking-[0.1em] text-slate-400">Action</p>
                  <p className="mt-1 text-[10px] font-black text-slate-700">{governance.actionStatus.replaceAll("_", " ")}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <p className="text-[8px] font-bold uppercase tracking-[0.1em] text-slate-400">Outcome</p>
                  <p className="mt-1 text-[10px] font-black text-slate-700">{governance.outcome}</p>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                {governance.requiresHumanApproval && governance.authorization === "PENDING" && governance.level >= 2 && (
                  <>
                    <button type="button" onClick={handleApproveAction} className="w-full rounded-xl bg-[#149b86] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-white shadow-sm transition hover:bg-[#0f766e]">
                      Approve Action
                    </button>
                    <button type="button" onClick={handleRejectAction} className="w-full rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-rose-600 transition hover:bg-rose-100">
                      Reject Action
                    </button>
                  </>
                )}

                {governance.authorization === "APPROVED" && governance.actionStatus === "APPROVED" && (
                  <button type="button" onClick={handleExecuteAction} disabled={actionBusy} className="w-full rounded-xl bg-[#073b4c] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-white shadow-sm transition hover:bg-[#052c39] disabled:cursor-not-allowed disabled:opacity-50">
                    {actionBusy ? "Executing..." : "Execute Controlled Action"}
                  </button>
                )}

                {governance.actionStatus === "EXECUTING" && (
                  <div className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-center text-xs font-black uppercase tracking-[0.1em] text-cyan-700">
                    Action executing · outcome monitoring
                  </div>
                )}

                {governance.actionStatus === "COMPLETED" && governance.outcome === "SUCCESS" && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-xs font-black uppercase tracking-[0.1em] text-emerald-700">
                    Outcome verified · system stabilized
                  </div>
                )}

                {governance.authorization === "REJECTED" && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-center text-xs font-black uppercase tracking-[0.1em] text-rose-700">
                    Action rejected by operator
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* =======================================================
              RECENT ACTIVITY
          ======================================================== */}
          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Recent Activity</p>
                <h3 className="mt-1 text-lg font-black">Incident Activity</h3>
              </div>
              <span className="text-[10px] font-semibold text-slate-400">Latest 15 events</span>
            </div>

            <div className="mt-4 space-y-2">
              {latestEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">No incident events yet.</div>
              ) : (
                latestEvents.map((event: IncidentEvent, index: number) => (
                  <div key={`${event.id}-${index}`} className="flex gap-4 rounded-xl bg-[#f8fafb] px-4 py-3">
                    <div className="w-20 shrink-0 text-[10px] font-semibold text-slate-400">{formatTime(event.timestamp)}</div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">{event.type}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-700">{event.message}</p>
                    </div>
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#18a999]" />
                  </div>
                ))
              )}
            </div>
          </section>

          {/* =======================================================
              QUICK ACTIONS
          ======================================================== */}
          <section className="mt-5 rounded-2xl border border-[#c9ebe5] bg-[#e9f8f4] p-4 shadow-sm">
            <div className="grid gap-3 md:grid-cols-[1fr_repeat(4,minmax(0,1fr))]">
              <div className="flex items-center gap-3 px-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-xl text-[#0f766e] shadow-sm">ϟ</span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0f766e]">Quick Actions</p>
                  <p className="text-xs text-slate-500">Operate on the current incident</p>
                </div>
              </div>
              <a href="/conversation" className="rounded-xl bg-[#0f766e] px-4 py-3 text-center text-xs font-black text-white shadow-sm transition hover:bg-[#115e59]">
                Start Investigation
                <span className="block mt-1 text-[9px] font-medium text-emerald-100">Gather more evidence</span>
              </a>
              <button type="button" onClick={handleApproveAction} disabled={!incident || governance.authorization !== "PENDING" || governance.level < 2} className="rounded-xl border border-[#99ddd2] bg-white px-4 py-3 text-center text-xs font-black text-[#0f766e] transition hover:bg-[#f4fffd] disabled:cursor-not-allowed disabled:opacity-40">
                Approve Action
                <span className="block mt-1 text-[9px] font-medium text-slate-400">Authorize response</span>
              </button>
              <a href="/dashboard/history" className="rounded-xl border border-[#99ddd2] bg-white px-4 py-3 text-center text-xs font-black text-slate-700 transition hover:bg-[#f4fffd]">
                View History
                <span className="block mt-1 text-[9px] font-medium text-slate-400">Past incidents & actions</span>
              </a>
              <button type="button" onClick={() => window.print()} className="rounded-xl border border-[#99ddd2] bg-white px-4 py-3 text-center text-xs font-black text-slate-700 transition hover:bg-[#f4fffd]">
                Generate Report
                <span className="block mt-1 text-[9px] font-medium text-slate-400">Print current command center</span>
              </button>
            </div>
          </section>

          {/* =======================================================
              SYSTEM STATUS
          ======================================================== */}
          <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Voice Interface", status: "OPERATIONAL", textClass: "text-emerald-600", bgClass: "bg-emerald-50" },
              { label: "Evidence Engine", status: "OPERATIONAL", textClass: "text-emerald-600", bgClass: "bg-emerald-50" },
              { label: "Multi-Agent Consensus", status: "OPERATIONAL", textClass: "text-emerald-600", bgClass: "bg-emerald-50" },
              { label: "Controlled Autonomy", status: `LEVEL ${autonomyLevel}`, textClass: "text-violet-600", bgClass: "bg-violet-50" },
            ].map(({ label, status, textClass, bgClass }) => (
              <div key={label} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <p className="text-xs font-bold text-slate-700">{label}</p>
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-black ${bgClass} ${textClass}`}>{status}</span>
              </div>
            ))}
          </section>
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white py-4">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between px-4 text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400 md:px-6">
          <span>PHOENIX PROTOCOL</span>
          <span>AI INCIDENT COMMAND SYSTEM</span>
        </div>
      </footer>
    </main>
  );
}
