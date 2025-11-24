export interface WellnessEntry {
  id: string;
  timestamp: string;
  mood: string;
  energyLevel: string;
  goals: string[];
  summary: string;
}

export enum ConnectionState {
  DISCONNECTED = 'DISCONNECTED',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR',
}

// Helper for Audio Work
export interface AudioQueueItem {
  buffer: AudioBuffer;
}