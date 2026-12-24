// ElevenLabs Text-to-Speech Service
// PR-155: calls go through the `vendor-proxy` edge function, which holds the
// key server-side. The browser never sees an ElevenLabs key.

import { callVendor } from './vendorProxy';

export interface ElevenLabsVoice {
  voice_id: string;
  name: string;
  [field: string]: unknown;
}

export const generateSpeech = async (text: string, voiceId: string = '21m00Tcm4TlvDq8ikWAM') => {
  try {
    const audio = await callVendor<Blob>('elevenlabs.tts', { text, voice_id: voiceId });
    if (!(audio instanceof Blob)) throw new Error('ElevenLabs API Error: no audio returned');
    return URL.createObjectURL(audio);
  } catch (error) {
    console.error("ElevenLabs Error:", error);
    throw error;
  }
};

export const getVoices = async (): Promise<ElevenLabsVoice[]> => {
  try {
    const data = await callVendor<{ voices?: ElevenLabsVoice[] }>('elevenlabs.voices');
    return data?.voices ?? [];
  } catch (e) {
    console.error(e);
    return [];
  }
};
