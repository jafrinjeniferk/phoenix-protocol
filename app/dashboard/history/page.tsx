"use client";

import { useEffect, useMemo, useState } from "react";
import type { Incident } from "@/lib/incident";

const CONVERSATION_HISTORY_KEY = "phoenix-conversation-history";
const CONVERSATION_STORAGE_KEY = "phoenix-active-conversation";
const INCIDENT_KEY = "phoenix-active-incident";
const EVENTS_KEY = "phoenix-incident-events";

type IncidentEvent = {
  id?: string;
  type?: string;
  message?: string;
  timestamp?: string | number;
};

type PersistedConversation = {
  channel: string;
  uid: string;
  agentId?: string;
  incidentId: string;
  startedAt: string;
};

type StoredConversation = {
  session: PersistedConversation;
  incident: Incident;
  events: IncidentEvent[];
  pipeline?: unknown;
  agentStates?: unknown;
};

type IncidentWithOptionalFields = Incident & {
  category?: string;
  severity?: string;
};

type NavItem = {
  label: string;
  href: string;
  active?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { label: "Command Center", href: "/dashboard" },
  { label: "Active Incidents", href: "/dashboard" },
  { label: "Evidence", href: "/dashboard" },
  { label: "Agent Debate", href: "/dashboard" },
  { label: "Consensus", href: "/dashboard" },
  { label: "Governance", href: "/dashboard" },
  { label: "Action Log", href: "/dashboard" },
  { label: "History", href: "/dashboard/history", active: true },
  { label: "Reports", href: "/dashboard/history" },
];

function getStoredConversations(): StoredConversation[] {
  if (typeof window === "undefined") return [];

  const raw = localStorage.getItem(CONVERSATION_HISTORY_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter((value): value is StoredConversation => {
      if (!value || typeof value !== "object") return false;

      const record = value as Partial<StoredConversation>;

      return Boolean(
        record.session &&
          record.incident &&
          typeof record.incident.id === "string",
      );
    });
  } catch {
    return [];
  }
}

function getCategory(incident: Incident): string {
  const value = incident as IncidentWithOptionalFields;
  return value.category?.trim() || "INCIDENT";
}

function getSeverity(incident: Incident): string {
  const value = incident as IncidentWithOptionalFields;
  return value.severity?.trim() || "UNKNOWN";
}

function getTimestamp(value?: string | number): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !value) return 0;

  const numeric = Number(value);
  if (!Number.isNaN(numeric)) return numeric;

  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatDate(value?: string | number): string {
  const timestamp = getTimestamp(value);
  if (!timestamp) return "Unknown";
  return new Date(timestamp).toLocaleString();
}

function relativeTime(value?: string | number): string {
  const timestamp = getTimestamp(value);
  if (!timestamp) return "Unknown";

  const difference = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(difference / 60000);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;

  return new Date(timestamp).toLocaleDateString();
}

function getPreview(record: StoredConversation): string {
  const event = record.events.find(
    (item) =>
      item.type === "INVESTIGATION" &&
      typeof item.message === "string" &&
      item.message.trim().length > 0,
  );

  if (!event?.message) {
    return "No conversation preview available.";
  }

  const message = event.message.trim();

  if (message.startsWith("Operator:")) {
    return message.slice("Operator:".length).trim();
  }

  if (message.startsWith("Phoenix AI:")) {
    return message.slice("Phoenix AI:".length).trim();
  }

  return message;
}

function statusClass(status?: string): string {
  switch ((status ?? "UNKNOWN").toUpperCase()) {
    case "ACTIVE":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "RESOLVED":
      return "border-slate-200 bg-slate-100 text-slate-600";
    default:
      return "border-amber-200 bg-amber-50 text-amber-700";
  }
}

