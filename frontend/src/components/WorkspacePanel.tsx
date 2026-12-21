import { useEffect, useState } from 'react';
import {
  X,
  Upload,
  Globe,
  Image as ImageIcon,
  Code2,
  Brain,
  Settings,
  ShieldCheck,
  Mic,
} from 'lucide-react';
import { workspaceRequest } from '../lib/api';
import type { User } from '../lib/types';
import { SettingsModal } from './SettingsModel';

type MemoryItem = { id: string; content: string; category: string };

export function WorkspacePanel({
  user,
  onClose,
}: {
  user: User;
  onClose: () => void;
}) {
  const [tab, setTab] = useState('documents');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [output, setOutput] = useState('');
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memoryText, setMemoryText] = useState('');
  const [query, setQuery] = useState('');
  const [question, setQuestion] = useState('');
  const [code, setCode] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [theme, setTheme] = useState('dark');
  const [recognition, setRecognition] = useState<any>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const loadMemories = async () => {
    try {
      const r = await workspaceRequest<{ items: MemoryItem[] }>('/memory');
      setMemories(r.items);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  useEffect(() => {
    if (tab === 'memory') void loadMemories();
    if (tab === 'settings') {
      workspaceRequest<any>('/settings')
        .then((r) => setTheme(r.preferences?.theme || 'dark'))
        .catch((e) => setMessage(e.message));
    }
  }, [tab]);

  const run = async (fn: () => Promise<any>) => {
    setBusy(true);
    setMessage('');
    setOutput('');
    try {
      const r = await fn();
      setOutput(typeof r === 'string' ? r : JSON.stringify(r, null, 2));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    if (!file) return;
    await run(async () => {
      const f = new FormData();
      f.append('file', file);
      return workspaceRequest('/files', { method: 'POST', body: f });
    });
  };

  const research = () =>
    run(async () => {
      const r = await workspaceRequest<any>('/research', {
        method: 'POST',
        body: JSON.stringify({ query }),
      });
      return `${r.answer || ''}\n\n${(r.results || [])
        .map((x: any) => `${x.title}\n${x.url}\n${x.content}`)
        .join('\n\n')}`;
    });

  const analyzeImage = () =>
    run(async () => {
      if (!file) throw new Error('Choose an image first.');
      const f = new FormData();
      f.append('file', file);
      const r = await workspaceRequest<any>('/image/understand', {
        method: 'POST',
        body: f,
      });
      return r.analysis;
    });

  const askCode = () =>
    run(async () => {
      const r = await workspaceRequest<any>('/code-assistant', {
        method: 'POST',
        body: JSON.stringify({ question, code }),
      });
      return r.answer;
    });

  const addMemory = async () => {
    await run(async () => {
      const r = await workspaceRequest('/memory', {
        method: 'POST',
        body: JSON.stringify({ content: memoryText, category: 'preference' }),
      });
      setMemoryText('');
      await loadMemories();
      return r;
    });
  };

  const startVoice = () => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) {
      setMessage('Voice input is not supported in this browser. Try Chrome.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.onresult = (e: any) => {
      setQuestion(e.results[0][0].transcript);
      setRecognition(null);
    };
    rec.onerror = () => {
      setMessage('Voice input could not be completed.');
      setRecognition(null);
    };
    rec.onend = () => setRecognition(null);
    rec.start();
    setRecognition(rec);
  };

  const handleClearHistory = () => {
    localStorage.removeItem('chat_history');
    setMessage('Local chat history cleared.');
  };

  const handleLogout = () => {
    console.log('Logout clicked');
  };

  const handleDeleteAccount = () => {
    console.log('Delete account clicked');
  };

  const tabs = [
    { id: 'documents', label: 'Documents', icon: Upload },
    { id: 'research', label: 'Web research', icon: Globe },
    { id: 'image', label: 'Image AI', icon: ImageIcon },
    { id: 'code', label: 'Code helper', icon: Code2 },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'settings', label: 'Settings', icon: Settings },
    ...(user.role === 'admin'
      ? [{ id: 'admin', label: 'Admin', icon: ShieldCheck }]
      : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Cognito workspace tools"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        <header className="flex items-center justify-between border-b border-line p-4">
          <div>
            <h2 className="font-semibold">Workspace tools</h2>
            <p className="text-xs text-muted">
              Documents · Research · Memory · Preferences
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="btn-icon"
              title="Open full settings"
              aria-label="Open full settings"
            >
              <Settings size={18} />
            </button>
            <button
              type="button"
              className="btn-icon"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="flex gap-1 overflow-x-auto border-b border-line p-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setMessage('');
                setOutput('');
              }}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                tab === t.id
                  ? 'bg-elev text-main'
                  : 'text-muted hover:bg-elev'
              }`}
            >
              <t.icon size={14} />
              {t.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3">
          {tab === 'documents' && (
            <>
              <p className="text-sm text-muted">
                Upload TXT, Markdown, CSV, JSON or PDF. The server extracts
                readable text and stores it in your account.
              </p>
              <input
                type="file"
                accept=".txt,.md,.csv,.json,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm"
              />
              <button
                type="button"
                className="rounded-xl bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={!file || busy}
                onClick={upload}
              >
                {busy ? 'Working…' : 'Upload and extract'}
              </button>
            </>
          )}

          {tab === 'research' && (
            <>
              <p className="text-sm text-muted">
                Search the web through the configured Tavily service. Review
                source links before relying on results.
              </p>
              <input
                className="w-full rounded-xl border border-line bg-base p-3 text-sm"
                placeholder="What should Cognito research?"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="button"
                className="rounded-xl bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={!query.trim() || busy}
                onClick={research}
              >
                Research
              </button>
            </>
          )}

          {tab === 'image' && (
            <>
              <p className="text-sm text-muted">
                Gemini vision can describe an uploaded image and answer
                questions about visible content.
              </p>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm"
              />
              <button
                type="button"
                className="rounded-xl bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={!file || busy}
                onClick={analyzeImage}
              >
                Analyze image
              </button>
            </>
          )}

          {tab === 'code' && (
            <>
              <p className="text-sm text-muted">
                A coding tutor for explanations, debugging suggestions and test
                ideas. It does not execute submitted code.
              </p>
              <textarea
                className="w-full rounded-xl border border-line bg-base p-3 text-sm"
                rows={2}
                placeholder="What do you want help with?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-icon"
                  title="Dictate question"
                  onClick={startVoice}
                >
                  <Mic size={16} />
                </button>
                <span className="self-center text-xs text-muted">
                  {recognition ? 'Listening...' : 'Optional voice dictation'}
                </span>
              </div>
              <textarea
                className="w-full rounded-xl border border-line bg-base p-3 font-mono text-xs"
                rows={7}
                placeholder="Paste code here..."
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button
                type="button"
                className="rounded-xl bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={!question.trim() || busy}
                onClick={askCode}
              >
                Review code
              </button>
            </>
          )}

          {tab === 'memory' && (
            <>
              <p className="text-sm text-muted">
                Only save details you explicitly choose. You can delete each
                memory here.
              </p>
              <div className="flex gap-2">
                <input
                  className="min-w-0 flex-1 rounded-xl border border-line bg-base p-3 text-sm"
                  value={memoryText}
                  onChange={(e) => setMemoryText(e.target.value)}
                  placeholder="A preference to remember"
                />
                <button
                  type="button"
                  className="rounded-xl bg-accent px-3 text-sm text-white"
                  disabled={!memoryText.trim() || busy}
                  onClick={addMemory}
                >
                  Save
                </button>
              </div>
              {memories.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-line p-3 text-sm"
                >
                  <span>{m.content}</span>
                  <button
                    type="button"
                    className="text-xs text-red-400"
                    onClick={() =>
                      void run(async () => {
                        await workspaceRequest(`/memory/${m.id}`, {
                          method: 'DELETE',
                        });
                        await loadMemories();
                        return 'Memory deleted';
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              ))}
            </>
          )}

          {tab === 'settings' && (
            <>
              <p className="text-sm text-muted">
                Choose a saved interface theme preference.
              </p>
              <select
                className="rounded-xl border border-line bg-base p-3 text-sm"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
              <button
                type="button"
                className="ml-2 rounded-xl bg-accent px-4 py-2 text-sm text-white"
                onClick={() =>
                  void run(async () =>
                    workspaceRequest('/settings', {
                      method: 'PATCH',
                      body: JSON.stringify({ preferences: { theme } }),
                    })
                  )
                }
              >
                Save settings
              </button>
            </>
          )}

          {tab === 'admin' && (
            <>
              <p className="text-sm text-muted">
                Service overview for administrator accounts.
              </p>
              <button
                type="button"
                className="rounded-xl bg-accent px-4 py-2 text-sm text-white"
                onClick={() => void run(() => workspaceRequest('/admin/overview'))}
              >
                Load overview
              </button>
            </>
          )}

          {message && (
            <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-400">
              {message}
            </p>
          )}
          {output && (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-base p-3 text-xs">
              {output}
            </pre>
          )}
        </div>
      </div>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onClearHistory={handleClearHistory}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
        user={{
  name: (user as any).name || (user as any).full_name || (user as any).username || user.email?.split('@')[0] || 'User',
  email: user.email || 'user@example.com',
}}

      />
    </div>
  );
}

