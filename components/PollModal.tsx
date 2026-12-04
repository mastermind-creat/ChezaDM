import React, { useState } from 'react';
import { BarChart3, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';

interface PollModalProps {
  onClose: () => void;
}

export const PollModal: React.FC<PollModalProps> = ({ onClose }) => {
  const { createPoll, theme } = useApp();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const t = THEMES[theme];

  const validOptions = options.map((o) => o.trim()).filter(Boolean);
  const canSubmit = question.trim().length > 0 && validOptions.length >= 2;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    createPoll(question, validOptions);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-[var(--cheza-accent,#007BFF)]" />
            <h2 className={`text-lg font-bold ${t.text}`}>Create Poll</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close poll modal"
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>Question</label>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask the room something..."
              className={`w-full px-4 py-3 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-sm font-medium ${t.text}`}
            />
          </div>

          <div className="space-y-2">
            <label className={`block text-xs font-medium ${t.muted}`}>Options</label>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                  placeholder={`Option ${idx + 1}`}
                  className={`flex-1 px-4 py-2.5 rounded-xl ${t.input} border ${t.border} focus:border-[var(--cheza-accent,#007BFF)] outline-none text-sm ${t.text}`}
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                    aria-label="Remove option"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-rose-500/10 text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
            {options.length < 5 && (
              <button
                type="button"
                onClick={() => setOptions([...options, ''])}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline py-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add option</span>
              </button>
            )}
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className={`flex-1 min-h-[44px] rounded-xl font-semibold text-sm ${t.surface} ${t.text}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 min-h-[44px] rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white font-semibold text-sm disabled:opacity-40"
            >
              Post Poll
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
