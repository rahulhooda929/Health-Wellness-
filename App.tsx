import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
    GoogleGenAI, 
    LiveServerMessage, 
    Modality, 
    FunctionDeclaration, 
    Type 
} from '@google/genai';
import { 
    ConnectionState, 
    WellnessEntry 
} from './types';
import { 
    getHistory, 
    saveEntry, 
    downloadJsonLog 
} from './services/storageService';
import { 
    pcmToGeminiBlob, 
    base64ToArrayBuffer, 
    decodeAudioData 
} from './utils/audioUtils';
import Visualizer from './components/Visualizer';
import HistoryList from './components/HistoryList';

// --- Configuration ---
const MODEL_NAME = 'gemini-2.5-flash-native-audio-preview-09-2025';

// Define the Tool for persistence
const saveCheckInTool: FunctionDeclaration = {
  name: "saveCheckIn",
  description: "Saves the daily wellness check-in data after the user confirms the recap. Use this to persist mood, energy, and goals.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      mood: { type: Type.STRING, description: "The user's self-reported mood." },
      energyLevel: { type: Type.STRING, description: "The user's energy level (e.g., High, Low, Tired)." },
      goals: { type: Type.ARRAY, items: { type: Type.STRING }, description: "List of objectives for the day." },
      summary: { type: Type.STRING, description: "A one-sentence cheerful summary of the check-in." }
    },
    required: ["mood", "energyLevel", "goals", "summary"]
  }
};

