import { useEffect, useState } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { ChatArea } from './components/chat/ChatArea';
import { AuthPage } from './components/auth/AuthPage';
import { SettingsModal } from './components/SettingsModel';
import { refreshSession, requestPasswordReset, setAccessToken } from './lib/auth';
import type { User, Conversation } from './lib/types';
import { workspaceRequest } from './lib/api';
import { useApp } from './store/useApp';

function readResetTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryToken = params.get('token')?.trim();
  if (queryToken) return queryToken;

  const hash = window.location.hash || '';
  const hashQueryIndex = hash.indexOf('?');
  if (hashQueryIndex !== -1) {
    const hashToken = new URLSearchParams(hash.slice(hashQueryIndex + 1)).get('token')?.trim();
    if (hashToken) return hashToken;
  }
  return null;
}

function createGuestUser(): User {
  return {
    id: 'guest-user',
    email: 'guest@local.dev',
    name: 'Guest User',
    display_name: 'Guest User',
    role: 'user',
  } as User;
}

export default function App() {
  const theme = useApp((s) => s.theme);
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(() => readResetTokenFromUrl());
  const setConversations = useApp((s) => s.setConversations);

  const isGuest = !user || user.id === 'guest-user';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const handlePopState = () => {
      setResetToken(readResetTokenFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    let alive = true;
    let settled = false;

    const fallbackToGuest = () => {
      if (!alive || settled) return;
      settled = true;
      setAccessToken(null);
      setUser(createGuestUser());
      setChecking(false);
    };

    const timeoutId = window.setTimeout(fallbackToGuest, 4000);

    refreshSession()
      .then((result) => {
        if (!alive || settled) return;
        settled = true;
        setAccessToken(result.access_token);
        setUser(result.user);
        setChecking(false);
      })
      .catch(() => {
        fallbackToGuest();
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      alive = false;
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!user || isGuest) return;
    let alive = true;
    (async () => {
      try {
        const list = await workspaceRequest<{
          items: { id: string; title: string; pinned: boolean; updated_at: string }[];
        }>('/conversations');
        const loaded: Conversation[] = [];
        for (const item of list.items) {
          const detail = await workspaceRequest<any>(`/conversations/${item.id}`);
          loaded.push({
            id: item.id,
            title: item.title,
            pinned: item.pinned,
            createdAt: Date.parse(item.updated_at),
            updatedAt: Date.parse(item.updated_at),
            messages: (detail.messages || []).map((m: any) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              createdAt: Date.parse(m.created_at),
            })),
          });
        }
        if (alive && loaded.length) {
          const current = useApp.getState().conversations;
          const byId = new Map<string, Conversation>();
          for (const c of current) byId.set(c.id, c);
          for (const c of loaded) {
            const existing = byId.get(c.id);
            byId.set(
              c.id,
              existing && existing.messages.length > c.messages.length ? existing : c
            );
          }
          setConversations(
            Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt)
          );
        }
      } catch {
        /* local history remains available if server sync is temporarily unavailable */
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.id, isGuest, setConversations]);

  const clearResetUrl = () => {
    setResetToken(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
    }
  };

  const handleGenerateImage = async (prompt: string) => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;

    const store = useApp.getState() as any;
    let activeId: string | undefined = store.activeId || store.activeConversationId;
    let conversations: Conversation[] = store.conversations || [];

    if (!activeId && typeof store.createConversation === 'function') {
      const created = await store.createConversation();
      activeId = created?.id || (useApp.getState() as any).activeId;
      conversations = (useApp.getState() as any).conversations || [];
    }

    const userMsg: any = {
      id: crypto.randomUUID(),
      role: 'user',
      content: `🎨 Image prompt: ${cleanPrompt}`,
      createdAt: Date.now(),
    };

    const pendingAssistantId = crypto.randomUUID();
    const pendingMsg: any = {
      id: pendingAssistantId,
      role: 'assistant',
      content: 'Generating image…',
      createdAt: Date.now(),
    };

    if (activeId) {
      store.setConversations(
        conversations.map((c: any) =>
          c.id === activeId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: [...(c.messages || []), userMsg, pendingMsg],
              }
            : c
        )
      );
    }

    const updateAssistantMessage = (patch: Record<string, any>) => {
      if (!activeId) return;
      const latestState = useApp.getState() as any;
      const currentConvs: Conversation[] = latestState.conversations || [];
      latestState.setConversations(
        currentConvs.map((c: any) =>
          c.id === activeId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: (c.messages || []).map((m: any) =>
                  m.id === pendingAssistantId ? { ...m, ...patch } : m
                ),
              }
            : c
        )
      );
    };

    try {
      const res = await workspaceRequest<{ image_url?: string; image_base64?: string }>(
        '/images/generate',
        {
          method: 'POST',
          body: JSON.stringify({ prompt: cleanPrompt }),
        }
      );

      const imgSrc = res.image_base64 || res.image_url;
      if (!imgSrc) {
        updateAssistantMessage({
          content: 'Image endpoint se koi image data nahi mila. Kripya dobara try karein.',
        });
        return;
      }

      updateAssistantMessage({
        content: `Generated image for: "${cleanPrompt}"`,
        imageUrl: imgSrc,
      });
    } catch (err: any) {
      updateAssistantMessage({
        content:
          err?.message ||
          'Image generate nahi ho saki. Backend me /api/v1/images/generate aur GEMINI_API_KEY check karein.',
      });
    }
  };

  const handleLogout = () => {
    setAccessToken(null);
    setUser(null);
    clearResetUrl();
    setAuthOpen(true);
  };

  const handleClearHistory = () => {
    localStorage.removeItem('chat_history');
    setConversations([]);
  };

  const handleResetPassword = async () => {
    if (isGuest || !user?.email) {
      alert('Guest mode mein password reset available nahi hai. Kripya pehle login karein.');
      return;
    }

    try {
      const res = await requestPasswordReset(user.email);
      alert(res.message || `Password reset link ${user.email} par bhej diya gaya hai.`);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('not found') || msg.includes('404')) {
        alert(
          `Backend par reset-password endpoint (/auth/reset-password-request) nahi mila. Email (${user.email}) par link bhejne ke liye backend route aur mail config add karein.`
        );
      } else {
        alert(msg || 'Password reset request bhejne mein dikkat aayi.');
      }
    }
  };

  const handleDeleteAccount = async () => {
    const confirmed = window.confirm(
      'Kya aap waqai apna account aur saara data permanently delete karna chahte hain?'
    );
    if (!confirmed) return;

    try {
      if (!isGuest) {
        await workspaceRequest('/auth/account', {
          method: 'DELETE',
        });
      }
    } catch {
      /* Agar backend route alag hai ya offline hai toh bhi local session/data clear karein */
    }

    localStorage.removeItem('chat_history');
    setConversations([]);
    setAccessToken(null);
    setUser(null);
    clearResetUrl();
    setSettingsOpen(false);
    setAuthOpen(true);
  };

  if (checking && !resetToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base text-muted">
        Loading Cognito AI…
      </div>
    );
  }

  if (!user || authOpen || resetToken) {
    return (
      <AuthPage
        {...({
          initialResetToken: resetToken ?? undefined,
          onResetComplete: () => {
            clearResetUrl();
            setAuthOpen(true);
          },
        } as any)}
        onAuthenticated={(nextUser: User) => {
          const token =
            typeof window !== 'undefined'
              ? localStorage.getItem('cognito_access_token')
              : null;
          setAccessToken(token);
          setUser(nextUser);
          setAuthOpen(false);
          clearResetUrl();
        }}
      />
    );
  }

  return (
    <div className="flex h-full">
      <Sidebar
        user={user}
        isGuest={isGuest}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={handleLogout}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar user={user} onLogout={handleLogout} />
        <ChatArea {...({ onGenerateImage: handleGenerateImage } as any)} />
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onClearHistory={handleClearHistory}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
        onResetPassword={handleResetPassword}
        user={{
          name:
            (user as any).name ||
            (user as any).display_name ||
            (user as any).full_name ||
            (user as any).username ||
            user.email?.split('@')[0] ||
            (isGuest ? 'Guest User' : 'User'),
          email: user.email || 'user@example.com',
        }}
      />
    </div>
  );
}