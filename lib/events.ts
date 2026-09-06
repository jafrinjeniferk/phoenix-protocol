export type IncidentEventType =
  | "DETECTED"
  | "AGENT_ACTIVE"
  | "EVIDENCE"
  | "INVESTIGATION"
  | "VERIFICATION"
  | "DECISION";

export type IncidentEvent = {
  id: string;
  type: IncidentEventType;
  message: string;
  timestamp: string;
};

const STORAGE_KEY = "phoenix-incident-events";

export function getIncidentEvents(): IncidentEvent[] {
  if (typeof window === "undefined") {
    return [];
  }

  const stored = localStorage.getItem(STORAGE_KEY);

  if (!stored) {
    return [];
  }

  try {
    return JSON.parse(stored) as IncidentEvent[];
  } catch {
    return [];
  }
}

export function addIncidentEvent(
  type: IncidentEventType,
  message: string,
) {
  if (typeof window === "undefined") {
    return;
  }

  const event: IncidentEvent = {
    id: `EVENT-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 8)}`,
    type,
    message,
    timestamp: new Date().toISOString(),
  };

  const events = getIncidentEvents();

  events.push(event);

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(events),
  );

  window.dispatchEvent(
    new CustomEvent("phoenix-incident-event"),
  );
}

export function clearIncidentEvents() {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.removeItem(STORAGE_KEY);

  window.dispatchEvent(
    new CustomEvent("phoenix-incident-event"),
  );
}