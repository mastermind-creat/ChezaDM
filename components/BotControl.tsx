import React from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BOTS, THEMES } from '../constants';
import { BotType } from '../types';
import { BotIcon } from './Icons';

interface BotControlProps {
  onClose: () => void;
}

export const BotControl: React.FC<BotControlProps> = ({ onClose }) => {
  const { currentRoom, addBotToRoom, removeBotFromRoom, theme } = useApp();
  const t = THEMES[theme];

  if (!currentRoom) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${t.card} w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl max-h-[85vh] overflow-y-auto animate-slide-up`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex justify-between items-center mb-2">
          <h2 className={`text-lg font-bold ${t.text}`}>AI Assistants</h2>
          <button
            onClick={onClose}
            aria-label="Close assistants"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className={`text-xs ${t.muted} mb-5`}>
          Enable assistants for translation, moderation, summaries, or quick answers in this room.
        </p>

        <div className="space-y-2.5">
          {(Object.keys(BOTS) as BotType[]).map((botKey) => {
            const bot = BOTS[botKey];
            const isActive = currentRoom.activeBots.includes(botKey);

            return (
              <div
                key={botKey}
                className={`flex items-center justify-between gap-3 p-3.5 ${t.surface} rounded-2xl border ${t.border}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl ${t.card} border ${t.border} flex items-center justify-center text-[var(--cheza-accent,#007BFF)] shrink-0`}>
                    <BotIcon type={botKey} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className={`font-semibold text-sm truncate ${t.text}`}>{bot.name}</h3>
                    <p className={`text-xs truncate ${t.muted}`}>{bot.description}</p>
                  </div>
                </div>
                <button
                  onClick={() => (isActive ? removeBotFromRoom(botKey) : addBotToRoom(botKey))}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 ${
                    isActive
                      ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                      : 'bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white'
                  }`}
                >
                  {isActive ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Active</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};