import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Receipt,
  Send,
  Shuffle,
  Swords,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { THEMES } from '../constants';
import { ICEBREAKER_BANK, TRIVIA_BANK } from '../data/funPrompts';

export type FunModalTab = 'trivia' | 'split' | 'icebreaker' | 'duel' | 'timer';

interface FunActivityModalProps {
  onClose: () => void;
  initialTab?: FunModalTab;
}

export const FunActivityModal: React.FC<FunActivityModalProps> = ({
  onClose,
  initialTab = 'trivia',
}) => {
  const { launchTrivia, createSplitBill, launchIcebreaker, launchDuel, launchTimer, theme } =
    useApp();
  const t = THEMES[theme];

  const [tab, setTab] = useState<FunModalTab>(initialTab);

  // Trivia state
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [triviaMode, setTriviaMode] = useState<'bank' | 'custom'>('bank');
  const [triviaIndex, setTriviaIndex] = useState<number>(0);
  const [customCategory, setCustomCategory] = useState('Squad Trivia');
  const [customQuestion, setCustomQuestion] = useState('');
  const [customOptions, setCustomOptions] = useState(['', '', '', '']);
  const [customCorrectIndex, setCustomCorrectIndex] = useState(0);

  // Split Bill state
  const [splitTitle, setSplitTitle] = useState('');
  const [splitTotal, setSplitTotal] = useState('');
  const [splitCurrency, setSplitCurrency] = useState('KES');
  const [splitPeople, setSplitPeople] = useState('4');

  // Icebreaker state
  const [iceIndex, setIceIndex] = useState<number>(0);
  const [iceMode, setIceMode] = useState<'bank' | 'custom'>('bank');
  const [customIcePrompt, setCustomIcePrompt] = useState('');
  const [customOptionA, setCustomOptionA] = useState('');
  const [customOptionB, setCustomOptionB] = useState('');

  // Shared Timer state
  const [timerLabel, setTimerLabel] = useState('Focus Sprint');
  const [timerMinutes, setTimerMinutes] = useState('5');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(TRIVIA_BANK.map((q) => q.category)))],
    []
  );

  const filteredTrivia = useMemo(
    () =>
      selectedCategory === 'All'
        ? TRIVIA_BANK
        : TRIVIA_BANK.filter((q) => q.category === selectedCategory),
    [selectedCategory]
  );

  const activeTrivia = filteredTrivia[triviaIndex % filteredTrivia.length] || TRIVIA_BANK[0];
  const activeIcebreaker = ICEBREAKER_BANK[iceIndex % ICEBREAKER_BANK.length];

  const numericTotal = Number(splitTotal) || 0;
  const numericPeople = Math.max(2, Math.min(50, Number(splitPeople) || 2));
  const perPersonShare = numericTotal > 0 ? numericTotal / numericPeople : 0;

  const handleLaunchBankTrivia = () => {
    launchTrivia({
      category: activeTrivia.category,
      question: activeTrivia.question,
      options: activeTrivia.options,
      correctIndex: activeTrivia.correctIndex,
      points: activeTrivia.points,
    });
    onClose();
  };

  const handleLaunchCustomTrivia = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customOptions.map((o) => o.trim()).filter(Boolean);
    if (!customQuestion.trim() || cleaned.length < 2) return;
    launchTrivia({
      category: customCategory.trim() || 'Custom',
      question: customQuestion.trim(),
      options: cleaned,
      correctIndex: Math.min(customCorrectIndex, cleaned.length - 1),
      points: 100,
    });
    onClose();
  };

  const handleCreateSplit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitTitle.trim() || numericTotal <= 0) return;
    createSplitBill(splitTitle.trim(), numericTotal, splitCurrency, numericPeople);
    onClose();
  };

  const handleLaunchIcebreaker = (e: React.FormEvent) => {
    e.preventDefault();
    if (iceMode === 'bank') {
      launchIcebreaker(activeIcebreaker);
      onClose();
      return;
    }
    if (!customIcePrompt.trim() || !customOptionA.trim() || !customOptionB.trim()) return;
    launchIcebreaker({
      prompt: customIcePrompt.trim(),
      optionA: customOptionA.trim(),
      optionB: customOptionB.trim(),
    });
    onClose();
  };

  const handleLaunchDuel = () => {
    launchDuel();
    onClose();
  };

  const handleLaunchTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0.5, Math.min(120, Number(timerMinutes) || 5));
    launchTimer(timerLabel.trim() || 'Focus Timer', Math.round(mins * 60));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[210] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl p-6 border ${t.border} shadow-2xl animate-slide-up max-h-[90vh] overflow-y-auto`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className={`text-lg font-bold ${t.text}`}>Group Activities</h2>
            <p className={`text-xs ${t.muted}`}>Drop live games, duels, timers, splits, and debates into the chat</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close group activities"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className={`grid grid-cols-5 gap-1 p-1 rounded-2xl ${t.surface} border ${t.border} mb-5`}>
          <button
            type="button"
            onClick={() => setTab('trivia')}
            className={`min-h-[40px] px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'trivia' ? 'bg-[var(--cheza-accent,#007BFF)] text-white' : `${t.text} hover:bg-black/5`
            }`}
          >
            <Trophy className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Trivia</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('duel')}
            className={`min-h-[40px] px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'duel' ? 'bg-[var(--cheza-accent,#007BFF)] text-white' : `${t.text} hover:bg-black/5`
            }`}
          >
            <Swords className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Duel</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('timer')}
            className={`min-h-[40px] px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'timer' ? 'bg-[var(--cheza-accent,#007BFF)] text-white' : `${t.text} hover:bg-black/5`
            }`}
          >
            <Timer className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Timer</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('split')}
            className={`min-h-[40px] px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'split' ? 'bg-[var(--cheza-accent,#007BFF)] text-white' : `${t.text} hover:bg-black/5`
            }`}
          >
            <Receipt className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Split</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('icebreaker')}
            className={`min-h-[40px] px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'icebreaker' ? 'bg-[var(--cheza-accent,#007BFF)] text-white' : `${t.text} hover:bg-black/5`
            }`}
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Debate</span>
          </button>
        </div>

        {/* TRIVIA TAB */}
        {tab === 'trivia' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
                {triviaMode === 'bank' &&
                  categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        setTriviaIndex(0);
                      }}
                      className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                        selectedCategory === cat
                          ? 'border-[var(--cheza-accent,#007BFF)] bg-blue-500/10 text-[var(--cheza-accent,#007BFF)]'
                          : `${t.border} ${t.surface} ${t.muted}`
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
              </div>
              <button
                type="button"
                onClick={() => setTriviaMode(triviaMode === 'bank' ? 'custom' : 'bank')}
                className="shrink-0 text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline px-2 py-1"
              >
                {triviaMode === 'bank' ? 'Write custom' : 'Use pack'}
              </button>
            </div>

            {triviaMode === 'bank' ? (
              <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--cheza-accent,#007BFF)]">{activeTrivia.category}</span>
                  <span className={`font-mono tabular-nums ${t.muted}`}>
                    {activeTrivia.points} pts
                  </span>
                </div>
                <p className={`text-sm font-bold leading-snug ${t.text}`}>{activeTrivia.question}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeTrivia.options.map((opt, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-xl border ${t.border} ${t.card} text-xs font-medium ${t.text} flex items-center gap-2`}
                    >
                      <span className={`font-mono text-[11px] ${t.muted}`}>
                        {String.fromCharCode(65 + idx)}.
                      </span>
                      <span className="truncate">{opt}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setTriviaIndex((i) => i + 1)}
                    className={`min-h-[44px] px-4 rounded-xl border ${t.border} ${t.card} ${t.text} text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-85`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Next card</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLaunchBankTrivia}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Drop Trivia into Chat</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleLaunchCustomTrivia} className="space-y-3">
                <input
                  type="text"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="Category (e.g., Squad Lore)"
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                />
                <input
                  type="text"
                  required
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="Ask your trivia question..."
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                />
                <div className="space-y-2">
                  <p className={`text-xs ${t.muted}`}>Tap the check mark next to the correct answer</p>
                  {customOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCustomCorrectIndex(idx)}
                        aria-label={`Mark option ${idx + 1} as correct`}
                        className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center transition-colors ${
                          customCorrectIndex === idx
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : `${t.border} ${t.surface} ${t.muted}`
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) =>
                          setCustomOptions((prev) =>
                            prev.map((item, i) => (i === idx ? e.target.value : item))
                          )
                        }
                        placeholder={`Option ${String.fromCharCode(65 + idx)}${idx < 2 ? ' (required)' : ' (optional)'}`}
                        className={`flex-1 px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={
                    !customQuestion.trim() ||
                    customOptions.filter((o) => o.trim()).length < 2
                  }
                  className="w-full min-h-[46px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Launch Custom Trivia</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* SPLIT BILL TAB */}
        {tab === 'split' && (
          <form onSubmit={handleCreateSplit} className="space-y-4">
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>
                What are you splitting?
              </label>
              <input
                type="text"
                required
                value={splitTitle}
                onChange={(e) => setSplitTitle(e.target.value)}
                placeholder="e.g., Nyama Choma, Road Trip Fuel, Chama Pool"
                className={`w-full px-4 py-3 rounded-xl text-sm font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>Total amount</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={splitTotal}
                  onChange={(e) => setSplitTotal(e.target.value)}
                  placeholder="4000"
                  className={`w-full px-4 py-3 rounded-xl text-sm font-mono tabular-nums font-semibold border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                />
              </div>
              <div>
                <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>Currency</label>
                <select
                  value={splitCurrency}
                  onChange={(e) => setSplitCurrency(e.target.value)}
                  className={`w-full px-3 py-3 rounded-xl text-sm font-semibold border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                >
                  <option value="KES">KES</option>
                  <option value="USD">USD</option>
                  <option value="UGX">UGX</option>
                  <option value="TZS">TZS</option>
                </select>
              </div>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>
                Number of people splitting
              </label>
              <input
                type="number"
                min="2"
                max="50"
                value={splitPeople}
                onChange={(e) => setSplitPeople(e.target.value)}
                className={`w-full px-4 py-3 rounded-xl text-sm font-mono tabular-nums font-semibold border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
            </div>

            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-between`}>
              <span className={`text-xs font-medium ${t.muted}`}>Share per person</span>
              <span className={`text-lg font-mono font-bold tabular-nums ${t.text}`}>
                {splitCurrency} {perPersonShare > 0 ? perPersonShare.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '0'}
              </span>
            </div>

            <button
              type="submit"
              disabled={!splitTitle.trim() || numericTotal <= 0}
              className="w-full min-h-[46px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Receipt className="w-4 h-4" />
              <span>Share Split Tracker</span>
            </button>
          </form>
        )}

        {/* ICEBREAKER TAB */}
        {tab === 'icebreaker' && (
          <form onSubmit={handleLaunchIcebreaker} className="space-y-4">
            <div className="flex items-center justify-between">
              <span className={`text-xs font-medium ${t.muted}`}>
                {iceMode === 'bank' ? 'Curated debate card' : 'Write your own comparison'}
              </span>
              <button
                type="button"
                onClick={() => setIceMode(iceMode === 'bank' ? 'custom' : 'bank')}
                className="text-xs font-semibold text-[var(--cheza-accent,#007BFF)] hover:underline"
              >
                {iceMode === 'bank' ? 'Write custom' : 'Use presets'}
              </button>
            </div>

            {iceMode === 'bank' ? (
              <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
                <p className={`text-sm font-bold ${t.text}`}>{activeIcebreaker.prompt}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className={`p-3 rounded-xl border ${t.border} ${t.card}`}>
                    <span className="text-[11px] font-semibold text-[var(--cheza-accent,#007BFF)]">Side A</span>
                    <p className={`text-xs font-semibold mt-0.5 ${t.text}`}>{activeIcebreaker.optionA}</p>
                  </div>
                  <div className={`p-3 rounded-xl border ${t.border} ${t.card}`}>
                    <span className="text-[11px] font-semibold text-emerald-500">Side B</span>
                    <p className={`text-xs font-semibold mt-0.5 ${t.text}`}>{activeIcebreaker.optionB}</p>
                  </div>
                </div>
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setIceIndex((i) => i + 1)}
                    className={`min-h-[44px] px-4 rounded-xl border ${t.border} ${t.card} ${t.text} text-xs font-semibold flex items-center justify-center gap-1.5`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle</span>
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>Start Debate</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  value={customIcePrompt}
                  onChange={(e) => setCustomIcePrompt(e.target.value)}
                  placeholder="Question or dilemma..."
                  className={`w-full px-4 py-3 rounded-xl text-sm font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={customOptionA}
                    onChange={(e) => setCustomOptionA(e.target.value)}
                    placeholder="Option A"
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                  />
                  <input
                    type="text"
                    required
                    value={customOptionB}
                    onChange={(e) => setCustomOptionB(e.target.value)}
                    placeholder="Option B"
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={!customIcePrompt.trim() || !customOptionA.trim() || !customOptionB.trim()}
                  className="w-full min-h-[46px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Flame className="w-4 h-4" />
                  <span>Start Debate</span>
                </button>
              </div>
            )}
          </form>
        )}

        {/* DUEL TAB */}
        {tab === 'duel' && (
          <div className="space-y-4">
            <div className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-[var(--cheza-accent,#007BFF)] flex items-center justify-center shrink-0">
                  <Swords className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-sm font-bold ${t.text}`}>Live Chat Tic-Tac-Toe Duel</h3>
                  <p className={`text-xs ${t.muted}`}>
                    You start as X. Anyone else in the room can tap a square to join as O!
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1.5 max-w-[168px] mx-auto py-1">
                {['X', '', 'O', '', 'X', '', 'O', '', 'X'].map((mark, idx) => (
                  <div
                    key={idx}
                    className={`h-11 rounded-xl border ${t.border} ${t.card} flex items-center justify-center font-mono font-bold text-sm ${
                      mark === 'X' ? 'text-[var(--cheza-accent,#007BFF)]' : mark === 'O' ? 'text-emerald-500' : t.muted
                    }`}
                  >
                    {mark || '·'}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleLaunchDuel}
                className="w-full min-h-[46px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Swords className="w-4 h-4" />
                <span>Drop Live Duel Board</span>
              </button>
            </div>
          </div>
        )}

        {/* SHARED TIMER TAB */}
        {tab === 'timer' && (
          <form onSubmit={handleLaunchTimer} className="space-y-4">
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>
                Timer label
              </label>
              <input
                type="text"
                maxLength={60}
                required
                value={timerLabel}
                onChange={(e) => setTimerLabel(e.target.value)}
                placeholder="e.g., Focus Sprint, Game Round, Break"
                className={`w-full px-4 py-3 rounded-xl text-sm font-medium border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>
                Quick presets
              </label>
              <div className="grid grid-cols-5 gap-2">
                {['1', '2', '5', '15', '25'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTimerMinutes(preset)}
                    className={`min-h-[40px] rounded-xl text-xs font-mono font-semibold border transition-colors ${
                      timerMinutes === preset
                        ? 'border-[var(--cheza-accent,#007BFF)] bg-blue-500/10 text-[var(--cheza-accent,#007BFF)]'
                        : `${t.border} ${t.surface} ${t.text}`
                    }`}
                  >
                    {preset}m
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.muted}`}>
                Duration (minutes)
              </label>
              <input
                type="number"
                min="0.5"
                max="120"
                step="0.5"
                required
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(e.target.value)}
                className={`w-full px-4 py-3 rounded-xl text-sm font-mono tabular-nums font-semibold border ${t.border} ${t.input} ${t.text} outline-none focus:border-[var(--cheza-accent,#007BFF)]`}
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[46px] rounded-2xl bg-[var(--cheza-accent,#007BFF)] hover:brightness-110 text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Timer className="w-4 h-4" />
              <span>Start Synced Room Timer</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
