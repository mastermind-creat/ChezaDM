import React, { useState, useRef } from 'react';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  Copy,
  LogOut,
  MessageCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { ThemeType } from '../types';
import { THEMES, CHAT_BGS } from '../constants';
import { ThemeIcon } from './Icons';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsProps {
  onClose: () => void;
}

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

export const Settings: React.FC<SettingsProps> = ({ onClose }) => {
  const { theme, setAppTheme, currentUser, updateUser, chatBg, setChatBg, logout } = useApp();
  const { prefs, desktopPermission, toggleSound, toggleDesktopAlerts, notify } = useNotifications();
  const [profileName, setProfileName] = useState(currentUser?.name || '');
  const [waConfig, setWaConfig] = useState(
    currentUser?.whatsappBot || { apiKey: '', webhookUrl: '', enabled: false }
  );
  const [copiedId, setCopiedId] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const t = THEMES[theme];

  const handleNameBlur = () => {
    if (profileName.trim() && profileName.trim() !== currentUser?.name) {
      updateUser({ name: profileName.trim() });
    }
  };

  const handleSaveAll = async () => {
    await updateUser({ name: profileName.trim() || currentUser?.name, whatsappBot: waConfig });
    notify({ kind: 'success', title: 'Settings saved', body: 'Your profile preferences have been updated.', skipInbox: true });
    onClose();
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const base64 = await fileToBase64(file);
      updateUser({ avatarUrl: base64 });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg ${t.card} rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl animate-slide-up max-h-[90vh] overflow-y-auto border ${t.border}`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

        <div className="flex justify-between items-center mb-6">
          <h2 className={`text-xl font-bold ${t.text}`}>Settings</h2>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-black/5 rounded-xl transition-colors ${t.text}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-8">
          {/* Profile Section */}
          <section>
            <h3 className={`text-xs font-semibold mb-4 ${t.muted}`}>Profile</h3>
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="relative group shrink-0"
              >
                <img
                  src={
                    currentUser?.avatarUrl ||
                    `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(
                      currentUser?.name || 'guest'
                    )}`
                  }
                  referrerPolicy="no-referrer"
                  className={`w-24 h-24 rounded-2xl border ${t.border} bg-slate-100 object-cover`}
                  alt="Avatar"
                />
                <div className="absolute -bottom-2 -right-2 bg-[#007BFF] text-white w-8 h-8 rounded-xl flex items-center justify-center shadow-md">
                  <Camera className="w-4 h-4" />
                </div>
                <input
                  type="file"
                  ref={avatarInputRef}
                  className="hidden"
                  accept="image/*"
                  onChange={handleAvatarChange}
                />
              </button>

              <div className="flex-1 w-full space-y-2.5">
                <label className={`block text-xs font-medium ${t.muted}`}>Display nickname</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  onBlur={handleNameBlur}
                  className={`w-full px-4 py-3 rounded-xl font-semibold text-sm border outline-none focus:border-[#007BFF] transition-colors ${t.border} ${t.input} ${t.text}`}
                  placeholder="Nickname"
                />
                <div className="flex items-center justify-between pt-1">
                  <span className={`text-xs font-mono ${t.muted}`}>ID: {currentUser?.id}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(currentUser?.id || '');
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#007BFF] hover:underline"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId ? 'Copied' : 'Copy ID'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Notifications Section */}
          <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
            <h3 className={`text-xs font-semibold ${t.muted}`}>Notifications</h3>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={toggleSound}
                className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                  prefs.soundEnabled
                    ? 'bg-[#007BFF] text-white border-[#007BFF]'
                    : `${t.card} ${t.text} ${t.border}`
                }`}
              >
                {prefs.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{prefs.soundEnabled ? 'Sound alerts on' : 'Sound muted'}</span>
              </button>

              {desktopPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={toggleDesktopAlerts}
                  className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    prefs.desktopEnabled && desktopPermission === 'granted'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : `${t.card} ${t.text} ${t.border}`
                  }`}
                >
                  {prefs.desktopEnabled && desktopPermission === 'granted' ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <BellOff className="w-4 h-4" />
                  )}
                  <span>
                    {desktopPermission === 'denied'
                      ? 'Blocked in browser'
                      : prefs.desktopEnabled && desktopPermission === 'granted'
                        ? 'Desktop alerts on'
                        : 'Enable desktop alerts'}
                  </span>
                </button>
              )}
            </div>
          </section>

          {/* App Installation Section */}
          <section className={`p-4 rounded-2xl ${t.surface} border ${t.border} space-y-3`}>
            <div>
              <h3 className={`text-xs font-semibold ${t.muted}`}>App Installation</h3>
              <p className={`text-xs mt-1 ${t.muted}`}>
                Install ChezaDM on your phone or desktop for full-screen standalone launch and offline shell support.
              </p>
            </div>
            <PWAInstallButton variant="card" />
          </section>

          {/* Visual Theme Section */}
          <section>
            <h3 className={`text-xs font-semibold mb-3 ${t.muted}`}>Appearance</h3>
            <div className="grid grid-cols-3 gap-2.5 mb-6">
              {(Object.keys(THEMES) as ThemeType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setAppTheme(type)}
                  className={`min-h-[68px] flex flex-col items-center justify-center p-3 rounded-2xl border transition-colors ${
                    theme === type
                      ? 'border-[#007BFF] bg-blue-500/10'
                      : `${t.border} ${t.surface} hover:opacity-85`
                  }`}
                >
                  <div className={`mb-1.5 ${theme === type ? 'text-[#007BFF]' : t.text}`}>
                    <ThemeIcon type={type} className="w-4 h-4" />
                  </div>
                  <span className={`text-xs font-medium capitalize ${t.text}`}>{type}</span>
                </button>
              ))}
            </div>

            <h4 className={`text-xs font-semibold mb-3 ${t.muted}`}>Chat backdrop</h4>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {CHAT_BGS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => setChatBg(bg.url)}
                  className={`h-16 rounded-xl border-2 transition-all relative overflow-hidden ${
                    chatBg === bg.url ? 'border-[#007BFF]' : `${t.border} opacity-80 hover:opacity-100`
                  }`}
                  style={{ background: bg.previewStyle }}
                >
                  <span className="absolute inset-x-0 bottom-1 text-[10px] font-semibold text-white drop-shadow text-center">
                    {bg.label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* WhatsApp Bot Link Section */}
          <section className={`p-5 rounded-2xl ${t.surface} border ${t.border}`}>
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center text-white">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-sm font-bold ${t.text}`}>WhatsApp Relay</h3>
                  <p className={`text-xs ${t.muted}`}>Forward outgoing messages to a webhook</p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={waConfig.enabled}
                  onChange={() => setWaConfig({ ...waConfig, enabled: !waConfig.enabled })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
              </label>
            </div>

            {waConfig.enabled && (
              <div className="space-y-3 mt-4 animate-slide-up">
                <div>
                  <label className={`block text-xs font-medium mb-1 ${t.muted}`}>Webhook secret</label>
                  <input
                    type="password"
                    value={waConfig.apiKey}
                    onChange={(e) => setWaConfig({ ...waConfig, apiKey: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.card} ${t.text} outline-none focus:border-emerald-500`}
                    placeholder="Optional bearer secret"
                  />
                </div>
                <div>
                  <label className={`block text-xs font-medium mb-1 ${t.muted}`}>Endpoint URL</label>
                  <input
                    type="text"
                    value={waConfig.webhookUrl}
                    onChange={(e) => setWaConfig({ ...waConfig, webhookUrl: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border ${t.border} ${t.card} ${t.text} outline-none focus:border-emerald-500`}
                    placeholder="https://api.example.com/hook"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Actions */}
          <div className="pt-2 space-y-2.5">
            <button
              onClick={handleSaveAll}
              className="w-full min-h-[48px] py-3 px-4 bg-[#007BFF] hover:bg-blue-600 text-white font-semibold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>Save Changes</span>
            </button>
            <button
              onClick={logout}
              className="w-full min-h-[44px] py-2.5 px-4 bg-rose-500/10 text-rose-500 font-semibold text-xs rounded-2xl border border-rose-500/20 hover:bg-rose-500/15 transition-colors flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
