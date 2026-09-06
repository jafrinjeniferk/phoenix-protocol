import { NextResponse } from "next/server";

type AgentStatus = {
  name: string;
  role: string;
  status: "ONLINE" | "OFFLINE" | "INVESTIGATING" | "WAITING";
};

type Evidence = {
  id: string;
  source: string;
  description: string;
  confidence: number;
  timestamp: string;
};

type Decision = {
  id: string;
  action: string;
  reason: string;
  confidence: number;
  authorized: boolean;
  timestamp: string;
};

type IncidentState = {
  id: string;
  status: "STANDBY" | "ACTIVE" | "RESOLVED";
  title: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  confidence: number;
  autonomyLevel: number;
  startedAt: string | null;
  updatedAt: string;

  agents: AgentStatus[];

  evidence: Evidence[];

  decisions: Decision[];
};

// Simple in-memory state for the hackathon prototype.
// Later this can be replaced with PostgreSQL / Supabase / MongoDB.
let incidentState: IncidentState = {
  id: "PHX-001",
  status: "STANDBY",
  title: "No active incident",
  riskLevel: "LOW",
  confidence: 0,
  autonomyLevel: 0,
  startedAt: null,
  updatedAt: new Date().toISOString(),

  agents: [
    {
      name: "Observer",
      role: "Incident Detection",
      status: "OFFLINE",
    },
    {
      name: "Infrastructure",
      role: "Infrastructure Analysis",
      status: "OFFLINE",
    },
    {
      name: "Database",
      role: "Database Analysis",
      status: "OFFLINE",
    },
    {
      name: "Security",
      role: "Security Analysis",
      status: "OFFLINE",
    },
    {
      name: "Evidence Verifier",
      role: "Evidence Verification",
      status: "OFFLINE",
    },
    {
      name: "Consensus Engine",
      role: "Decision Consensus",
      status: "OFFLINE",
    },
  ],

  evidence: [],

  decisions: [],
};

export async function GET() {
  return NextResponse.json({
    success: true,
    incident: incidentState,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const action = body.action;

    // START INCIDENT
    if (action === "START") {
      const now = new Date().toISOString();

      incidentState = {
        ...incidentState,

        id: `PHX-${Date.now()}`,

        status: "ACTIVE",

        title:
          body.title ||
          "Phoenix Incident Response Session",

        riskLevel: "LOW",

        confidence: 10,

        autonomyLevel: 1,

        startedAt: now,

        updatedAt: now,

        agents: incidentState.agents.map((agent) => ({
          ...agent,
          status: "ONLINE",
        })),

        evidence: [],

        decisions: [],
      };

      return NextResponse.json({
        success: true,
        message: "Phoenix incident started.",
        incident: incidentState,
      });
    }

    // RESET INCIDENT
    if (action === "RESET") {
      const now = new Date().toISOString();

      incidentState = {
        ...incidentState,

        status: "STANDBY",

        title: "No active incident",

        riskLevel: "LOW",

        confidence: 0,

        autonomyLevel: 0,

        startedAt: null,

        updatedAt: now,

        agents: incidentState.agents.map((agent) => ({
          ...agent,
          status: "OFFLINE",
        })),

        evidence: [],

        decisions: [],
      };

      return NextResponse.json({
        success: true,
        message: "Phoenix incident reset.",
        incident: incidentState,
      });
    }

    // RESOLVE INCIDENT
    if (action === "RESOLVE") {
      const now = new Date().toISOString();

      incidentState = {
        ...incidentState,

        status: "RESOLVED",

        autonomyLevel: 0,

        updatedAt: now,

        agents: incidentState.agents.map((agent) => ({
          ...agent,
          status: "OFFLINE",
        })),
      };

      return NextResponse.json({
        success: true,
        message: "Phoenix incident resolved.",
        incident: incidentState,
      });
    }

    // UPDATE INCIDENT
    if (action === "UPDATE") {
      const now = new Date().toISOString();

      incidentState = {
        ...incidentState,

        riskLevel:
          body.riskLevel || incidentState.riskLevel,

        confidence:
          typeof body.confidence === "number"
            ? body.confidence
            : incidentState.confidence,

        autonomyLevel:
          typeof body.autonomyLevel === "number"
            ? body.autonomyLevel
            : incidentState.autonomyLevel,

        title:
          body.title || incidentState.title,

        updatedAt: now,
      };

      return NextResponse.json({
        success: true,
        message: "Incident state updated.",
        incident: incidentState,
      });
    }

    // ADD EVIDENCE
    if (action === "ADD_EVIDENCE") {
      const now = new Date().toISOString();

      const evidence: Evidence = {
        id: `EVD-${Date.now()}`,

        source:
          body.source || "Unknown Source",

        description:
          body.description || "No description provided.",

        confidence:
          typeof body.confidence === "number"
            ? body.confidence
            : 50,

        timestamp: now,
      };

      incidentState = {
        ...incidentState,

        evidence: [
          ...incidentState.evidence,
          evidence,
        ],

        updatedAt: now,
      };

      return NextResponse.json({
        success: true,
        message: "Evidence added.",
        incident: incidentState,
      });
    }

    // ADD DECISION
    if (action === "ADD_DECISION") {
      const now = new Date().toISOString();

      const decision: Decision = {
        id: `DEC-${Date.now()}`,

        action:
          body.decision || "Unknown decision",

        reason:
          body.reason || "No reason provided.",

        confidence:
          typeof body.confidence === "number"
            ? body.confidence
            : 50,

        authorized:
          body.authorized === true,

        timestamp: now,
      };

      incidentState = {
        ...incidentState,

        decisions: [
          ...incidentState.decisions,
          decision,
        ],

        updatedAt: now,
      };

      return NextResponse.json({
        success: true,
        message: "Decision recorded.",
        incident: incidentState,
      });
    }

    return NextResponse.json(
      {
        success: false,
        error: "Unknown incident action.",
      },
      { status: 400 }
    );
  } catch (error) {
    console.error("Phoenix incident API error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Invalid request.",
      },
      { status: 400 }
    );
  }
}