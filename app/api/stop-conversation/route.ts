import { NextResponse } from 'next/server';
import { AgoraClient, Area } from 'agora-agents';
import { StopConversationRequest } from '@/types/conversation';

function isAgentAlreadyStoppingOrStopped(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const maybeErr = error as {
    statusCode?: number;
    body?: {
      detail?: string;
      reason?: string;
    };
    message?: string;
  };

  const statusCode = maybeErr.statusCode;

  const reason =
    maybeErr.body?.reason?.toLowerCase() ?? '';

  const detail =
    maybeErr.body?.detail?.toLowerCase() ??
    maybeErr.message?.toLowerCase() ??
    '';

  if (statusCode === 404) {
    return true;
  }

  if (
    reason === 'invalidrequest' &&
    detail.includes('already in the process of shutting down')
  ) {
    return true;
  }

  if (
    detail.includes('already stopped') ||
    detail.includes('already stopping') ||
    detail.includes('not found')
  ) {
    return true;
  }

  return false;
}

function getErrorDetails(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  if (typeof error === 'object' && error !== null) {
    return error;
  }

  return {
    message: String(error),
  };
}

export async function POST(request: Request) {
  try {
    const body: StopConversationRequest = await request.json();

    const { agent_id } = body;

    if (!agent_id) {
      return NextResponse.json(
        {
          error: 'agent_id is required',
        },
        {
          status: 400,
        },
      );
    }

    const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID;
    const appCertificate =
      process.env.NEXT_AGORA_APP_CERTIFICATE;

    if (!appId || !appCertificate) {
      console.error(
        'Phoenix: missing Agora environment variables',
      );

      return NextResponse.json(
        {
          error:
            'Missing Agora configuration. Set NEXT_PUBLIC_AGORA_APP_ID and NEXT_AGORA_APP_CERTIFICATE.',
        },
        {
          status: 500,
        },
      );
    }

    console.log(
      `Phoenix: stopping Agora agent ${agent_id}`,
    );

    const client = new AgoraClient({
      area: Area.AP,
      appId,
      appCertificate,
    });

    try {
      await client.stopAgent(agent_id);

      console.log(
        `Phoenix: Agora agent ${agent_id} stopped successfully`,
      );

      return NextResponse.json({
        success: true,
        state: 'stopped',
      });
    } catch (error) {
      console.error(
        `Phoenix: Agora stopAgent failed for ${agent_id}:`,
        getErrorDetails(error),
      );

      if (isAgentAlreadyStoppingOrStopped(error)) {
        console.log(
          `Phoenix: agent ${agent_id} is already stopping or stopped`,
        );

        return NextResponse.json({
          success: true,
          state: 'already-stopping',
        });
      }

      throw error;
    }
  } catch (error) {
    console.error(
      'Phoenix: Error stopping conversation:',
      getErrorDetails(error),
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to stop conversation',
      },
      {
        status: 500,
      },
    );
  }
}