const App: React.FC = () => {
  // --- State ---
  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.DISCONNECTED);
  const [history, setHistory] = useState<WellnessEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Visualizer States
  const [isSpeaking, setIsSpeaking] = useState(false); // AI is generating audio
  const [isListening, setIsListening] = useState(false); // Mic is active (simplified)

  // --- Refs for Audio & API ---
  const sessionRef = useRef<any>(null); // To store the LiveSession
  const inputContextRef = useRef<AudioContext | null>(null);
  const outputContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const audioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  
  // Load history on mount
  useEffect(() => {
    setHistory(getHistory());
  }, []);

  // --- Cleanup Helper ---
  const cleanupAudio = useCallback(() => {
    // Stop microphone stream
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    // Disconnect processor
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    // Close Input Context
    if (inputContextRef.current) {
      inputContextRef.current.close();
      inputContextRef.current = null;
    }
    // Stop all playing audio sources
    audioSourcesRef.current.forEach(source => {
      try { source.stop(); } catch(e) {}
    });
    audioSourcesRef.current.clear();

    // Close Output Context
    if (outputContextRef.current) {
      outputContextRef.current.close();
      outputContextRef.current = null;
    }
    
    setIsListening(false);
    setIsSpeaking(false);
  }, []);

  const disconnect = useCallback(async () => {
    if (sessionRef.current) {
      // There is no explicit .close() method documented in the snippet for the session object itself 
      // if it's a promise wrapper, but usually we just drop the reference and close the socket logic if accessible.
      // However, the snippet shows `onclose` callback. 
      // We will rely on refreshing or just letting the connection drop by closing media.
      // NOTE: The SDK `live.connect` returns a Promise<LiveSession>.
      try {
        const session = await sessionRef.current;
        session.close();
      } catch (e) {
        console.warn("Error closing session", e);
      }
      sessionRef.current = null;
    }
    cleanupAudio();
    setConnectionState(ConnectionState.DISCONNECTED);
  }, [cleanupAudio]);

  // --- Main Connect Logic ---
  const connect = async () => {
    setErrorMessage(null);
    setConnectionState(ConnectionState.CONNECTING);

    try {
      // 1. Setup Audio Contexts
      // Input: 16kHz for better compatibility with speech models (though 2.5 is robust)
      const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      inputContextRef.current = inputCtx;
      
      // Output: 24kHz matches the default Gemini output
      const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      outputContextRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      // 2. Prepare Context from History
      const recentHistory = history.slice(0, 3); // Last 3 entries
      let contextString = "No previous history available.";
      if (recentHistory.length > 0) {
        contextString = recentHistory.map(h => 
          `Date: ${h.timestamp}, Mood: ${h.mood}, Goals: ${h.goals.join(", ")}, Summary: ${h.summary}`
        ).join("\n---\n");
      }

      const systemInstruction = `
You are a warm, supportive health & wellness voice companion. 
Your goal is to conduct a short daily check-in.
Step 1: Ask about mood and energy level.
Step 2: Ask about intentions or objectives for the day (1-3 things).
Step 3: Offer 1 brief, grounded, actionable piece of advice (non-medical).
Step 4: Recap the mood and objectives.
Step 5: Ask for confirmation. If confirmed, CALL the 'saveCheckIn' tool immediately.

CONTEXT FROM PREVIOUS SESSIONS:
${contextString}

Start by welcoming the user back. If there is history, reference it briefly (e.g., "Last time you were feeling...").
Keep responses concise and conversational. Do not be verbose.
      `.trim();

      // 3. Initialize Gemini Client
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      // 4. Start Microphone Stream
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      
      // 5. Connect to Live API
      const sessionPromise = ai.live.connect({
        model: MODEL_NAME,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: systemInstruction,
          tools: [{ functionDeclarations: [saveCheckInTool] }],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } // 'Kore' is usually a calm voice
          }
        },
        callbacks: {
          onopen: () => {
            console.log("Session Opened");
            setConnectionState(ConnectionState.CONNECTED);
            setIsListening(true); // Assuming we start streaming immediately

            // Start Audio Worklet/ScriptProcessor pipeline
            const source = inputCtx.createMediaStreamSource(stream);
            // Buffer size 4096 is a balance between latency and stability
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              // Convert to PCM Blob
              const { blob, mimeType } = pcmToGeminiBlob(inputData, inputCtx.sampleRate);
              
              // Send to Gemini
              sessionPromise.then(session => {
                // To create a Base64 string from blob for the SDK might be needed if SDK doesn't take Blob directly in `media`
                // The prompt example shows `createBlob` returning `{data: string, mimeType: string}` where data is base64.
                // Let's adapt `pcmToGeminiBlob` logic inline or use a reader.
                
                const reader = new FileReader();
                reader.onloadend = () => {
                  const base64data = (reader.result as string).split(',')[1];
                  session.sendRealtimeInput({
                    media: {
                      mimeType: mimeType,
                      data: base64data
                    }
                  });
                };
                reader.readAsDataURL(blob);
              });
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
          },
          onmessage: async (msg: LiveServerMessage) => {
             // Handle Tool Calling
             if (msg.toolCall) {
               console.log("Tool Call Received:", msg.toolCall);
               for (const fc of msg.toolCall.functionCalls) {
                 if (fc.name === 'saveCheckIn') {
                   const args = fc.args as any;
                   // Execute Logic
                   const newEntry = saveEntry({
                     mood: args.mood,
                     energyLevel: args.energyLevel,
                     goals: args.goals || [],
                     summary: args.summary
                   });
                   // Update Local State
                   setHistory(prev => [newEntry, ...prev]);
                   
                   // Send Response
                   sessionPromise.then(session => {
                     session.sendToolResponse({
                       functionResponses: {
                         id: fc.id,
                         name: fc.name,
                         response: { result: "Check-in saved successfully." }
                       }
                     });
                   });
                 }
               }
             }

             // Handle Audio Output
             const audioData = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
             if (audioData) {
               setIsSpeaking(true);
               const ctx = outputContextRef.current;
               if (ctx) {
                 // Sync timing
                 nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
                 
                 const audioBuffer = await decodeAudioData(base64ToArrayBuffer(audioData), ctx);
                 const source = ctx.createBufferSource();
                 source.buffer = audioBuffer;
                 source.connect(ctx.destination);
                 
                 source.onended = () => {
                    audioSourcesRef.current.delete(source);
                    if (audioSourcesRef.current.size === 0) {
                      setIsSpeaking(false);
                    }
                 };
                 
                 source.start(nextStartTimeRef.current);
                 nextStartTimeRef.current += audioBuffer.duration;
                 audioSourcesRef.current.add(source);
               }
             }
             
             // Handle Interruption
             if (msg.serverContent?.interrupted) {
               console.log("Interrupted");
               audioSourcesRef.current.forEach(s => s.stop());
               audioSourcesRef.current.clear();
               setIsSpeaking(false);
               nextStartTimeRef.current = outputContextRef.current?.currentTime || 0;
             }
          },
          onclose: () => {
            console.log("Session Closed");
            disconnect();
          },
          onerror: (err) => {
            console.error("Session Error", err);
            setErrorMessage("Connection error. Please try again.");
            disconnect();
          }
        }
      });
      
      sessionRef.current = sessionPromise;

    } catch (err: any) {
      console.error("Initialization Error", err);
      setErrorMessage(err.message || "Failed to initialize microphone or connection.");
      setConnectionState(ConnectionState.ERROR);
      cleanupAudio();
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center bg-slate-50 text-slate-800 font-sans">
      
      {/* --- Header --- */}
      <header className="w-full bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-purple-600 rounded-lg flex items-center justify-center text-white font-bold text-lg">
              W
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Wellness Companion</h1>
          </div>
          <div className="flex gap-2">
            <button 
                onClick={downloadJsonLog}
                className="text-xs font-medium text-purple-600 hover:text-purple-800 px-3 py-1 bg-purple-50 rounded-full transition-colors"
            >
                Download JSON
            </button>
          </div>
        </div>
      </header>

      {/* --- Main Content --- */}
      <main className="flex-1 w-full max-w-4xl px-4 py-8 grid grid-cols-1 md:grid-cols-2 gap-8">
        
        {/* Left Col: Visualizer & Controls */}
        <div className="flex flex-col items-center justify-center">
            
            <div className="w-full max-w-md relative">
                <Visualizer 
                    isActive={connectionState === ConnectionState.CONNECTED} 
                    isSpeaking={isSpeaking}
                    isListening={isListening}
                />
                
                {/* Status Badge Over Visualizer */}
                <div className="absolute top-4 left-1/2 -translate-x-1/2">
                    {connectionState === ConnectionState.CONNECTING && (
                         <span className="bg-yellow-100 text-yellow-800 text-xs px-2 py-1 rounded-full animate-pulse">Connecting...</span>
                    )}
                    {connectionState === ConnectionState.ERROR && (
                         <span className="bg-red-100 text-red-800 text-xs px-2 py-1 rounded-full">Error</span>
                    )}
                    {connectionState === ConnectionState.CONNECTED && (
                         <span className="bg-green-100 text-green-800 text-xs px-2 py-1 rounded-full flex items-center gap-1">
                            <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span> Live
                         </span>
                    )}
                </div>
            </div>

            {errorMessage && (
                <div className="mb-4 text-red-600 text-sm bg-red-50 p-3 rounded-lg border border-red-100 max-w-md text-center">
                    {errorMessage}
                </div>
            )}

            <div className="mt-8 flex gap-4">
                {connectionState === ConnectionState.DISCONNECTED || connectionState === ConnectionState.ERROR ? (
                    <button 
                        onClick={connect}
                        className="bg-purple-600 hover:bg-purple-700 text-white font-semibold py-3 px-8 rounded-full shadow-lg hover:shadow-xl transition-all transform hover:-translate-y-0.5 flex items-center gap-2"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd" />
                        </svg>
                        Start Check-in
                    </button>
                ) : (
                    <button 
                        onClick={disconnect}
                        className="bg-red-500 hover:bg-red-600 text-white font-semibold py-3 px-8 rounded-full shadow-lg hover:shadow-xl transition-all flex items-center gap-2"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M3 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 10a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 15a1 1 0 011-1h6a1 1 0 110 2H4a1 1 0 01-1-1z" clipRule="evenodd" />
                        </svg>
                        End Session
                    </button>
                )}
            </div>
            
            <p className="mt-4 text-xs text-slate-400 max-w-xs text-center">
                Uses microphone for interaction. Data is stored locally on your device.
            </p>
        </div>

        {/* Right Col: History */}
        <div className="flex flex-col h-full">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6 flex flex-col h-full">
                <div className="flex justify-between items-center mb-4">
                    <h2 className="text-lg font-semibold text-slate-800">Your Journey</h2>
                    <span className="text-xs font-bold text-purple-600 bg-purple-50 px-2 py-1 rounded">
                        {history.length} Entries
                    </span>
                </div>
                <div className="flex-1 overflow-hidden">
                    <HistoryList history={history} />
                </div>
            </div>
        </div>

      </main>
    </div>
  );
};

export default App;