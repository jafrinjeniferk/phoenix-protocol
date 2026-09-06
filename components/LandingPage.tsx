
'use client';

import {
  useState,
  useRef,
  Suspense,
  useEffect,
  useCallback,
} from 'react';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import type { RTMClient } from 'agora-rtm';

import type {
  AgoraTokenData,
  ClientStartRequest,
  AgentResponse,
  AgoraRenewalTokens,
} from '../types/conversation';

import { ErrorBoundary } from './ErrorBoundary';
import { LoadingSkeleton } from './LoadingSkeleton';
import { QuickstartPreCallCard } from './QuickstartPreCallCard';

import {
  createIncident,
  type Incident,
} from '@/lib/incident';

import {
  addIncidentEvent,
  clearIncidentEvents,
} from '@/lib/incident-events';

import {
  analyzeIncident,
} from '@/lib/incident-analyzer';

import {
  clearPhoenixPipelineResult,
  runPhoenixAgentPipeline,
} from '@/lib/phoenix-agents';

/*
 * ==============================================================
 * PERSISTED AGORA SESSION
 * ==============================================================
 */

type PersistedConversation = {
  channel: string;
  uid: string;
  agentId?: string;
  incidentId: string;
  startedAt: string;
};

type ChatMessage = {
  id: string;
  speaker: 'Operator' | 'Phoenix AI';
  text: string;
  timestamp: string;
};

type StoredConversation = {
  session: PersistedConversation;
  incident: Incident;
  events: Array<{
    id?: string;
    type?: string;
    message?: string;
    timestamp?: number | string;
  }>;
  pipeline?: unknown;
  agentStates?: unknown;
};

const CONVERSATION_STORAGE_KEY =
  'phoenix-active-conversation';

const CONVERSATION_HISTORY_KEY =
  'phoenix-conversation-history';

const ACTIVE_INCIDENT_KEY =
  'phoenix-active-incident';

const INCIDENT_EVENTS_KEY =
  'phoenix-incident-events';

const PIPELINE_KEY =
  'phoenix-pipeline-result';

const AGENT_STATES_KEY =
  'phoenix-agent-states';

/*
 * ==============================================================
 * SAFE JSON RESPONSE READER
 * ==============================================================
 */

async function readJsonResponse(
  response: Response,
) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `Server returned non-JSON response (${response.status}): ${text.slice(
        0,
        300,
      )}`,
    );
  }
}

/*
 * ==============================================================
 * AGORA CONVERSATION COMPONENT
 * ==============================================================
 */

const ConversationComponent = dynamic(
  () => import('./ConversationComponent'),
  {
    ssr: false,
  },
);

/*
 * ==============================================================
 * AGORA PROVIDER
 * ==============================================================
 */

const AgoraProvider = dynamic(
  async () => {
    const {
      AgoraRTCProvider,
      default: AgoraRTC,
    } = await import('agora-rtc-react');

    return {
      default: function AgoraProviders({
        children,
      }: {
        children: React.ReactNode;
      }) {
        const clientRef = useRef<
          ReturnType<
            typeof AgoraRTC.createClient
          > | null
        >(null);

        if (!clientRef.current) {
          clientRef.current =
            AgoraRTC.createClient({
              mode: 'rtc',
              codec: 'vp8',
            });
        }

        return (
          <AgoraRTCProvider
            client={clientRef.current}
          >
            {children}
          </AgoraRTCProvider>
        );
      },
    };
  },
  {
    ssr: false,
  },
);

/*
 * ==============================================================
 * MAIN LANDING PAGE
 * ==============================================================
 */

