
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Conversation, Message, ProviderCatalog, Theme } from '../lib/types';
import { uid } from '../lib/utils';

const NEW_TITLE = 'New chat';

export interface ComposerContext {
  webSearch: boolean;
  pdfContext: string | null;
  pdfFilename: string | null;
  imageFile: File | null;
}

const DEFAULT_COMPOSER_CONTEXT: ComposerContext = {
  webSearch: false,
  pdfContext: null,
  pdfFilename: null,
  imageFile: null,
};

interface State {
  theme: Theme;
  provider: string;
  model: string;
  catalog: ProviderCatalog[] | null;
  catalogLoading: boolean;
  catalogError: string | null;
  conversations: Conversation[];
  activeId: string | null;
  sidebarOpen: boolean;
  query: string;
  searchTick: number;
  streamingId: string | null;
  composerContext: ComposerContext;

  toggleTheme: () => void;
  setModel: (provider: string, model: string) => void;
  setCatalog: (c: ProviderCatalog[]) => void;
  setCatalogState: (p: { loading?: boolean; error?: string | null }) => void;
  setConversations: (items: Conversation[]) => void;
  newChat: () => string;
  select: (id: string) => void;
  remove: (id: string) => void;
  togglePin: (id: string) => void;
  setQuery: (q: string) => void;
  setSidebar: (b: boolean) => void;
  focusSearch: () => void;
  setStreaming: (id: string | null) => void;
  setComposerContext: (patch: Partial<ComposerContext>) => void;
  clearComposerContext: () => void;
  clearConversations: () => void;
  addMessage: (cid: string, m: Message) => void;
  updateMessage: (cid: string, mid: string, patch: Partial<Message>) => void;
  appendToMessage: (cid: string, mid: string, text: string) => void;
  truncate: (cid: string, mid: string, inclusive: boolean) => void;
}

const sortByRecent = (items: Conversation[]) =>
  [...items].sort((a, b) => b.updatedAt - a.updatedAt);

const mapConv = (
  s: State,
  cid: string,
  fn: (c: Conversation) => Conversation,
  shouldSort = false
) => {
  const next = s.conversations.map((c) =>
    c.id === cid ? { ...fn(c), updatedAt: Date.now() } : c
  );
  return shouldSort ? sortByRecent(next) : next;
};

export const useApp = create<State>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      provider: '',
      model: '',
      catalog: null,
      catalogLoading: false,
      catalogError: null,
      conversations: [],
      activeId: null,
      sidebarOpen: false,
      query: '',
      searchTick: 0,
      streamingId: null,
      composerContext: { ...DEFAULT_COMPOSER_CONTEXT },

      toggleTheme: () =>
        set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),

      setModel: (provider, model) => set({ provider, model }),

      setCatalogState: (p) =>
        set((s) => ({
          catalogLoading: p.loading ?? s.catalogLoading,
          catalogError: p.error === undefined ? s.catalogError : p.error,
        })),

      setCatalog: (catalog) =>
        set((s) => {
          const valid = catalog.some(
            (p) =>
              p.ok &&
              p.id === s.provider &&
              p.models.some((m) => m.id === s.model)
          );

          let { provider, model } = s;

          if (!valid) {
            const first = catalog.find((p) => p.ok && p.models.length > 0);
            provider = first?.id ?? '';
            model = first
              ? first.models.find((m) => m.id === first.default_model)?.id ??
                first.models[0].id
              : '';
          }

          return {
            catalog,
            catalogLoading: false,
            catalogError: null,
            provider,
            model,
          };
        }),

      setConversations: (items) =>
        set((s) => {
          const sorted = sortByRecent(items);
          const hasActive =
            s.activeId && sorted.some((c) => c.id === s.activeId);

          return {
            conversations: sorted,
            activeId: hasActive ? s.activeId : (sorted[0]?.id ?? null),
          };
        }),

      newChat: () => {
        const { conversations, activeId } = get();
        const cur = conversations.find((c) => c.id === activeId);

        if (cur && cur.messages.length === 0) return cur.id;

        const c: Conversation = {
          id: uid(),
          title: NEW_TITLE,
          messages: [],
          pinned: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        set({
          conversations: sortByRecent([c, ...conversations]),
          activeId: c.id,
        });

        return c.id;
      },

      select: (id) => set({ activeId: id, sidebarOpen: false }),

      remove: (id) =>
        set((s) => {
          const conversations = s.conversations.filter((c) => c.id !== id);

          return {
            conversations,
            activeId: s.activeId === id ? null : s.activeId,
          };
        }),

      togglePin: (id) =>
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id === id ? { ...c, pinned: !c.pinned } : c
          ),
        })),

      setQuery: (query) => set({ query }),
      setSidebar: (sidebarOpen) => set({ sidebarOpen }),

      focusSearch: () =>
        set((s) => ({
          searchTick: s.searchTick + 1,
          sidebarOpen: true,
        })),

      setStreaming: (streamingId) => set({ streamingId }),

      setComposerContext: (patch) =>
        set((s) => ({
          composerContext: { ...s.composerContext, ...patch },
        })),

      clearComposerContext: () =>
        set({ composerContext: { ...DEFAULT_COMPOSER_CONTEXT } }),

      clearConversations: () =>
        set({
          conversations: [],
          activeId: null,
          streamingId: null,
          composerContext: { ...DEFAULT_COMPOSER_CONTEXT },
        }),

      addMessage: (cid, m) =>
        set((s) => ({
          conversations: mapConv(
            s,
            cid,
            (c) => ({
              ...c,
              messages: [...c.messages, m],
              title:
                c.title === NEW_TITLE && m.role === 'user'
                  ? m.content.trim().slice(0, 40) || NEW_TITLE
                  : c.title,
            }),
            true
          ),
        })),

      updateMessage: (cid, mid, patch) =>
        set((s) => ({
          conversations: mapConv(s, cid, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === mid ? { ...m, ...patch } : m
            ),
          })),
        })),

      appendToMessage: (cid, mid, text) =>
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id !== cid
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === mid ? { ...m, content: m.content + text } : m
                  ),
                }
          ),
        })),

      truncate: (cid, mid, inclusive) =>
        set((s) => ({
          conversations: mapConv(s, cid, (c) => {
            const i = c.messages.findIndex((m) => m.id === mid);

            return i < 0
              ? c
              : {
                  ...c,
                  messages: c.messages.slice(0, inclusive ? i : i + 1),
                };
          }),
        })),
    }),
    {
      name: 'cognito-ui',
      version: 3,

      

migrate: (persisted: unknown, _version: number): Partial<State> => {
  const p = (persisted ?? {}) as Partial<State>;

  return {
    ...p,
    conversations: [],
    activeId: null,
  };
},

      partialize: (s) => ({
        theme: s.theme,
        provider: s.provider,
        model: s.model,
        conversations: s.conversations,
        activeId: s.activeId,
      }),
    }
  )
);

