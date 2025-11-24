/**
 * Converts a Float32Array (Web Audio API default) to a generic Blob
 * formatted as 16-bit PCM for Gemini.
 */
export function pcmToGeminiBlob(data: Float32Array, sampleRate: number): { blob: Blob; mimeType: string } {
  // Gemini Live API expects 16kHz raw PCM mostly, but we can send what we have if we label it.
  // Ideally, we downsample to 16kHz for bandwidth efficiency.
  
  // Simple downsampling to 16kHz if input is 44.1 or 48kHz is complex in pure JS without artifacts.
  // For this demo, we will rely on the AudioContext setup in App.tsx to try and capture at 16kHz directly,
  // or just send the native rate if the browser forces it, but label it correctly.
  
  const l = data.length;
  const int16 = new Int16Array(l);
  for (let i = 0; i < l; i++) {
    // Clamp values between -1 and 1
    const s = Math.max(-1, Math.min(1, data[i]));
    // Convert to 16-bit integer
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  
  // We assume the context is set to 16000 via getUserMedia constraints or AudioContext options.
  // If not, the model might sound fast/slow or distorted.
  return {
    blob: new Blob([int16.buffer], { type: 'application/octet-stream' }), 
    mimeType: `audio/pcm;rate=${sampleRate}`,
  };
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function decodeAudioData(
  data: ArrayBuffer,
  ctx: AudioContext
): Promise<AudioBuffer> {
    // Gemini sends raw PCM 24kHz mono usually.
    // We need to construct an AudioBuffer from raw PCM data manually because decodeAudioData expects headers (wav/mp3).
    
    const pcmData = new Int16Array(data);
    const float32Data = new Float32Array(pcmData.length);
    
    for (let i = 0; i < pcmData.length; i++) {
        float32Data[i] = pcmData[i] / 32768.0;
    }

    // Gemini Output is typically 24000Hz.
    const buffer = ctx.createBuffer(1, float32Data.length, 24000);
    buffer.getChannelData(0).set(float32Data);
    return buffer;
}