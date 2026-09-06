export type IncidentStatus =
  | "ACTIVE"
  | "RESOLVED"
  | "STANDBY";

export type Incident = {
  id: string;
  title: string;
  status: IncidentStatus;
  startedAt: string;
};

export function createIncident(title = "AI Incident Investigation"): Incident {
  const incident: Incident = {
    id: `INC-${Date.now()}`,
    title,
    status: "ACTIVE",
    startedAt: new Date().toISOString(),
  };

  return incident;
}

export function saveIncident(incident: Incident) {
  if (typeof window === "undefined") return;

  localStorage.setItem(
    "phoenix-active-incident",
    JSON.stringify(incident),
  );
}

export function getActiveIncident(): Incident | null {
  if (typeof window === "undefined") return null;

  const stored = localStorage.getItem(
    "phoenix-active-incident",
  );

  if (!stored) return null;

  try {
    return JSON.parse(stored) as Incident;
  } catch {
    return null;
  }
}

export function clearIncident() {
  if (typeof window === "undefined") return;

  localStorage.removeItem(
    "phoenix-active-incident",
  );
}