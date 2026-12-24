// AssemblyAI Service
// PR-155: every call goes through the `vendor-proxy` edge function, which
// holds the key server-side. The browser never sees an AssemblyAI key.

import { callVendor } from './vendorProxy';

interface AssemblyTranscript {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'error';
  error?: string;
  [field: string]: unknown;
}

// Upload audio through the proxy; returns AssemblyAI's private upload URL.
const uploadAudio = async (audioFile: File | Blob): Promise<string> => {
  const data = await callVendor<{ upload_url?: string }>('assemblyai.upload', audioFile);
  if (!data?.upload_url) throw new Error('Upload failed');
  return data.upload_url;
};

export const startTranscript = async (
  audioFile: File | Blob,
  options: Record<string, unknown>,
): Promise<string> => {
  const audioUrl = await uploadAudio(audioFile);
  const request = await callVendor<AssemblyTranscript>('assemblyai.transcript', {
    audio_url: audioUrl,
    options,
  });
  if (!request?.id) throw new Error('Transcription request failed');
  return request.id;
};

export const getTranscript = (transcriptId: string): Promise<AssemblyTranscript> =>
  callVendor<AssemblyTranscript>('assemblyai.poll', { id: transcriptId });

// Poll for transcription completion
export const pollTranscript = async (
  transcriptId: string,
  { intervalMs = 5000, maxAttempts = 60 }: { intervalMs?: number; maxAttempts?: number } = {},
): Promise<AssemblyTranscript> => {
  for (let i = 0; i < maxAttempts; i++) {
    const transcript = await getTranscript(transcriptId);

    if (transcript.status === 'completed') {
      return transcript;
    } else if (transcript.status === 'error') {
      throw new Error(transcript.error || 'Transcription failed');
    }

    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }

  throw new Error('Transcription timed out');
};

export const transcribeAudio = async (audioFile: File) => {
  try {
    const id = await startTranscript(audioFile, {
      speaker_labels: true,
      sentiment_analysis: true,
    });
    return await pollTranscript(id);
  } catch (error) {
    console.error("AssemblyAI Transcription Error:", error);
    throw error;
  }
};

export const generateMeetingInsights = async (transcriptId: string, prompt: string) => {
  try {
    const data = await callVendor<{ response?: string }>('assemblyai.lemur', {
      transcript_ids: [transcriptId],
      prompt,
      final_model: 'anthropic/claude-3-5-sonnet',
    });
    return data?.response;
  } catch (error) {
    console.error("AssemblyAI LeMUR Error:", error);
    throw error;
  }
};

/** Short-lived token for the AssemblyAI realtime websocket, minted server-side. */
export const getRealtimeToken = async (expiresIn = 3600): Promise<string> => {
  const data = await callVendor<{ token?: string }>('assemblyai.realtime_token', { expires_in: expiresIn });
  if (!data?.token) throw new Error('Could not start AssemblyAI realtime session');
  return data.token;
};
