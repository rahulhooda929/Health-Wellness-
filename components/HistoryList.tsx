import React from 'react';
import { WellnessEntry } from '../types';

interface HistoryListProps {
  history: WellnessEntry[];
}

const HistoryList: React.FC<HistoryListProps> = ({ history }) => {
  if (history.length === 0) {
    return (
      <div className="text-center text-slate-400 py-8">
        <p>No past check-ins found.</p>
        <p className="text-sm">Start a conversation to log your first day.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-h-[500px] overflow-y-auto custom-scrollbar pr-2">
      {history.map((entry) => (
        <div key={entry.id} className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
          <div className="flex justify-between items-start mb-2">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              {new Date(entry.timestamp).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute:'2-digit' })}
            </span>
          </div>
          
          <div className="grid grid-cols-2 gap-4 mb-3">
             <div>
                <span className="text-xs text-slate-500 block mb-1">Mood</span>
                <span className="text-sm font-medium text-slate-700 bg-purple-50 px-2 py-1 rounded inline-block">
                    {entry.mood}
                </span>
             </div>
             <div>
                <span className="text-xs text-slate-500 block mb-1">Energy</span>
                <span className="text-sm font-medium text-slate-700 bg-blue-50 px-2 py-1 rounded inline-block">
                    {entry.energyLevel}
                </span>
             </div>
          </div>

          <div className="mb-3">
            <span className="text-xs text-slate-500 block mb-1">Goals</span>
            <ul className="list-disc list-inside text-sm text-slate-700 space-y-1">
                {entry.goals.map((g, i) => <li key={i} className="truncate">{g}</li>)}
            </ul>
          </div>
          
          {entry.summary && (
              <div className="pt-3 border-t border-slate-100">
                <p className="text-sm text-slate-600 italic">"{entry.summary}"</p>
              </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default HistoryList;