export default function LandingPage() {
  const [
    showConversation,
    setShowConversation,
  ] = useState(false);

  const [
    isLoading,
    setIsLoading,
  ] = useState(false);

  const [
    error,
    setError,
  ] = useState<string | null>(null);

  const [
    agoraData,
    setAgoraData,
  ] = useState<AgoraTokenData | null>(
    null,
  );

  const [
    rtmClient,
    setRtmClient,
  ] = useState<RTMClient | null>(
    null,
  );

  const [
    agentJoinError,
    setAgentJoinError,
  ] = useState(false);

  const [
    incident,
    setIncident,
  ] = useState<Incident | null>(
    null,
  );

  const [
    chatHistory,
    setChatHistory,
  ] = useState<ChatMessage[]>([]);

  const [
    historyOpen,
    setHistoryOpen,
  ] = useState(true);

  /*
   * ============================================================
   * TRANSCRIPTION STATE
   * ============================================================
   */

  const transcriptionTurns =
    useRef<
      Map<
        string,
        {
          speaker:
            | 'Operator'
            | 'Phoenix AI';
          text: string;
          final: boolean;
          timestamp: number;
        }
      >
    >(new Map());

  /*
   * ============================================================
   * OPERATOR INCIDENT CONTEXT
   * ============================================================
   */

  const operatorTurns =
    useRef<
      Map<string, string>
    >(new Map());

  /*
   * ============================================================
   * LAST ANALYZED INCIDENT CONTEXT
   * ============================================================
   */

  const lastAnalyzedIncidentText =
    useRef<string>('');

  /*
   * ============================================================
   * CURRENT INCIDENT ID
   * ============================================================
   */

  const currentIncidentId =
    useRef<string | null>(
      null,
    );

  /*
   * ============================================================
   * GET STORED EVENTS
   * ============================================================
   */

  const getStoredIncidentEvents =
    useCallback(() => {
      if (
        typeof window ===
        'undefined'
      ) {
        return [];
      }

      const stored =
        localStorage.getItem(
          INCIDENT_EVENTS_KEY,
        );

      if (!stored) {
        return [];
      }

      try {
        const parsed =
          JSON.parse(
            stored,
          );

        return Array.isArray(
          parsed,
        )
          ? parsed
          : [];
      } catch {
        return [];
      }
    }, []);

  /*
   * ============================================================
   * SAVE CURRENT EVENTS
   * ============================================================
   */

  const saveStoredIncidentEvents =
    useCallback(
      (events: any[]) => {
        if (
          typeof window ===
          'undefined'
        ) {
          return;
        }

        localStorage.setItem(
          INCIDENT_EVENTS_KEY,
          JSON.stringify(
            events,
          ),
        );

        window.dispatchEvent(
          new CustomEvent(
            'phoenix-incident-event',
          ),
        );
      },
      [],
    );

  /*
   * ============================================================
   * CONVERSATION HISTORY HELPERS
   * ============================================================
   */

  const getConversationHistory =
    useCallback((): StoredConversation[] => {
      if (
        typeof window ===
        'undefined'
      ) {
        return [];
      }

      const stored =
        localStorage.getItem(
          CONVERSATION_HISTORY_KEY,
        );

      if (!stored) {
        return [];
      }

      try {
        const parsed =
          JSON.parse(
            stored,
          );

        if (
          !Array.isArray(
            parsed,
          )
        ) {
          return [];
        }

        return parsed.filter(
          (
            record: any,
          ) =>
            record &&
            record.incident &&
            record.session &&
            typeof record.incident.id ===
              'string',
        );
      } catch {
        return [];
      }
    }, []);

  const saveConversationHistory =
    useCallback(
      (
        records: StoredConversation[],
      ) => {
        if (
          typeof window ===
          'undefined'
        ) {
          return;
        }

        localStorage.setItem(
          CONVERSATION_HISTORY_KEY,
          JSON.stringify(
            records,
          ),
        );

        window.dispatchEvent(
          new CustomEvent(
            'phoenix-incident-event',
          ),
        );

        console.log(
          '[Phoenix] Conversation history saved:',
          records.length,
        );
      },
      [],
    );

  /*
   * ============================================================
   * UPSERT CONVERSATION HISTORY
   * ============================================================
   *
   * Each incident gets ONE history record.
   *
   * If the incident already exists, update it.
   * Otherwise create a new record.
   */

  const upsertConversationHistory =
    useCallback(
      (
        record: StoredConversation,
      ) => {
        if (
          typeof window ===
          'undefined'
        ) {
          return;
        }

        const records =
          getConversationHistory();

        const existingIndex =
          records.findIndex(
            (item) =>
              item.incident.id ===
              record.incident.id,
          );

        if (
          existingIndex >= 0
        ) {
          records[
            existingIndex
          ] = record;
        } else {
          records.push(
            record,
          );
        }

        records.sort(
          (
            a,
            b,
          ) =>
            new Date(
              b.incident.startedAt,
            ).getTime() -
            new Date(
              a.incident.startedAt,
            ).getTime(),
        );

        saveConversationHistory(
          records,
        );

        console.log(
          '[Phoenix] Conversation archived/updated:',
          record.incident.id,
        );
      },
      [
        getConversationHistory,
        saveConversationHistory,
      ],
    );

  /*
   * ============================================================
   * ARCHIVE CURRENT CONVERSATION
   * ============================================================
   *
   * IMPORTANT:
   *
   * This function copies the CURRENT incident into the permanent
   * conversation history before the active timeline is cleared.
   */

  const archiveCurrentConversation =
    useCallback(
      (
        incidentToArchive?: Incident | null,
      ) => {
        if (
          typeof window ===
          'undefined'
        ) {
          return;
        }

        const currentIncident =
          incidentToArchive ??
          incident;

        if (
          !currentIncident
        ) {
          console.log(
            '[Phoenix] Nothing to archive.',
          );

          return;
        }

        const sessionStored =
          localStorage.getItem(
            CONVERSATION_STORAGE_KEY,
          );

        if (
          !sessionStored
        ) {
          console.log(
            '[Phoenix] No Agora session found for incident:',
            currentIncident.id,
          );

          return;
        }

        let session:
          | PersistedConversation
          | null =
          null;

        try {
          session =
            JSON.parse(
              sessionStored,
            ) as PersistedConversation;
        } catch {
          session =
            null;
        }

        if (
          !session ||
          session.incidentId !==
            currentIncident.id
        ) {
          console.warn(
            '[Phoenix] Session does not match incident. Archive skipped.',
          );

          return;
        }

        const events =
          getStoredIncidentEvents();

        let pipeline:
          | unknown
          | undefined;

        const pipelineStored =
          localStorage.getItem(
            PIPELINE_KEY,
          );

        if (
          pipelineStored
        ) {
          try {
            pipeline =
              JSON.parse(
                pipelineStored,
              );
          } catch {
            pipeline =
              undefined;
          }
        }

        let agentStates:
          | unknown
          | undefined;

        const agentStatesStored =
          localStorage.getItem(
            AGENT_STATES_KEY,
          );

        if (
          agentStatesStored
        ) {
          try {
            agentStates =
              JSON.parse(
                agentStatesStored,
              );
          } catch {
            agentStates =
              undefined;
          }
        }

        const record: StoredConversation =
          {
            session,
            incident:
              currentIncident,
            events,
            pipeline,
            agentStates,
          };

        upsertConversationHistory(
          record,
        );

        console.log(
          '[Phoenix] Current conversation archived successfully:',
          {
            incidentId:
              currentIncident.id,
            events:
              events.length,
          },
        );
      },
      [
        incident,
        getStoredIncidentEvents,
        upsertConversationHistory,
      ],
    );

  /*
   * ============================================================
   * UPDATE SAVED HISTORY LIVE
   * ============================================================
   *
   * This is important because a conversation may remain ACTIVE
   * for a long time. We continuously update its saved history
   * record as messages arrive.
   */

  const updateCurrentConversationHistory =
    useCallback(() => {
      if (
        typeof window ===
        'undefined'
      ) {
        return;
      }

      const currentIncident =
        incident;

      if (
        !currentIncident
      ) {
        return;
      }

      const sessionStored =
        localStorage.getItem(
          CONVERSATION_STORAGE_KEY,
        );

      if (
        !sessionStored
      ) {
        return;
      }

      let session:
        | PersistedConversation
        | null =
        null;

      try {
        session =
          JSON.parse(
            sessionStored,
          ) as PersistedConversation;
      } catch {
        return;
      }

      if (
        !session ||
        session.incidentId !==
          currentIncident.id
      ) {
        return;
      }

      const events =
        getStoredIncidentEvents();

      let pipeline:
        | unknown
        | undefined;

      const pipelineStored =
        localStorage.getItem(
          PIPELINE_KEY,
        );

      if (
        pipelineStored
      ) {
        try {
          pipeline =
            JSON.parse(
              pipelineStored,
            );
        } catch {
          pipeline =
            undefined;
        }
      }

      let agentStates:
        | unknown
        | undefined;

      const agentStatesStored =
        localStorage.getItem(
          AGENT_STATES_KEY,
        );

      if (
        agentStatesStored
      ) {
        try {
          agentStates =
            JSON.parse(
              agentStatesStored,
            );
        } catch {
          agentStates =
            undefined;
        }
      }

      upsertConversationHistory({
        session,
        incident:
          currentIncident,
        events,
        pipeline,
        agentStates,
      });
    }, [
      incident,
      getStoredIncidentEvents,
      upsertConversationHistory,
    ]);

  /*
   * ============================================================
   * REFRESH CHAT HISTORY
   * ============================================================
   */

  const refreshChatHistory =
    useCallback(() => {
      const events =
        getStoredIncidentEvents();

      const messages: ChatMessage[] = [];

      for (
        let i = 0;
        i < events.length;
        i++
      ) {
        const event =
          events[i];

        if (
          event?.type !==
          'INVESTIGATION'
        ) {
          continue;
        }

        const message =
          typeof event.message ===
          'string'
            ? event.message.trim()
            : '';

        let speaker:
          | 'Operator'
          | 'Phoenix AI'
          | null =
          null;

        let text = '';

        if (
          message.startsWith(
            'Operator:',
          )
        ) {
          speaker =
            'Operator';

          text =
            message
              .slice(
                'Operator:'.length,
              )
              .trim();
        } else if (
          message.startsWith(
            'Phoenix AI:',
          )
        ) {
          speaker =
            'Phoenix AI';

          text =
            message
              .slice(
                'Phoenix AI:'.length,
              )
              .trim();
        }

        if (
          !speaker ||
          !text
        ) {
          continue;
        }

        messages.push({
          id:
            typeof event.id ===
            'string'
              ? event.id
              : `chat-${i}`,
          speaker,
          text,
          timestamp:
            typeof event.timestamp ===
            'string'
              ? event.timestamp
              : new Date().toISOString(),
        });
      }

      setChatHistory(
        messages,
      );
    }, [
      getStoredIncidentEvents,
    ]);

  useEffect(() => {
    refreshChatHistory();

    const handleHistoryUpdate =
      () => {
        refreshChatHistory();
      };

    window.addEventListener(
      'storage',
      handleHistoryUpdate,
    );

    window.addEventListener(
      'phoenix-incident-event',
      handleHistoryUpdate as EventListener,
    );

    return () => {
      window.removeEventListener(
        'storage',
        handleHistoryUpdate,
      );

      window.removeEventListener(
        'phoenix-incident-event',
        handleHistoryUpdate as EventListener,
      );
    };
  }, [
    refreshChatHistory,
  ]);

  /*
   * ============================================================
   * RESTORE CURRENT INCIDENT + CONVERSATION
   * ============================================================
   */

  useEffect(() => {
    import('agora-rtc-react').catch(
      () => {},
    );

    import('agora-rtm').catch(
      () => {},
    );

    const storedIncident =
      localStorage.getItem(
        ACTIVE_INCIDENT_KEY,
      );

    if (
      storedIncident
    ) {
      try {
        const parsedIncident =
          JSON.parse(
            storedIncident,
          ) as Incident;

        setIncident(
          parsedIncident,
        );

        currentIncidentId.current =
          parsedIncident.id;

        console.log(
          '[Phoenix] Restored current incident:',
          parsedIncident.id,
        );
      } catch {
        localStorage.removeItem(
          ACTIVE_INCIDENT_KEY,
        );

        currentIncidentId.current =
          null;
      }
    }

    const events =
      getStoredIncidentEvents();

    const restoredOperatorTurns =
      new Map<string, string>();

    let operatorIndex = 0;

    for (
      const event of events
    ) {
      if (
        event?.type !==
        'INVESTIGATION'
      ) {
        continue;
      }

      const message =
        typeof event.message ===
        'string'
          ? event.message
          : '';

      if (
        !message.startsWith(
          'Operator:',
        )
      ) {
        continue;
      }

      const operatorText =
        message
          .slice(
            'Operator:'.length,
          )
          .trim();

      if (
        !operatorText
      ) {
        continue;
      }

      restoredOperatorTurns.set(
        `restored-${operatorIndex++}`,
        operatorText,
      );
    }

    operatorTurns.current =
      restoredOperatorTurns;

    lastAnalyzedIncidentText.current =
      buildContextFromMap(
        restoredOperatorTurns,
      );

    console.log(
      '[Phoenix] Restored operator context:',
      lastAnalyzedIncidentText.current,
    );
  }, [
    getStoredIncidentEvents,
  ]);

  /*
   * ============================================================
   * BUILD COMPLETE OPERATOR INCIDENT CONTEXT
   * ============================================================
   */

  const buildOperatorIncidentContext =
    useCallback(() => {
      return buildContextFromMap(
        operatorTurns.current,
      );
    }, []);

  /*
   * ============================================================
   * UPDATE EXISTING PHOENIX ANALYSIS EVENTS
   * ============================================================
   */

  const updatePhoenixAnalysisEvent =
    useCallback(
      (
        type:
          | 'EVIDENCE'
          | 'ANALYSIS'
          | 'DECISION',
        message: string,
      ) => {
        const events =
          getStoredIncidentEvents();

        for (
          let i =
            events.length - 1;
          i >= 0;
          i--
        ) {
          const event =
            events[i];

          if (
            event.type !==
            type
          ) {
            continue;
          }

          const phoenixPrefixes = [
            'Evidence detected:',
            'Category:',
            'Recommended action:',
          ];

          const isPhoenixEvent =
            phoenixPrefixes.some(
              (prefix) =>
                typeof event.message ===
                  'string' &&
                event.message.startsWith(
                  prefix,
                ),
            );

          if (
            !isPhoenixEvent
          ) {
            continue;
          }

          events[i] = {
            ...event,
            message,
            timestamp:
              new Date().toISOString(),
          };

          saveStoredIncidentEvents(
            events,
          );

          return;
        }

        addIncidentEvent(
          type,
          message,
        );
      },
      [
        getStoredIncidentEvents,
        saveStoredIncidentEvents,
      ],
    );

  /*
   * ============================================================
   * INCIDENT ANALYSIS
   * ============================================================
   */

  const runIncidentAnalysis =
    useCallback(
      (
        text: string,
        turnId?: string | number,
      ) => {
        try {
          const cleanText =
            text
              .replace(/\s+/g, ' ')
              .trim();

          if (
            !cleanText
          ) {
            return;
          }

          const incidentId =
            currentIncidentId.current;

          if (
            !incidentId
          ) {
            console.warn(
              '[Phoenix] No active incident. Analysis skipped.',
            );

            return;
          }

          const incidentContext =
            buildOperatorIncidentContext();

          if (
            !incidentContext
          ) {
            return;
          }

          if (
            incidentContext ===
            lastAnalyzedIncidentText.current
          ) {
            console.log(
              '[Phoenix] Incident context already analyzed:',
              incidentContext,
            );

            return;
          }

          lastAnalyzedIncidentText.current =
            incidentContext;

          console.log(
            '[Phoenix] Running Phoenix pipeline on complete incident context:',
            incidentContext,
          );

          const analysis =
            analyzeIncident(
              incidentContext,
            );

          const pipeline =
            runPhoenixAgentPipeline(
              incidentContext,
            );

          const category =
            pipeline.category ||
            analysis.category ||
            'INFRASTRUCTURE';

          const severity =
            pipeline.severity ||
            analysis.severity ||
            'MEDIUM';

          const confidence =
            pipeline.overallConfidence ||
            analysis.confidence ||
            0;

          const evidenceMessage =
            `Evidence detected: ${getEvidenceDescription(
              category,
              severity,
            )}`;

          const analysisMessage =
            `Category: ${category} | Severity: ${severity} | Confidence: ${confidence}% | ${getAnalysisSummary(
              category,
              severity,
            )}`;

          const recommendedAction =
            getRecommendedAction(
              category,
              severity,
            );

          updatePhoenixAnalysisEvent(
            'EVIDENCE',
            evidenceMessage,
          );

          updatePhoenixAnalysisEvent(
            'ANALYSIS',
            analysisMessage,
          );

          updatePhoenixAnalysisEvent(
            'DECISION',
            `Recommended action: ${recommendedAction}`,
          );

          /*
           * Save pipeline result for this incident.
           */

          localStorage.setItem(
            PIPELINE_KEY,
            JSON.stringify(
              pipeline,
            ),
          );

          console.log(
            '[Phoenix] Full incident analysis completed:',
            {
              incidentId,
              turnId,
              incidentContext,
              category,
              severity,
              confidence,
              evidenceStatus:
                pipeline.evidenceStatus,
              conflictStatus:
                pipeline.conflictStatus,
              consensus:
                pipeline.consensus,
              autonomy:
                pipeline.autonomy,
              decision:
                pipeline.decision,
            },
          );
        } catch (error) {
          console.error(
            '[Phoenix] Incident analysis failed:',
            error,
          );
        }
      },
      [
        buildOperatorIncidentContext,
        updatePhoenixAnalysisEvent,
      ],
    );

  /*
   * ============================================================
   * RTM TRANSCRIPTION LISTENER
   * ============================================================
   */

  useEffect(() => {
    if (
      !rtmClient ||
      !incident
    ) {
      return;
    }

    if (
      currentIncidentId.current !==
      incident.id
    ) {
      console.warn(
        '[Phoenix] RTM listener incident mismatch.',
      );

      return;
    }

    const client =
      rtmClient as any;

    const handleRtmMessage =
      (event: any) => {
        try {
          console.log(
            '[Phoenix] RTM message received:',
            event,
          );

          let message =
            event?.message;

          if (
            message instanceof
            Uint8Array
          ) {
            message =
              new TextDecoder().decode(
                message,
              );
          }

          if (
            typeof message !==
            'string'
          ) {
            if (
              message !== null &&
              message !==
                undefined
            ) {
              message =
                JSON.stringify(
                  message,
                );
            } else {
              return;
            }
          }

          const cleanMessage =
            message.trim();

          if (
            !cleanMessage
          ) {
            return;
          }

          if (
            cleanMessage.startsWith(
              '__agora',
            )
          ) {
            return;
          }

          let parsed: any =
            null;

          try {
            parsed =
              JSON.parse(
                cleanMessage,
              );
          } catch {
            return;
          }

          const objectType =
            parsed?.object;

          if (
            objectType !==
              'user.transcription' &&
            objectType !==
              'assistant.transcription'
          ) {
            return;
          }

          const text =
            typeof parsed?.text ===
            'string'
              ? parsed.text.trim()
              : '';

          if (
            !text
          ) {
            return;
          }

          const speaker =
            objectType ===
            'user.transcription'
              ? 'Operator'
              : 'Phoenix AI';

          const turnId =
            parsed?.turn_id;

          const turnKey =
            `${incident.id}-${speaker}-${String(
              turnId ?? 'unknown',
            )}`;

          const isFinal =
            objectType ===
            'user.transcription'
              ? parsed?.final === true
              : parsed?.turn_status ===
                1;

          const now =
            Date.now();

          const previous =
            transcriptionTurns.current.get(
              turnKey,
            );

          if (
            previous &&
            previous.text ===
              text &&
            previous.final ===
              isFinal
          ) {
            return;
          }

          if (
            previous &&
            previous.text.length >
              text.length &&
            !isFinal
          ) {
            return;
          }

          transcriptionTurns.current.set(
            turnKey,
            {
              speaker,
              text,
              final: isFinal,
              timestamp: now,
            },
          );

          /*
           * ------------------------------------------------------
           * Save operator context
           * ------------------------------------------------------
           */

          if (
            speaker ===
              'Operator' &&
            isFinal
          ) {
            const operatorKey =
              String(
                turnId ??
                  `time-${now}`,
              );

            operatorTurns.current.set(
              operatorKey,
              text,
            );

            console.log(
              '[Phoenix] Operator incident context updated:',
              buildOperatorIncidentContext(),
            );
          }

          /*
           * ------------------------------------------------------
           * Timeline
           * ------------------------------------------------------
           */

          if (
            !previous
          ) {
            addIncidentEvent(
              'INVESTIGATION',
              `${speaker}: ${text}`,
            );
          } else {
            const events =
              getStoredIncidentEvents();

            let updated =
              false;

            for (
              let i =
                events.length - 1;
              i >= 0;
              i--
            ) {
              const existingEvent =
                events[i];

              if (
                existingEvent.type !==
                'INVESTIGATION'
              ) {
                continue;
              }

              const prefix =
                `${speaker}:`;

              if (
                !existingEvent.message.startsWith(
                  prefix,
                )
              ) {
                continue;
              }

              const eventTime =
                new Date(
                  existingEvent.timestamp,
                ).getTime();

              if (
                now - eventTime >
                30000
              ) {
                continue;
              }

              events[i] = {
                ...existingEvent,
                message:
                  `${speaker}: ${text}`,
                timestamp:
                  new Date(
                    now,
                  ).toISOString(),
              };

              updated =
                true;

              break;
            }

            if (
              updated
            ) {
              saveStoredIncidentEvents(
                events,
              );
            }
          }

          /*
           * ------------------------------------------------------
           * Analyze only final operator statements
           * ------------------------------------------------------
           */

          if (
            speaker ===
              'Operator' &&
            isFinal
          ) {
            runIncidentAnalysis(
              text,
              turnId,
            );
          }

          /*
           * ------------------------------------------------------
           * IMPORTANT HISTORY FIX
           * ------------------------------------------------------
           *
           * Update this incident's permanent history after every
           * transcription event.
           */

          setTimeout(() => {
            updateCurrentConversationHistory();
          }, 50);
        } catch (error) {
          console.error(
            '[Phoenix] Failed to process RTM message:',
            error,
          );
        }
      };

    try {
      client.addEventListener(
        'message',
        handleRtmMessage,
      );

      console.log(
        '[Phoenix] RTM transcription listener attached',
      );
    } catch (error) {
      console.error(
        '[Phoenix] Failed to attach RTM listener:',
        error,
      );
    }

    return () => {
      try {
        client.removeEventListener(
          'message',
          handleRtmMessage,
        );

        console.log(
          '[Phoenix] RTM transcription listener removed',
        );
      } catch (error) {
        console.error(
          '[Phoenix] Failed to remove RTM listener:',
          error,
        );
      }
    };
  }, [
    rtmClient,
    incident,
    runIncidentAnalysis,
    buildOperatorIncidentContext,
    getStoredIncidentEvents,
    saveStoredIncidentEvents,
    updateCurrentConversationHistory,
  ]);

  /*
   * ============================================================
   * SAVE AGORA SESSION
   * ============================================================
   */

  const saveConversationSession =
    useCallback(
      (
        data: PersistedConversation,
      ) => {
        localStorage.setItem(
          CONVERSATION_STORAGE_KEY,
          JSON.stringify(data),
        );

        console.log(
          '[Phoenix] Conversation session persisted:',
          data,
        );

        /*
         * Immediately create/update the history record.
         */

        const currentIncidentStored =
          localStorage.getItem(
            ACTIVE_INCIDENT_KEY,
          );

        let currentIncident:
          | Incident
          | null =
          null;

        if (
          currentIncidentStored
        ) {
          try {
            currentIncident =
              JSON.parse(
                currentIncidentStored,
              ) as Incident;
          } catch {
            currentIncident =
              null;
          }
        }

        if (
          currentIncident &&
          currentIncident.id ===
            data.incidentId
        ) {
          const events =
            getStoredIncidentEvents();

          upsertConversationHistory({
            session:
              data,
            incident:
              currentIncident,
            events,
          });
        }
      },
      [
        getStoredIncidentEvents,
        upsertConversationHistory,
      ],
    );

  /*
   * ============================================================
   * GET STORED AGORA SESSION
   * ============================================================
   */

  const getStoredConversationSession =
    useCallback(
      (): PersistedConversation | null => {
        const stored =
          localStorage.getItem(
            CONVERSATION_STORAGE_KEY,
          );

        if (
          !stored
        ) {
          return null;
        }

        try {
          return JSON.parse(
            stored,
          ) as PersistedConversation;
        } catch {
          return null;
        }
      },
      [],
    );

  /*
   * ============================================================
   * BUILD PHOENIX RESUME MEMORY
   * ============================================================
   */

  const buildResumeConversationContext =
    useCallback(
      (
        currentIncident: Incident,
      ) => {
        const events =
          getStoredIncidentEvents();

        const lines: string[] = [];

        lines.push(
          `Incident ID: ${currentIncident.id}`,
          `Incident title: ${
            currentIncident.title ??
            'AI Incident Investigation'
          }`,
          `Incident status: ${
            currentIncident.status ??
            'ACTIVE'
          }`,
        );

        for (
          const event of events
        ) {
          if (
            event?.type !==
              'INVESTIGATION' ||
            typeof event?.message !==
              'string'
          ) {
            continue;
          }

          const message =
            event.message.trim();

          if (
            message.startsWith(
              'Operator:',
            ) ||
            message.startsWith(
              'Phoenix AI:',
            )
          ) {
            lines.push(
              message,
            );
          }
        }

        return lines
          .slice(-60)
          .join('\n')
          .slice(-12000);
      },
      [
        getStoredIncidentEvents,
      ],
    );

  /*
   * ============================================================
   * CONNECT TO EXISTING SESSION
   * ============================================================
   */

  const connectToExistingConversation =
    useCallback(
      async (
        session: PersistedConversation,
        currentIncident: Incident,
      ) => {
        const tokenResponse =
          await fetch(
            `/api/generate-agora-token?channel=${encodeURIComponent(
              session.channel,
            )}&uid=${encodeURIComponent(
              session.uid,
            )}`,
          );

        const tokenData =
          await readJsonResponse(
            tokenResponse,
          );

        if (
          !tokenResponse.ok
        ) {
          throw new Error(
            `Failed to restore Agora token: ${JSON.stringify(
              tokenData,
            )}`,
          );
        }

        const conversationContext =
          buildResumeConversationContext(
            currentIncident,
          );

        if (
          session.agentId
        ) {
          try {
            await fetch(
              '/api/stop-conversation',
              {
                method:
                  'POST',
                headers: {
                  'Content-Type':
                    'application/json',
                },
                body: JSON.stringify({
                  agent_id:
                    session.agentId,
                }),
              },
            );

            await new Promise(
              (resolve) =>
                setTimeout(
                  resolve,
                  1200,
                ),
            );
          } catch (
            stopError
          ) {
            console.warn(
              '[Phoenix] Previous agent could not be stopped before resume:',
              stopError,
            );
          }
        }

        const agentResponse =
          await fetch(
            '/api/invite-agent',
            {
              method:
                'POST',
              headers: {
                'Content-Type':
                  'application/json',
              },
              body: JSON.stringify({
                requester_id:
                  session.uid,
                channel_name:
                  session.channel,
                conversation_context:
                  conversationContext ||
                  undefined,
              }),
            },
          );

        const agentData =
          await readJsonResponse(
            agentResponse,
          );

        if (
          !agentResponse.ok
        ) {
          throw new Error(
            `Failed to resume Phoenix agent: ${JSON.stringify(
              agentData,
            )}`,
          );
        }

        const {
          default:
            AgoraRTM,
        } =
          await import(
            'agora-rtm'
          );

        const rtm: RTMClient =
          new AgoraRTM.RTM(
            process.env
              .NEXT_PUBLIC_AGORA_APP_ID!,
            session.uid,
          );

        await rtm.login({
          token:
            tokenData.token,
        });

        await rtm.subscribe(
          session.channel,
        );

        console.log(
          '[Phoenix] Reconnected to existing RTM conversation:',
          session.channel,
        );

        const restoredAgoraData =
          {
            ...tokenData,
            channel:
              session.channel,
            uid:
              session.uid,
            agentId:
              agentData?.agent_id,
          } as AgoraTokenData;

        const restoredContext =
          buildOperatorIncidentContext();

        if (
          restoredContext
        ) {
          lastAnalyzedIncidentText.current =
            restoredContext;
        }

        localStorage.setItem(
          ACTIVE_INCIDENT_KEY,
          JSON.stringify(
            currentIncident,
          ),
        );

        setIncident(
          currentIncident,
        );

        currentIncidentId.current =
          currentIncident.id;

        setRtmClient(
          rtm,
        );

        setAgoraData(
          restoredAgoraData,
        );

        saveConversationSession({
          ...session,
          agentId:
            agentData?.agent_id,
        });

        setAgentJoinError(
          false,
        );

        addIncidentEvent(
          'INVESTIGATION',
          'Phoenix AI conversation resumed from the previous incident session.',
        );

        updateCurrentConversationHistory();

        setShowConversation(
          true,
        );
      },
      [
        buildOperatorIncidentContext,
        buildResumeConversationContext,
        saveConversationSession,
        updateCurrentConversationHistory,
      ],
    );

  /*
   * ============================================================
   * START OR RESUME CONVERSATION
   * ============================================================
   */

  const handleStartConversation =
    async () => {
      setIsLoading(
        true,
      );

      setError(
        null,
      );

      setAgentJoinError(
        false,
      );

      try {
        /*
         * ======================================================
         * CHECK EXISTING ACTIVE INCIDENT
         * ======================================================
         */

        const storedIncident =
          localStorage.getItem(
            ACTIVE_INCIDENT_KEY,
          );

        let storedIncidentData:
          | Incident
          | null =
          null;

        if (
          storedIncident
        ) {
          try {
            storedIncidentData =
              JSON.parse(
                storedIncident,
              ) as Incident;
          } catch {
            storedIncidentData =
              null;
          }
        }

        /*
         * ======================================================
         * CHECK EXISTING SESSION
         * ======================================================
         */

        const existingSession =
          getStoredConversationSession();

        /*
         * ======================================================
         * RESUME ACTIVE INCIDENT
         * ======================================================
         */

        if (
          storedIncidentData &&
          storedIncidentData.status ===
            'ACTIVE' &&
          existingSession &&
          existingSession.incidentId ===
            storedIncidentData.id
        ) {
          console.log(
            '[Phoenix] Existing active incident found. Resuming conversation:',
            storedIncidentData.id,
          );

          transcriptionTurns.current.clear();

          const events =
            getStoredIncidentEvents();

          operatorTurns.current.clear();

          let restoredIndex = 0;

          for (
            const event of events
          ) {
            if (
              event?.type !==
              'INVESTIGATION'
            ) {
              continue;
            }

            const message =
              typeof event.message ===
              'string'
                ? event.message
                : '';

            if (
              !message.startsWith(
                'Operator:',
              )
            ) {
              continue;
            }

            const operatorText =
              message
                .slice(
                  'Operator:'.length,
                )
                .trim();

            if (
              !operatorText
            ) {
              continue;
            }

            operatorTurns.current.set(
              `resume-${restoredIndex++}`,
              operatorText,
            );
          }

          currentIncidentId.current =
            storedIncidentData.id;

          setIncident(
            storedIncidentData,
          );

          await connectToExistingConversation(
            existingSession,
            storedIncidentData,
          );

          console.log(
            '[Phoenix] Conversation successfully resumed.',
          );

          return;
        }

        /*
         * ======================================================
         * IMPORTANT HISTORY FIX
         * ======================================================
         *
         * Before creating a NEW incident, archive the previous
         * incident into phoenix-conversation-history.
         *
         * This MUST happen BEFORE clearIncidentEvents().
         */

        if (
          storedIncidentData
        ) {
          console.log(
            '[Phoenix] Archiving previous incident before creating a new conversation:',
            storedIncidentData.id,
          );

          archiveCurrentConversation(
            storedIncidentData,
          );
        }

        /*
         * ======================================================
         * IF PREVIOUS INCIDENT WAS RESOLVED
         * ======================================================
         */

        if (
          storedIncidentData &&
          storedIncidentData.status ===
            'RESOLVED'
        ) {
          console.log(
            '[Phoenix] Previous incident is RESOLVED. Creating a new incident.',
          );
        }

        /*
         * ======================================================
         * BRAND NEW INCIDENT
         * ======================================================
         */

        transcriptionTurns.current.clear();

        operatorTurns.current.clear();

        lastAnalyzedIncidentText.current =
          '';

        currentIncidentId.current =
          null;

        /*
         * Remove ONLY active state.
         *
         * Do NOT remove conversation history.
         */

        localStorage.removeItem(
          ACTIVE_INCIDENT_KEY,
        );

        localStorage.removeItem(
          CONVERSATION_STORAGE_KEY,
        );

        clearIncidentEvents();

        setChatHistory(
          [],
        );

        clearPhoenixPipelineResult();

        localStorage.removeItem(
          AGENT_STATES_KEY,
        );

        setShowConversation(
          false,
        );

        setAgoraData(
          null,
        );

        setRtmClient(
          null,
        );

        setIncident(
          null,
        );

        /*
         * ======================================================
         * CREATE BRAND NEW INCIDENT
         * ======================================================
         */

        const newIncident =
          createIncident(
            'AI Incident Investigation',
          );

        currentIncidentId.current =
          newIncident.id;

        setIncident(
          newIncident,
        );

        localStorage.setItem(
          ACTIVE_INCIDENT_KEY,
          JSON.stringify(
            newIncident,
          ),
        );

        /*
         * ======================================================
         * INITIAL EVENTS
         * ======================================================
         */

        addIncidentEvent(
          'DETECTED',
          'Phoenix incident investigation started',
        );

        addIncidentEvent(
          'AGENT_ACTIVE',
          'Observer agent activated',
        );

        /*
         * ======================================================
         * GENERATE AGORA TOKEN
         * ======================================================
         */

        const agoraResponse =
          await fetch(
            '/api/generate-agora-token',
          );

        const responseData =
          await readJsonResponse(
            agoraResponse,
          );

        if (
          !agoraResponse.ok
        ) {
          throw new Error(
            `Failed to generate Agora token: ${JSON.stringify(
              responseData,
            )}`,
          );
        }

        /*
         * ======================================================
         * START AGORA AGENT + RTM
         * ======================================================
         */

        const [
          agentData,
          rtm,
        ] =
          await Promise.all([
            /*
             * --------------------------------------------------
             * AGORA AI AGENT
             * --------------------------------------------------
             */

            fetch(
              '/api/invite-agent',
              {
                method:
                  'POST',
                headers: {
                  'Content-Type':
                    'application/json',
                },
                body: JSON.stringify({
                  requester_id:
                    responseData.uid,
                  channel_name:
                    responseData.channel,
                } as ClientStartRequest),
              },
            )
              .then(
                async (
                  res,
                ) => {
                  if (
                    !res.ok
                  ) {
                    const body =
                      await res.text();

                    console.error(
                      '[Phoenix] Agent API error:',
                      res.status,
                      body,
                    );

                    setAgentJoinError(
                      true,
                    );

                    return null;
                  }

                  return (await readJsonResponse(
                    res,
                  )) as AgentResponse;
                },
              )
              .catch(
                (
                  err,
                ) => {
                  console.error(
                    'Failed to start conversation with agent:',
                    err,
                  );

                  setAgentJoinError(
                    true,
                  );

                  return null;
                },
              ),

            /*
             * --------------------------------------------------
             * RTM LOGIN
             * --------------------------------------------------
             */

            (async () => {
              const {
                default:
                  AgoraRTM,
              } =
                await import(
                  'agora-rtm'
                );

              const rtm: RTMClient =
                new AgoraRTM.RTM(
                  process.env
                    .NEXT_PUBLIC_AGORA_APP_ID!,
                  responseData.uid,
                );

              await rtm.login({
                token:
                  responseData.token,
              });

              await rtm.subscribe(
                responseData.channel,
              );

              console.log(
                '[Phoenix] RTM connected:',
                responseData.channel,
              );

              return rtm;
            })(),
          ]);

        /*
         * ======================================================
         * SAFETY CHECK
         * ======================================================
         */

        if (
          currentIncidentId.current !==
          newIncident.id
        ) {
          throw new Error(
            'Incident changed while starting conversation.',
          );
        }

        /*
         * ======================================================
         * SAVE AGORA / RTM
         * ======================================================
         */

        setRtmClient(
          rtm,
        );

        setAgoraData({
          ...responseData,
          agentId:
            agentData?.agent_id,
        });

        /*
         * ======================================================
         * PERSIST SESSION
         * ======================================================
         */

        const persistedSession:
          PersistedConversation =
          {
            channel:
              responseData.channel,

            uid:
              String(
                responseData.uid,
              ),

            agentId:
              agentData?.agent_id,

            incidentId:
              newIncident.id,

            startedAt:
              newIncident.startedAt,
          };

        localStorage.setItem(
          CONVERSATION_STORAGE_KEY,
          JSON.stringify(
            persistedSession,
          ),
        );

        /*
         * ======================================================
         * CREATE INITIAL HISTORY RECORD
         * ======================================================
         *
         * This means the conversation appears in History
         * immediately, even before the first voice message.
         */

        upsertConversationHistory({
          session:
            persistedSession,

          incident:
            newIncident,

          events:
            getStoredIncidentEvents(),
        });

        /*
         * ======================================================
         * MORE STARTUP EVENTS
         * ======================================================
         */

        addIncidentEvent(
          'INVESTIGATION',
          'Phoenix AI agent started investigating the incident',
        );

        addIncidentEvent(
          'VERIFICATION',
          'Evidence verification engine initialized',
        );

        /*
         * Update history again after startup events.
         */

        setTimeout(() => {
          updateCurrentConversationHistory();
        }, 50);

        /*
         * ======================================================
         * SHOW CONVERSATION
         * ======================================================
         */

        setShowConversation(
          true,
        );
      } catch (
        err
      ) {
        console.error(
          'Error starting/resuming conversation:',
          err,
        );

        const activeIncident =
          localStorage.getItem(
            ACTIVE_INCIDENT_KEY,
          );

        if (
          !activeIncident
        ) {
          clearIncidentEvents();

          clearPhoenixPipelineResult();
        }

        transcriptionTurns.current.clear();

        operatorTurns.current.clear();

        lastAnalyzedIncidentText.current =
          '';

        currentIncidentId.current =
          null;

        setIncident(
          null,
        );

        setAgoraData(
          null,
        );

        setRtmClient(
          null,
        );

        setShowConversation(
          false,
        );

        setError(
          'Failed to start or resume conversation. Please try again.',
        );
      } finally {
        setIsLoading(
          false,
        );
      }
    };

  /*
   * ============================================================
   * TOKEN RENEWAL
   * ============================================================
   */

  const handleTokenWillExpire =
    useCallback(
      async (
        uid: string,
      ): Promise<AgoraRenewalTokens> => {
        try {
          const channel =
            agoraData?.channel;

          if (
            !channel
          ) {
            throw new Error(
              'Missing channel for token renewal',
            );
          }

          const [
            rtcResponse,
            rtmResponse,
          ] =
            await Promise.all([
              fetch(
                `/api/generate-agora-token?channel=${channel}&uid=${uid}`,
              ),

              fetch(
                `/api/generate-agora-token?channel=${channel}&uid=${agoraData.uid}`,
              ),
            ]);

          const [
            rtcData,
            rtmData,
          ] =
            await Promise.all([
              readJsonResponse(
                rtcResponse,
              ),

              readJsonResponse(
                rtmResponse,
              ),
            ]);

          if (
            !rtcResponse.ok ||
            !rtmResponse.ok
          ) {
            throw new Error(
              'Failed to generate renewal tokens',
            );
          }

          return {
            rtcToken:
              rtcData.token,

            rtmToken:
              rtmData.token,
          };
        } catch (
          error
        ) {
          console.error(
            'Error renewing token:',
            error,
          );

          throw error;
        }
      },
      [
        agoraData,
      ],
    );

  /*
   * ============================================================
   * END CONVERSATION
   * ============================================================
   */

  const handleEndConversation =
    useCallback(
      () => {
        const currentAgentId =
          agoraData?.agentId;

        const currentRtmClient =
          rtmClient;

        const currentIncident =
          incident;

        console.log(
          '[Phoenix] Ending conversation explicitly...',
        );

        /*
         * --------------------------------------------------------
         * FIRST: archive the conversation with its CURRENT state
         * --------------------------------------------------------
         *
         * We do this before removing the active session.
         */

        if (
          currentIncident
        ) {
          const resolvedIncident:
            Incident = {
              ...currentIncident,
              status:
                'RESOLVED',
            };

          addIncidentEvent(
            'DECISION',
            'Phoenix AI voice investigation session ended',
          );

          /*
           * Store resolved incident first.
           */

          localStorage.setItem(
            ACTIVE_INCIDENT_KEY,
            JSON.stringify(
              resolvedIncident,
            ),
          );

          /*
           * Update React state.
           */

          setIncident(
            resolvedIncident,
          );

          /*
           * Save the FINAL resolved version into history.
           *
           * We manually construct it here because the React
           * state update above is asynchronous.
           */

          const sessionStored =
            localStorage.getItem(
              CONVERSATION_STORAGE_KEY,
            );

          if (
            sessionStored
          ) {
            try {
              const session =
                JSON.parse(
                  sessionStored,
                ) as PersistedConversation;

              const events =
                getStoredIncidentEvents();

              let pipeline:
                | unknown
                | undefined;

              const pipelineStored =
                localStorage.getItem(
                  PIPELINE_KEY,
                );

              if (
                pipelineStored
              ) {
                try {
                  pipeline =
                    JSON.parse(
                      pipelineStored,
                    );
                } catch {
                  pipeline =
                    undefined;
                }
              }

              let agentStates:
                | unknown
                | undefined;

              const agentStatesStored =
                localStorage.getItem(
                  AGENT_STATES_KEY,
                );

              if (
                agentStatesStored
              ) {
                try {
                  agentStates =
                    JSON.parse(
                      agentStatesStored,
                    );
                } catch {
                  agentStates =
                    undefined;
                }
              }

              upsertConversationHistory({
                session,
                incident:
                  resolvedIncident,
                events,
                pipeline,
                agentStates,
              });
            } catch (
              archiveError
            ) {
              console.error(
                '[Phoenix] Failed to archive final conversation:',
                archiveError,
              );
            }
          }

          console.log(
            '[Phoenix] Incident archived as RESOLVED:',
            resolvedIncident.id,
          );
        }

        /*
         * --------------------------------------------------------
         * Explicit end means session is no longer resumable.
         * --------------------------------------------------------
         */

        localStorage.removeItem(
          CONVERSATION_STORAGE_KEY,
        );

        /*
         * DO NOT CLEAR:
         *
         * phoenix-conversation-history
         * phoenix-pipeline-result
         */

        transcriptionTurns.current.clear();

        operatorTurns.current.clear();

        lastAnalyzedIncidentText.current =
          '';

        /*
         * --------------------------------------------------------
         * Close conversation UI
         * --------------------------------------------------------
         */

        setShowConversation(
          false,
        );

        setAgoraData(
          null,
        );

        setRtmClient(
          null,
        );

        setAgentJoinError(
          false,
        );

        setError(
          null,
        );

        /*
         * --------------------------------------------------------
         * Logout RTM
         * --------------------------------------------------------
         */

        if (
          currentRtmClient
        ) {
          currentRtmClient
            .logout()
            .then(
              () => {
                console.log(
                  '[Phoenix] RTM disconnected.',
                );
              },
            )
            .catch(
              (
                error,
              ) => {
                console.error(
                  '[Phoenix] RTM logout error:',
                  error,
                );
              },
            );
        }

        /*
         * --------------------------------------------------------
         * Stop Agora agent
         * --------------------------------------------------------
         */

        if (
          currentAgentId
        ) {
          fetch(
            '/api/stop-conversation',
            {
              method:
                'POST',

              headers: {
                'Content-Type':
                  'application/json',
              },

              body: JSON.stringify({
                agent_id:
                  currentAgentId,
              }),
            },
          )
            .then(
              async (
                response,
              ) => {
                if (
                  !response.ok
                ) {
                  const text =
                    await response.text();

                  console.error(
                    'Phoenix: failed to stop agent:',
                    text,
                  );

                  return;
                }

                console.log(
                  'Phoenix: AI agent stopped successfully.',
                );
              },
            )
            .catch(
              (
                error,
              ) => {
                console.error(
                  'Phoenix: error stopping agent:',
                  error,
                );
              },
            );
        }
      },
      [
        agoraData,
        rtmClient,
        incident,
        upsertConversationHistory,
        getStoredIncidentEvents,
      ],
    );

  /*
   * ============================================================
   * UI
   * ============================================================
   */

  return (
    <div className="relative flex h-dvh min-h-screen flex-col overflow-hidden bg-background text-foreground">

      <div
        className={`flex min-h-0 flex-1 flex-col ${
          showConversation
            ? 'items-stretch justify-start'
            : 'items-center justify-center'
        }`}
      >
        <div
          className={`z-10 flex min-h-0 flex-1 flex-col ${
            showConversation
              ? 'h-full w-full max-w-none items-stretch gap-0 px-0 text-left'
              : 'w-full max-w-none items-center justify-center px-4 text-center'
          }`}
        >
          {!showConversation ? (
            <QuickstartPreCallCard
              isLoading={
                isLoading
              }
              error={
                error
              }
              onStartConversation={
                handleStartConversation
              }
            />
          ) : agoraData &&
            rtmClient ? (
            <div className="flex h-full min-h-0 w-full overflow-hidden bg-background">
              {historyOpen && (
                <aside className="hidden h-full w-[380px] shrink-0 flex-col border-r border-white/10 bg-[#090d16] lg:flex">
                  <div className="border-b border-white/10 px-5 py-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-400">
                          Phoenix Protocol
                        </p>
                        <h2 className="mt-1 text-lg font-semibold text-white">
                          Conversation History
                        </h2>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setHistoryOpen(false)
                        }
                        className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-white"
                      >
                        Hide
                      </button>
                    </div>

                    <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-zinc-500">
                          Incident
                        </span>

                        <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                          {incident?.status ??
                            'ACTIVE'}
                        </span>
                      </div>

                      <p className="mt-1 break-all text-sm font-medium text-zinc-200">
                        {incident?.id ??
                          'No incident'}
                      </p>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                    {chatHistory.length ===
                    0 ? (
                      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-5 text-center">
                        <p className="text-sm font-medium text-zinc-300">
                          No conversation yet
                        </p>

                        <p className="mt-1 text-xs leading-5 text-zinc-500">
                          Operator and Phoenix AI messages will appear here automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {chatHistory.map(
                          (
                            message,
                          ) => (
                            <div
                              key={
                                message.id
                              }
                              className={`flex ${
                                message.speaker ===
                                'Operator'
                                  ? 'justify-end'
                                  : 'justify-start'
                              }`}
                            >
                              <div
                                className={`max-w-[90%] rounded-2xl px-4 py-3 ${
                                  message.speaker ===
                                  'Operator'
                                    ? 'rounded-br-md bg-emerald-500/15 ring-1 ring-emerald-500/20'
                                    : 'rounded-bl-md bg-white/[0.06] ring-1 ring-white/10'
                                }`}
                              >
                                <div className="mb-1.5 flex items-center gap-2">
                                  <span
                                    className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
                                      message.speaker ===
                                      'Operator'
                                        ? 'text-emerald-300'
                                        : 'text-cyan-300'
                                    }`}
                                  >
                                    {
                                      message.speaker
                                    }
                                  </span>

                                  <span className="text-[10px] text-zinc-600">
                                    {formatChatTime(
                                      message.timestamp,
                                    )}
                                  </span>
                                </div>

                                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-zinc-200">
                                  {
                                    message.text
                                  }
                                </p>
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-white/10 px-4 py-3">
                    <p className="text-center text-[11px] text-zinc-600">
                      Previous messages are restored from the incident timeline.
                    </p>
                  </div>
                </aside>
              )}

              <main className="relative flex min-w-0 flex-1 flex-col">
                {!historyOpen && (
                  <button
                    type="button"
                    onClick={() =>
                      setHistoryOpen(true)
                    }
                    className="absolute left-4 top-4 z-50 hidden rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs font-medium text-zinc-200 backdrop-blur transition hover:bg-black/80 lg:block"
                  >
                    Show History
                  </button>
                )}

                <div className="border-b border-white/10 bg-[#090d16] px-4 py-3 lg:hidden">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-400">
                        Active Incident
                      </p>

                      <p className="truncate text-xs text-zinc-300">
                        {incident?.id}
                      </p>
                    </div>

                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] text-zinc-400">
                      History:{' '}
                      {
                        chatHistory.length
                      }
                    </span>
                  </div>
                </div>

                {agentJoinError && (
                  <div className="m-3 max-w-sm rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                    Failed to connect with AI agent. The conversation may not work as expected.
                  </div>
                )}

                <div className="min-h-0 flex-1">
                  <Suspense
                    fallback={
                      <LoadingSkeleton />
                    }
                  >
                    <ErrorBoundary>
                      <AgoraProvider>
                        <ConversationComponent
                          agoraData={
                            agoraData
                          }
                          rtmClient={
                            rtmClient
                          }
                          onTokenWillExpire={
                            handleTokenWillExpire
                          }
                          onEndConversation={
                            handleEndConversation
                          }
                        />
                      </AgoraProvider>
                    </ErrorBoundary>
                  </Suspense>
                </div>
              </main>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Failed to load conversation
              data.
            </p>
          )}
        </div>
      </div>

      <footer className="fixed bottom-0 right-0 z-40 py-4 pr-4 md:py-6 md:pr-6">
        <div className="flex items-center justify-end gap-2 text-muted-foreground">
          <span className="text-xs font-medium tracking-wide uppercase">
            Powered by
          </span>

          <a
            href="https://agora.io/en/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
            aria-label="Visit Agora's website"
          >
            <Image
              src="/agora-logo-rgb-blue.svg"
              alt="Agora"
              width={86}
              height={24}
              priority
              className="h-6 w-auto hover:opacity-80 transition-opacity translate-y-1"
            />

            <span className="sr-only">
              Agora
            </span>
          </a>
        </div>
      </footer>
    </div>
  );
}

/*
 * ==============================================================
 * FORMAT CHAT TIME
 * ==============================================================
 */

function formatChatTime(
  timestamp: string,
) {
  const date = new Date(
    timestamp,
  );

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return '';
  }

  return date.toLocaleTimeString(
    [],
    {
      hour: '2-digit',
      minute: '2-digit',
    },
  );
}

/*
 * ==============================================================
 * PHOENIX ANALYSIS HELPERS
 * ==============================================================
 */

function getEvidenceDescription(
  category: string,
  severity: string,
) {
  if (
    category ===
    'INFRASTRUCTURE'
  ) {
    if (
      severity ===
      'CRITICAL'
    ) {
      return 'Critical infrastructure health indicators were detected.';
    }

    if (
      severity ===
      'HIGH'
    ) {
      return 'Strong infrastructure health indicators were detected.';
    }

    return 'Infrastructure health indicators were detected in the incident report.';
  }

  if (
    category ===
    'DATABASE'
  ) {
    return 'Database-related indicators were detected in the incident report.';
  }

  if (
    category ===
    'SECURITY'
  ) {
    return 'Security-related indicators were detected in the incident report.';
  }

  if (
    category ===
    'NETWORK'
  ) {
    return 'Network-related indicators were detected in the incident report.';
  }

  if (
    category ===
    'APPLICATION'
  ) {
    return 'Application-related indicators were detected in the incident report.';
  }

  return 'Incident evidence was detected.';
}

/*
 * ==============================================================
 * ANALYSIS SUMMARY
 * ==============================================================
 */

function getAnalysisSummary(
  category: string,
  severity: string,
) {
  if (
    category ===
    'INFRASTRUCTURE'
  ) {
    if (
      severity ===
      'CRITICAL'
    ) {
      return 'Critical infrastructure incident detected.';
    }

    if (
      severity ===
      'HIGH'
    ) {
      return 'High-severity infrastructure incident detected.';
    }

    if (
      severity ===
      'MEDIUM'
    ) {
      return 'Infrastructure performance issue detected.';
    }

    return 'Infrastructure incident detected.';
  }

  if (
    category ===
    'DATABASE'
  ) {
    return 'Database-related incident detected.';
  }

  if (
    category ===
    'SECURITY'
  ) {
    return 'Security incident detected.';
  }

  if (
    category ===
    'NETWORK'
  ) {
    return 'Network incident detected.';
  }

  if (
    category ===
    'APPLICATION'
  ) {
    return 'Application incident detected.';
  }

  return 'Incident detected.';
}

/*
 * ==============================================================
 * RECOMMENDED ACTION
 * ==============================================================
 */

function getRecommendedAction(
  category: string,
  severity: string,
) {
  if (
    severity ===
    'CRITICAL'
  ) {
    return 'Immediately investigate the affected system and initiate the appropriate incident response procedure.';
  }

  if (
    severity ===
    'HIGH'
  ) {
    if (
      category ===
      'SECURITY'
    ) {
      return 'Investigate the security event, verify affected systems, and contain the threat safely.';
    }

    if (
      category ===
      'DATABASE'
    ) {
      return 'Investigate database health, identify the failing workload, and stabilize the database safely.';
    }

    if (
      category ===
      'NETWORK'
    ) {
      return 'Investigate network health, identify the failing path, and stabilize connectivity safely.';
    }

    if (
      category ===
      'APPLICATION'
    ) {
      return 'Investigate application health, inspect errors, and stabilize the affected service safely.';
    }

    return 'Investigate infrastructure health, identify the resource pressure, and stabilize the affected system safely.';
  }

  if (
    severity ===
    'MEDIUM'
  ) {
    return 'Investigate the affected system and monitor the incident before taking further action.';
  }

  return 'Continue monitoring the system and collect additional evidence.';
}

/*
 * ==============================================================
 * BUILD CONTEXT FROM MAP
 * ==============================================================
 */

function buildContextFromMap(
  turns: Map<string, string>,
) {
  const statements =
    Array.from(
      turns.values(),
    );

  const uniqueStatements =
    statements.filter(
      (
        statement,
        index,
        array,
      ) =>
        array.indexOf(
          statement,
        ) === index,
    );

  return uniqueStatements
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

