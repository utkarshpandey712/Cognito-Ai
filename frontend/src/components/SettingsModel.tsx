import React, { useState } from 'react';
import {
  Palette,
  Globe,
  Bell,
  MessageSquare,
  Shield,
  User,
  Info,
  X,
  Sun,
  Moon,
  Trash2,
  LogOut,
  KeyRound,
  MailCheck,
} from 'lucide-react';
import { useSettings } from '../styles/SettingsContext';
import { translations } from '../lib/i18n';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClearHistory: () => void;
  onLogout?: () => void;
  onDeleteAccount?: () => void;
  onResetPassword?: () => void;
  user?: { name: string; email: string; avatar?: string };
}

type TabId =
  | 'appearance'
  | 'language'
  | 'notifications'
  | 'chat'
  | 'privacy'
  | 'account'
  | 'about';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onClearHistory,
  onLogout,
  onDeleteAccount,
  onResetPassword,
  user = { name: 'Utkarsh', email: 'user@example.com' },
}) => {
  const { settings, updateSetting } = useSettings();
  const [activeTab, setActiveTab] = useState<TabId>('appearance');
  const [clearedMsg, setClearedMsg] = useState(false);

  if (!isOpen) return null;

  const t = translations[(settings.language as 'en' | 'hi') || 'en'];

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'appearance', label: t.appearance, icon: <Palette size={17} /> },
    { id: 'language', label: t.language, icon: <Globe size={17} /> },
    { id: 'notifications', label: t.notifications, icon: <Bell size={17} /> },
    { id: 'chat', label: t.chatSettings, icon: <MessageSquare size={17} /> },
    { id: 'privacy', label: t.privacy, icon: <Shield size={17} /> },
    { id: 'account', label: t.account, icon: <User size={17} /> },
    { id: 'about', label: t.about, icon: <Info size={17} /> },
  ];

  const Toggle = ({
    checked,
    onChange,
  }: {
    checked: boolean;
    onChange: (val: boolean) => void;
  }) => (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
        checked ? 'bg-accent' : 'bg-elev border border-line'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );

  const handleClear = () => {
    if (window.confirm('Are you sure you want to clear all chat history?')) {
      onClearHistory();
      setClearedMsg(true);
      setTimeout(() => setClearedMsg(false), 2500);
    }
  };

  const handleResetClick = () => {
    if (onResetPassword) {
      onResetPassword();
    } else {
      alert(`Password reset link sent to ${user.email}!`);
    }
  };

  const handleDeleteClick = () => {
    if (onDeleteAccount) {
      onDeleteAccount();
    } else if (window.confirm('Permanently delete account and local data?')) {
      localStorage.clear();
      onLogout?.();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="flex h-[560px] w-full max-w-3xl overflow-hidden rounded-2xl border border-line bg-panel text-main shadow-2xl">
        {/* Sidebar Tabs */}
        <aside className="w-56 border-r border-line bg-elev/50 p-3 flex flex-col">
          <h2 className="px-3 py-2 text-lg font-semibold gradient-text">{t.settings}</h2>
          <nav className="mt-2 space-y-1 flex-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : 'text-muted hover:bg-elev hover:text-main'
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Content Area */}
        <div className="flex-1 flex flex-col">
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <h3 className="text-base font-semibold">
              {tabs.find((x) => x.id === activeTab)?.label}
            </h3>
            <button type="button" onClick={onClose} className="btn-icon">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
            {/* 1. APPEARANCE */}
            {activeTab === 'appearance' && (
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => updateSetting('theme', 'dark')}
                  className={`flex flex-col items-center gap-2 rounded-xl border p-4 transition ${
                    settings.theme === 'dark'
                      ? 'border-accent bg-accent/10 text-main'
                      : 'border-line bg-elev/40 text-muted hover:text-main'
                  }`}
                >
                  <Moon size={22} />
                  <span>{t.darkMode}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('theme', 'light')}
                  className={`flex flex-col items-center gap-2 rounded-xl border p-4 transition ${
                    settings.theme === 'light'
                      ? 'border-accent bg-accent/10 text-main'
                      : 'border-line bg-elev/40 text-muted hover:text-main'
                  }`}
                >
                  <Sun size={22} />
                  <span>{t.lightMode}</span>
                </button>
              </div>
            )}

            {/* 2. LANGUAGE */}
            {activeTab === 'language' && (
              <div className="space-y-3">
                {[
                  { code: 'en', label: 'English', sub: 'Default interface language' },
                  { code: 'hi', label: 'हिन्दी (Hindi)', sub: 'इंटरफ़ेस भाषा हिन्दी में बदलें' },
                ].map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => updateSetting('language', lang.code as 'en' | 'hi')}
                    className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition ${
                      settings.language === lang.code
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-elev/40 hover:bg-elev'
                    }`}
                  >
                    <div>
                      <p className="font-medium">{lang.label}</p>
                      <p className="text-xs text-muted">{lang.sub}</p>
                    </div>
                    <div
                      className={`h-4 w-4 rounded-full border-2 ${
                        settings.language === lang.code
                          ? 'border-accent bg-accent'
                          : 'border-muted'
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* 3. NOTIFICATIONS */}
            {activeTab === 'notifications' && (
              <div className="flex items-center justify-between rounded-xl border border-line bg-elev/40 p-4">
                <div>
                  <p className="font-medium">{t.enableNotifications}</p>
                  <p className="text-xs text-muted">
                    Get alerts when AI finishes generating long responses.
                  </p>
                </div>
                <Toggle
                  checked={settings.notificationsEnabled}
                  onChange={(v) => updateSetting('notificationsEnabled', v)}
                />
              </div>
            )}

            {/* 4. CHAT SETTINGS */}
            {activeTab === 'chat' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-line bg-elev/40 p-4">
                  <div>
                    <p className="font-medium">{t.enterToSend}</p>
                    <p className="text-xs text-muted">
                      Press Enter to send message (Shift + Enter for new line).
                    </p>
                  </div>
                  <Toggle
                    checked={settings.enterToSend}
                    onChange={(v) => updateSetting('enterToSend', v)}
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/5 p-4">
                  <div>
                    <p className="font-medium text-red-400">{t.clearHistory}</p>
                    <p className="text-xs text-muted">
                      {clearedMsg ? 'Chat history cleared!' : 'Delete all saved conversations locally.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/30"
                  >
                    <Trash2 size={14} />
                    {t.clearHistoryBtn}
                  </button>
                </div>
              </div>
            )}

            {/* 5. PRIVACY */}
            {activeTab === 'privacy' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-line bg-elev/40 p-4">
                  <div>
                    <p className="font-medium">{t.saveHistory}</p>
                    <p className="text-xs text-muted">Keep your conversations saved in history.</p>
                  </div>
                  <Toggle
                    checked={settings.saveChatHistory}
                    onChange={(v) => updateSetting('saveChatHistory', v)}
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-line bg-elev/40 p-4">
                  <div>
                    <p className="font-medium">{t.shareAnalytics}</p>
                    <p className="text-xs text-muted">Help improve Cognito with anonymous usage data.</p>
                  </div>
                  <Toggle
                    checked={settings.shareAnalytics}
                    onChange={(v) => updateSetting('shareAnalytics', v)}
                  />
                </div>
              </div>
            )}

            {/* 6. ACCOUNT (Profile & Security) */}
            {activeTab === 'account' && (
              <div className="space-y-4">
                <div className="flex items-center gap-4 rounded-xl border border-line bg-elev/40 p-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/20 text-lg font-bold text-accent">
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold">{user.name}</p>
                    <p className="text-xs text-muted">{user.email}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-400">
                    <MailCheck size={13} /> Verified
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={handleResetClick}
                    className="flex items-center justify-center gap-2 rounded-xl border border-line bg-elev/40 p-3 hover:bg-elev"
                  >
                    <KeyRound size={15} /> Reset Password
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex items-center justify-center gap-2 rounded-xl border border-line bg-elev/40 p-3 hover:bg-elev"
                  >
                    <LogOut size={15} /> {t.logout}
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/5 p-4">
                  <div>
                    <p className="font-medium text-red-400">{t.deleteAccount}</p>
                    <p className="text-xs text-muted">Permanently remove your account and all data.</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeleteClick}
                    className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/30"
                  >
                    {t.deleteAccount}
                  </button>
                </div>
              </div>
            )}

            {/* 7. ABOUT */}
            {activeTab === 'about' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-elev/40 p-4">
                  <p className="text-lg font-bold gradient-text">Cognito AI</p>
                  <p className="mt-1 text-xs text-muted">{t.version}: 1.0.0 (Phase 4)</p>
                </div>
                <div className="space-y-2 rounded-xl border border-line bg-elev/40 p-4">
                  <a href="#terms" className="block text-accent2 hover:underline">
                    {t.terms}
                  </a>
                  <a href="#privacy" className="block text-accent2 hover:underline">
                    {t.privacyPolicy}
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
