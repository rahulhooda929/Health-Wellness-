import { WellnessEntry } from '../types';

const STORAGE_KEY = 'wellness_log_v1';

export const getHistory = (): WellnessEntry[] => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    return JSON.parse(stored);
  } catch (e) {
    console.error("Failed to parse history", e);
    return [];
  }
};

export const saveEntry = (entry: Omit<WellnessEntry, 'id' | 'timestamp'>): WellnessEntry => {
  const currentHistory = getHistory();
  
  const newEntry: WellnessEntry = {
    ...entry,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  };

  const updatedHistory = [newEntry, ...currentHistory];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedHistory));
  return newEntry;
};

export const downloadJsonLog = () => {
  const history = getHistory();
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(history, null, 2));
  const downloadAnchorNode = document.createElement('a');
  downloadAnchorNode.setAttribute("href", dataStr);
  downloadAnchorNode.setAttribute("download", "wellness_log.json");
  document.body.appendChild(downloadAnchorNode);
  downloadAnchorNode.click();
  downloadAnchorNode.remove();
};

export const clearHistory = () => {
    localStorage.removeItem(STORAGE_KEY);
}