
import { streamChat } from '../lib/api';
import { uid } from '../lib/utils';
import { useApp, type ComposerContext } from '../store/useApp';

export type SendMessageOptions = Partial<ComposerContext>;

type ActiveRequestPayload = {
  webSearch: boolean;
  pdfContext: string | null;
  pdfFilename: string | null;
  imageBase64: string | null;
  mimeType: string | null;
};

let controller: AbortController | null = null;

export function stopGeneration() {
  controller?.abort();
}

async function fileToBase64(
  file: File
): Promise<{ base64: string; mimeType: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image file.'));
    };

    reader.onerror = () =>
      reject(reader.error ?? new Error('Failed to read image file.'));

    reader.readAsDataURL(file);
  });

  const commaIdx = dataUrl.indexOf(',');
  return {
    base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    mimeType: (file.type || 'image/png').toLowerCase(),
  };
}

async function runAssistant(cid: string, payload: ActiveRequestPayload) {
  const st = useApp.getState();
  const conv = st.conversations.find((c) => c.id === cid);

  if (!conv || st.streamingId) return;

  const history = conv.messages
    .filter((m) => !m.error)
    .map(({ role, content }) => ({ role, content }));

  const aid = uid();

  if (!st.provider || !st.model) {
    st.addMessage(cid, {
      id: aid,
      role: 'assistant',
      createdAt: Date.now(),
      error: true,
      content:
        'No model selected. Add an API key to .env, restart the backend, then choose a model from the menu at the top.',
    });
    return;
  }

  st.addMessage(cid, {
    id: aid,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    provider: st.provider,
    model: st.model,
  });

  st.setStreaming(cid);
  controller = new AbortController();

  try {
    await streamChat({
      messages: history,
      provider: st.provider,
      model: st.model,
      conversationId: cid,
      webSearch: payload.webSearch,
      pdfContext: payload.pdfContext,
      pdfFilename: payload.pdfFilename,
      imageBase64: payload.imageBase64,
      mimeType: payload.mimeType,
      signal: controller.signal,

      onToken: (t) =>
        useApp.getState().appendToMessage(cid, aid, t),

      onMeta: (m) =>
        useApp.getState().updateMessage(cid, aid, {
          provider: m.provider,
          model: m.model,
        }),

      onUsage: (u) =>
        useApp.getState().updateMessage(cid, aid, {
          tokensIn: u.input_tokens,
          tokensOut: u.output_tokens,
        }),
    });
  } catch (e) {
    const s = useApp.getState();
    const aborted = e instanceof DOMException && e.name === 'AbortError';

    const cur = s.conversations
      .find((c) => c.id === cid)
      ?.messages.find((m) => m.id === aid);

    if (aborted) {
      if (!cur?.content) s.truncate(cid, aid, true);
    } else {
      const msg =
        e instanceof TypeError
          ? 'Cannot reach the server. Is the backend running on port 8000?'
          : e instanceof Error
            ? e.message
            : 'Unexpected chat error.';

      s.updateMessage(cid, aid, { error: true, content: msg });
    }
  } finally {
    useApp.getState().setStreaming(null);
    controller = null;
  }
}

export function sendMessage(text: string, opts?: SendMessageOptions) {
  const t = text.trim();
  const state = useApp.getState();

  if (!t || state.streamingId) return;

  const ctx = state.composerContext;
  const webSearch = opts?.webSearch ?? ctx.webSearch ?? false;
  const pdfContext =
    opts?.pdfContext !== undefined ? opts.pdfContext : ctx.pdfContext;
  const pdfFilename =
    opts?.pdfFilename !== undefined ? opts.pdfFilename : ctx.pdfFilename;
  const imageFile =
    opts?.imageFile !== undefined ? opts.imageFile : ctx.imageFile;

  const cid = state.activeId ?? state.newChat();

  const badgeParts: string[] = [];
  if (pdfFilename) badgeParts.push(`PDF: ${pdfFilename}`);
  if (imageFile) badgeParts.push(`Image: ${imageFile.name}`);
  if (webSearch) badgeParts.push('Web Search');

  const displayContent =
    badgeParts.length > 0 ? `${t}\n\n[${badgeParts.join(' • ')}]` : t;

  state.addMessage(cid, {
    id: uid(),
    role: 'user',
    content: displayContent,
    createdAt: Date.now(),
  });

  state.clearComposerContext();

  void (async () => {
    let imageBase64: string | null = null;
    let mimeType: string | null = null;

    if (imageFile) {
      try {
        const encoded = await fileToBase64(imageFile);
        imageBase64 = encoded.base64;
        mimeType = encoded.mimeType;
      } catch (err) {
        useApp.getState().addMessage(cid, {
          id: uid(),
          role: 'assistant',
          createdAt: Date.now(),
          error: true,
          content:
            err instanceof Error
              ? err.message
              : 'Failed to encode attached image.',
        });
        return;
      }
    }

    await runAssistant(cid, {
      webSearch,
      pdfContext: pdfContext ?? null,
      pdfFilename: pdfFilename ?? null,
      imageBase64,
      mimeType,
    });
  })();
}

export function regenerate(cid: string, assistantId: string) {
  if (useApp.getState().streamingId) return;

  useApp.getState().truncate(cid, assistantId, true);

  void runAssistant(cid, {
    webSearch: useApp.getState().composerContext.webSearch,
    pdfContext: null,
    pdfFilename: null,
    imageBase64: null,
    mimeType: null,
  });
}

export function editMessage(cid: string, userMsgId: string, text: string) {
  const t = text.trim();
  if (!t || useApp.getState().streamingId) return;

  const s = useApp.getState();

  s.updateMessage(cid, userMsgId, { content: t });
  s.truncate(cid, userMsgId, false);

  void runAssistant(cid, {
    webSearch: s.composerContext.webSearch,
    pdfContext: null,
    pdfFilename: null,
    imageBase64: null,
    mimeType: null,
  });
}
