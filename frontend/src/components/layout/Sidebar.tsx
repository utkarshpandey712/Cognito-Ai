import { useEffect, useRef, useState } from 'react';
import { Code2, FileText, Globe, Image as ImageIcon, Mic, Pin, PinOff, Plus, Search, Settings, Trash2, User, X } from 'lucide-react';
import { useApp } from '../../store/useApp';
import { cn } from '../../lib/utils';
import type { Conversation, User as AppUser } from '../../lib/types';

const TOOLS = [
  { icon: FileText, label: 'Document Analysis', phase: 7 },
  { icon: Code2, label: 'Code Assistant', phase: 8 },
  { icon: ImageIcon, label: 'Image Understanding', phase: 8 },
  { icon: Globe, label: 'Web Research', phase: 8 },
  { icon: Mic, label: 'Voice Mode', phase: 8 },
];

interface SidebarProps {
  user?: AppUser | null;
  isGuest?: boolean;
  onOpenAuth?: () => void;
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

function Item({ c }: { c: Conversation }) {
  const active = useApp((s) => s.activeId === c.id);
  const { select, togglePin, remove } = useApp.getState();
  return (
    <div className={cn('group flex items-center rounded-xl pr-1 text-sm', active ? 'bg-elev' : 'hover:bg-elev/60')}>
      <button type="button" onClick={() => select(c.id)} className="min-w-0 flex-1 truncate px-3 py-2 text-left" title={c.title}>{c.title}</button>
      <button type="button" className="btn-icon h-7 w-7 opacity-0 group-hover:opacity-100" title={c.pinned ? 'Unpin' : 'Pin'} aria-label="Pin" onClick={() => togglePin(c.id)}>{c.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
      <button type="button" className="btn-icon h-7 w-7 opacity-0 group-hover:opacity-100" title="Delete" aria-label="Delete conversation" onClick={() => { if (confirm('Delete this conversation?')) remove(c.id); }}><Trash2 size={14} /></button>
    </div>
  );
}

export function Sidebar({ user, isGuest, onOpenAuth, onOpenSettings, onLogout }: SidebarProps) {
  const conversations = useApp((s) => s.conversations);
  const query = useApp((s) => s.query);
  const open = useApp((s) => s.sidebarOpen);
  const tick = useApp((s) => s.searchTick);
  const [logoMissing, setLogoMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (tick) input.current?.focus(); }, [tick]);

  const q = query.trim().toLowerCase();
  const list = conversations.filter((c) => !q || c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q)));
  const pinned = list.filter((c) => c.pinned);
  const recent = list.filter((c) => !c.pinned);
  const { newChat, setQuery, setSidebar } = useApp.getState();

  const handleToolClick = (label: string) => {
    setSidebar(false);
    if (label === 'Voice Mode') {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SR) {
        const rec = new SR();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.onresult = (event: any) => {
          const transcript = event.results?.[0]?.[0]?.transcript || '';
          if (transcript) {
            setQuery(transcript);
          }
        };
        rec.start();
      }
      return;
    }

    const prompts: Record<string, string> = {
      'Document Analysis': 'Analyze this document and summarize the key points: ',
      'Code Assistant': 'Help me write, debug, or explain this code: ',
      'Image Understanding': 'Describe and analyze this image in detail: ',
      'Web Research': 'Research the latest information and sources on: ',
    };

    if (prompts[label]) {
      const textarea = document.querySelector('textarea') as HTMLTextAreaElement | null;
      if (textarea) {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        nativeSetter?.call(textarea, prompts[label]);
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.focus();
      }
    }
  };

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setSidebar(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-line bg-panel/95 p-3 backdrop-blur transition-transform lg:static lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center justify-between px-2 py-1">
          <div className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            {!logoMissing ? (
              <img
                src="/cognito-logo.png"
                alt="Cognito AI"
                onError={() => setLogoMissing(true)}
                className="h-8 w-8 rounded-xl object-cover shadow-md shadow-accent/25"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-accent2 to-accent text-white shadow-md shadow-accent/25">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
                  <circle cx="12" cy="12" r="2.1" fill="currentColor" />
                  <path d="M16.2 7.8A6 6 0 1 0 16.2 16.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                  <path d="M18.6 5.4A9.3 9.3 0 1 0 18.6 18.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </div>
            )}
            <span>
              Cognito <span className="text-accent">AI</span>
            </span>
          </div>
          <button type="button" className="btn-icon lg:hidden" aria-label="Close sidebar" onClick={() => setSidebar(false)}><X size={18} /></button>
        </div>

        <button type="button" onClick={() => { newChat(); setSidebar(false); }} className="mt-3 flex items-center gap-2 rounded-xl bg-gradient-to-br from-accent to-accent2 px-3 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:brightness-110">
          <Plus size={16} /> New chat
        </button>

        <div className="relative mt-3">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search conversations" aria-label="Search conversations"
            className="w-full rounded-xl border border-line bg-base/60 py-2 pl-9 pr-3 text-sm outline-none focus:border-accent/60" />
        </div>

        <nav className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
          {pinned.length > 0 && <section><h3 className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">Pinned</h3>{pinned.map((c) => <Item key={c.id} c={c} />)}</section>}
          <section>
            <h3 className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">History</h3>
            {recent.length ? recent.map((c) => <Item key={c.id} c={c} />) : <p className="px-3 text-sm text-muted">{q ? 'No matches.' : 'No conversations yet.'}</p>}
          </section>
          <section>
            <h3 className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">AI Tools</h3>
            {TOOLS.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => handleToolClick(t.label)}
                title={t.label}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-elev/60"
              >
                <t.icon size={15} />
                <span className="flex-1 text-left">{t.label}</span>
              </button>
            ))}
          </section>
        </nav>

        <div className="mt-2 space-y-1.5 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => {
              setSidebar(false);
              onOpenSettings?.();
            }}
            title="Settings"
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-elev/60"
          >
            <Settings size={15} />
            <span className="flex-1 text-left">Settings</span>
          </button>

          {isGuest ? (
            <button
              type="button"
              onClick={() => {
                setSidebar(false);
                onOpenAuth?.();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-elev/60"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-elev">
                <User size={15} />
              </div>
              <div className="min-w-0">
                <div className="truncate font-medium">Guest</div>
                <div className="text-xs text-accent">Click to Sign In / Sign Up</div>
              </div>
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-elev/40 px-3 py-2 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-elev">
                  <User size={15} />
                </div>
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {user?.display_name || 'Account'}
                  </div>
                  <div className="truncate text-xs text-muted">{user?.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSidebar(false);
                  onLogout?.();
                }}
                className="shrink-0 rounded-lg border border-line px-2 py-1 text-xs hover:bg-elev"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
