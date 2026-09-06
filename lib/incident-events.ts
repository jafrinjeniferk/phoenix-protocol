export type IncidentEventType =
  | 'DETECTED'
  | 'AGENT_ACTIVE'
  | 'EVIDENCE'
  | 'INVESTIGATION'
  | 'VERIFICATION'
  | 'ANALYSIS'
  | 'DECISION';

export type IncidentEvent = {
  id: string;
  type: IncidentEventType;
  message: string;
  timestamp: string;
};

const STORAGE_KEY = 'phoenix-incident-events';

function createEvent(
  type: IncidentEventType,
  message: string,
): IncidentEvent {
  return {
    id: `EVENT-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 8)}`,

    type,

    message,

    timestamp: new Date().toISOString(),
  };
}

function saveEvents(events: IncidentEvent[]) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(events),
  );

  window.dispatchEvent(
    new CustomEvent('phoenix-incident-event'),
  );
}

export function getIncidentEvents(): IncidentEvent[] {
  if (typeof window === 'undefined') {
    return [];
  }

  const stored =
    localStorage.getItem(STORAGE_KEY);

  if (!stored) {
    return [];
  }

  try {
    return JSON.parse(
      stored,
    ) as IncidentEvent[];
  } catch {
    return [];
  }
}

export function addIncidentEvent(
  type: IncidentEventType,
  message: string,
) {
  if (typeof window === 'undefined') {
    return;
  }

  const cleanMessage =
    message.trim();

  if (!cleanMessage) {
    return;
  }

  const events =
    getIncidentEvents();

  const event =
    createEvent(
      type,
      cleanMessage,
    );

  events.push(event);

  saveEvents(events);
}

/**
 * Adds conversation transcripts intelligently.
 *
 * Agora can send the same spoken sentence as multiple
 * progressively longer transcript chunks.
 */
export function addOrUpdateConversationEvent(
  speaker:
    | 'Operator'
    | 'Phoenix AI',
  message: string,
) {
  if (typeof window === 'undefined') {
    return;
  }

  const cleanMessage =
    message
      .replace(/\s+/g, ' ')
      .trim();

  if (!cleanMessage) {
    return;
  }

  const prefix =
    `${speaker}:`;

  const fullMessage =
    `${prefix} ${cleanMessage}`;

  const events =
    getIncidentEvents();

  /*
   * STEP 1
   * Exact duplicate check
   */
  const exactDuplicate =
    events.some(
      (event) =>
        event.type ===
          'INVESTIGATION' &&
        event.message ===
          fullMessage,
    );

  if (exactDuplicate) {
    return;
  }

  /*
   * STEP 2
   * Find recent conversation events
   * from the same speaker.
   */
  const now =
    Date.now();

  let candidateIndex =
    -1;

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
      'INVESTIGATION'
    ) {
      continue;
    }

    const eventTime =
      new Date(
        event.timestamp,
      ).getTime();

    const age =
      now - eventTime;

    /*
     * Ignore very old conversation events.
     */
    if (age > 15000) {
      break;
    }

    /*
     * Only compare messages from
     * the same speaker.
     */
    if (
      event.message.startsWith(
        prefix,
      )
    ) {
      candidateIndex = i;
      break;
    }
  }

  /*
   * STEP 3
   * No recent event from this speaker.
   */
  if (
    candidateIndex ===
    -1
  ) {
    events.push(
      createEvent(
        'INVESTIGATION',
        fullMessage,
      ),
    );

    saveEvents(events);

    return;
  }

  const previousEvent =
    events[candidateIndex];

  const previousText =
    previousEvent.message
      .slice(
        prefix.length,
      )
      .trim();

  /*
   * STEP 4
   * Exact same text.
   */
  if (
    previousText ===
    cleanMessage
  ) {
    return;
  }

  /*
   * STEP 5
   * New message is a longer version.
   */
  if (
    cleanMessage.startsWith(
      previousText,
    )
  ) {
    events[
      candidateIndex
    ] = {
      ...previousEvent,

      message:
        fullMessage,

      timestamp:
        new Date().toISOString(),
    };

    saveEvents(events);

    return;
  }

  /*
   * STEP 6
   * Previous message is already
   * the longer version.
   */
  if (
    previousText.startsWith(
      cleanMessage,
    )
  ) {
    return;
  }

  /*
   * STEP 7
   * Partial overlap.
   */
  const normalizedPrevious =
    previousText
      .toLowerCase()
      .replace(
        /[.,!?;:]/g,
        '',
      );

  const normalizedCurrent =
    cleanMessage
      .toLowerCase()
      .replace(
        /[.,!?;:]/g,
        '',
      );

  if (
    normalizedCurrent.includes(
      normalizedPrevious,
    ) &&
    normalizedCurrent.length >
      normalizedPrevious.length
  ) {
    events[
      candidateIndex
    ] = {
      ...previousEvent,

      message:
        fullMessage,

      timestamp:
        new Date().toISOString(),
    };

    saveEvents(events);

    return;
  }

  /*
   * STEP 8
   * Completely different message.
   */
  events.push(
    createEvent(
      'INVESTIGATION',
      fullMessage,
    ),
  );

  saveEvents(events);
}

export function clearIncidentEvents() {
  if (typeof window === 'undefined') {
    return;
  }

  localStorage.removeItem(
    STORAGE_KEY,
  );

  window.dispatchEvent(
    new CustomEvent(
      'phoenix-incident-event',
    ),
  );
}