export default function ConversationHistoryPage() {
  const [records, setRecords] = useState<StoredConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"ALL" | "ACTIVE" | "RESOLVED">("ALL");
  const [opening, setOpening] = useState(false);

  const refresh = () => {
    const next = getStoredConversations().sort((a, b) => {
      const aTime = getTimestamp(
        a.session.startedAt || a.incident.startedAt,
      );
      const bTime = getTimestamp(
        b.session.startedAt || b.incident.startedAt,
      );
      return bTime - aTime;
    });

    setRecords(next);

    setSelectedId((current) => {
      if (current && next.some((record) => record.incident.id === current)) {
        return current;
      }
      return next[0]?.incident.id ?? null;
    });
  };

  useEffect(() => {
    refresh();

    const onStorage = () => refresh();
    const onHistory = () => refresh();
    const onIncident = () => refresh();

    window.addEventListener("storage", onStorage);
    window.addEventListener("phoenix-conversation-history", onHistory);
    window.addEventListener("phoenix-incident-event", onIncident);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("phoenix-conversation-history", onHistory);
      window.removeEventListener("phoenix-incident-event", onIncident);
    };
  }, []);

  const filteredRecords = useMemo(() => {
    const normalized = query.trim().toLowerCase();

    return records.filter((record) => {
      const status = (record.incident.status ?? "UNKNOWN").toUpperCase();

      if (filter !== "ALL" && status !== filter) return false;
      if (!normalized) return true;

      const searchText = [
        record.incident.id,
        record.incident.title,
        getCategory(record.incident),
        getSeverity(record.incident),
        getPreview(record),
      ]
        .join(" ")
        .toLowerCase();

      return searchText.includes(normalized);
    });
  }, [records, query, filter]);

  const selected = useMemo(() => {
    if (!selectedId) return filteredRecords[0] ?? null;

    return (
      filteredRecords.find((record) => record.incident.id === selectedId) ??
      filteredRecords[0] ??
      null
    );
  }, [filteredRecords, selectedId]);

  const activeCount = records.filter(
    (record) => record.incident.status === "ACTIVE",
  ).length;

  const resolvedCount = records.filter(
    (record) => record.incident.status === "RESOLVED",
  ).length;

  const openSelectedConversation = () => {
    if (!selected || opening) return;

    setOpening(true);

    localStorage.setItem(
      INCIDENT_KEY,
      JSON.stringify(selected.incident),
    );

    localStorage.setItem(
      CONVERSATION_STORAGE_KEY,
      JSON.stringify(selected.session),
    );

    localStorage.setItem(
      EVENTS_KEY,
      JSON.stringify(Array.isArray(selected.events) ? selected.events : []),
    );

    window.location.href = "/conversation";
  };

  return (
    <main className="min-h-screen bg-[#eef4f7] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex h-[78px] items-center justify-between px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <a
              href="/dashboard"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-100 bg-emerald-50 text-lg font-black text-emerald-700"
            >
              P
            </a>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black tracking-[0.12em] text-slate-900">
                  PHOENIX PROTOCOL
                </h1>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[9px] font-black uppercase tracking-[0.16em] text-emerald-700">
                  Command Center
                </span>
              </div>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                AI Incident Command System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/dashboard"
              className="hidden rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 md:block"
            >
              Command Center
            </a>
            <a
              href="/conversation"
              className="rounded-xl bg-[#0b817a] px-4 py-2 text-xs font-black uppercase tracking-wider text-white transition hover:bg-[#086c67]"
            >
              Start Investigation
            </a>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-78px)]">
        <aside className="hidden w-[235px] shrink-0 border-r border-slate-200 bg-white lg:block">
          <div className="flex h-full flex-col px-4 py-5">
            <p className="px-3 text-[9px] font-black uppercase tracking-[0.22em] text-slate-400">
              Operations
            </p>

            <nav className="mt-3 space-y-1.5">
              {NAV_ITEMS.map((item: NavItem) => (
                <a
                  key={`${item.label}-${item.href}`}
                  href={item.href}
                  className={`flex items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold transition ${
                    item.active
                      ? "bg-emerald-50 text-emerald-700"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.active && (
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  )}
                </a>
              ))}
            </nav>

            <div className="mt-auto rounded-2xl bg-gradient-to-br from-[#0b5350] to-[#087d77] p-4 text-white">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-100">
                Phoenix Protocol
              </p>
              <p className="mt-2 text-sm font-black leading-5">
                Evidence.
                <br />
                Debate.
                <br />
                Governed Action.
              </p>
              <p className="mt-3 text-[10px] leading-4 text-emerald-50/80">
                Every incident keeps its own investigation timeline.
              </p>
            </div>
          </div>
        </aside>

        <section className="min-w-0 flex-1 px-5 py-6 lg:px-8">
          <div className="mx-auto max-w-[1500px]">
            <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-600">
                  Incident Archive
                </p>
                <h2 className="mt-1 text-3xl font-black tracking-tight text-slate-900">
                  Conversation History
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                  Review saved investigations and reopen an unfinished Phoenix
                  conversation with its persisted context.
                </p>
              </div>

              <div className="flex gap-3">
                <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">
                    Total
                  </p>
                  <p className="mt-1 text-xl font-black">{records.length}</p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3">
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-emerald-600">
                    Active
                  </p>
                  <p className="mt-1 text-xl font-black text-emerald-700">
                    {activeCount}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">
                    Resolved
                  </p>
                  <p className="mt-1 text-xl font-black text-slate-700">
                    {resolvedCount}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 grid gap-5 xl:grid-cols-[0.9fr_1.5fr]">
              <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_16px_50px_rgba(15,23,42,0.06)]">
                <div className="border-b border-slate-100 p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-black">Saved Investigations</h3>
                      <p className="mt-1 text-xs text-slate-400">
                        {filteredRecords.length} shown
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={refresh}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-slate-500 hover:bg-slate-50"
                    >
                      Refresh
                    </button>
                  </div>

                  <div className="mt-4 flex gap-2">
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search incidents..."
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-emerald-300 focus:bg-white"
                    />
                    <select
                      value={filter}
                      onChange={(event) =>
                        setFilter(
                          event.target.value as
                            | "ALL"
                            | "ACTIVE"
                            | "RESOLVED",
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-600"
                    >
                      <option value="ALL">All</option>
                      <option value="ACTIVE">Active</option>
                      <option value="RESOLVED">Resolved</option>
                    </select>
                  </div>
                </div>

                <div className="max-h-[690px] overflow-y-auto p-4">
                  {filteredRecords.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-12 text-center">
                      <p className="text-sm font-bold text-slate-600">
                        No saved conversations
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Start an investigation to create a conversation record.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredRecords.map((record: StoredConversation) => {
                        const selectedRow =
                          selectedId === record.incident.id;

                        return (
                          <button
                            key={record.incident.id}
                            type="button"
                            onClick={() => setSelectedId(record.incident.id)}
                            className={`w-full rounded-2xl border p-4 text-left transition ${
                              selectedRow
                                ? "border-emerald-300 bg-emerald-50/70 shadow-sm"
                                : "border-slate-200 bg-white hover:border-emerald-200 hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-black">
                                  {record.incident.id}
                                </p>
                                <p className="mt-1 truncate text-xs font-semibold text-slate-500">
                                  {record.incident.title}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-black uppercase tracking-wider ${statusClass(
                                  record.incident.status,
                                )}`}
                              >
                                {record.incident.status ?? "UNKNOWN"}
                              </span>
                            </div>

                            <p className="mt-3 line-clamp-2 text-xs leading-5 text-slate-500">
                              {getPreview(record)}
                            </p>

                            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[10px] text-slate-400">
                              <span>
                                {record.events.length} events
                              </span>
                              <span>
                                {relativeTime(
                                  record.session.startedAt ||
                                    record.incident.startedAt,
                                )}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-3xl border border-slate-200 bg-white shadow-[0_16px_50px_rgba(15,23,42,0.06)]">
                {selected ? (
                  <>
                    <div className="border-b border-slate-100 p-6">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-white">
                              {selected.incident.id}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wider ${statusClass(
                                selected.incident.status,
                              )}`}
                            >
                              {selected.incident.status ?? "UNKNOWN"}
                            </span>
                          </div>
                          <h3 className="mt-3 text-2xl font-black">
                            {selected.incident.title}
                          </h3>
                          <p className="mt-1 text-xs text-slate-400">
                            Started {formatDate(selected.session.startedAt)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={openSelectedConversation}
                          disabled={opening}
                          className="rounded-2xl bg-[#0b817a] px-5 py-3 text-xs font-black uppercase tracking-wider text-white transition hover:bg-[#086c67] disabled:opacity-50"
                        >
                          {opening ? "Opening..." : "Open Conversation"}
                        </button>
                      </div>

                      <div className="mt-6 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                            Category
                          </p>
                          <p className="mt-2 text-sm font-black">
                            {getCategory(selected.incident)}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                            Severity
                          </p>
                          <p className="mt-2 text-sm font-black text-orange-600">
                            {getSeverity(selected.incident)}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                            Events
                          </p>
                          <p className="mt-2 text-sm font-black">
                            {selected.events.length}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-6">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-black">
                            Investigation Timeline
                          </h4>
                          <p className="mt-1 text-xs text-slate-400">
                            Persisted events from this incident.
                          </p>
                        </div>
                        <span className="rounded-xl bg-slate-50 px-3 py-2 text-[10px] font-bold text-slate-500">
                          {selected.events.length} events
                        </span>
                      </div>

                      <div className="mt-5 max-h-[520px] overflow-y-auto pr-2">
                        {selected.events.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                            No timeline events saved.
                          </div>
                        ) : (
                          <div className="relative space-y-3 pl-7">
                            <div className="absolute bottom-3 left-[9px] top-3 w-px bg-slate-200" />

                            {selected.events
                              .slice()
                              .sort(
                                (a: IncidentEvent, b: IncidentEvent) =>
                                  getTimestamp(b.timestamp) -
                                  getTimestamp(a.timestamp),
                              )
                              .map(
                                (
                                  event: IncidentEvent,
                                  index: number,
                                ) => (
                                  <div
                                    key={
                                      event.id ??
                                      `${event.type ?? "EVENT"}-${index}`
                                    }
                                    className="relative rounded-2xl border border-slate-200 bg-slate-50 p-4"
                                  >
                                    <span className="absolute -left-[25px] top-5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />

                                    <div className="flex items-center gap-2">
                                      <span className="rounded-lg bg-white px-2 py-1 text-[9px] font-black uppercase tracking-wider text-slate-500">
                                        {event.type ?? "EVENT"}
                                      </span>
                                      <span className="text-[9px] text-slate-400">
                                        {relativeTime(event.timestamp)}
                                      </span>
                                    </div>

                                    <p className="mt-2 text-xs leading-5 text-slate-600">
                                      {event.message ??
                                        "No event message available."}
                                    </p>
                                  </div>
                                ),
                              )}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex min-h-[640px] items-center justify-center p-8 text-center">
                    <div>
                      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl border border-emerald-100 bg-emerald-50 text-2xl text-emerald-700">
                        ◷
                      </div>
                      <h3 className="mt-4 text-lg font-black">
                        Select an investigation
                      </h3>
                      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">
                        Choose a saved Phoenix incident to inspect its timeline
                        and reopen the conversation.
                      </p>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
