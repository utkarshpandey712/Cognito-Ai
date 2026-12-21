import type { ProviderCatalog, Role, UploadPdfResponse } from './types';
import { getAccessToken, refreshSession, setAccessToken } from './auth';

export interface Health { status: string; app: string; providers_configured: string[] }

const DEFAULT_API_BASE = '';

function apiUrl(path: string): string {
  const raw = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  const base = raw ? raw.replace(/\/+$/, '') : DEFAULT_API_BASE;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const j = await res.json();
    if (j?.error?.message) return String(j.error.message);
    if (typeof j?.detail === 'string') return j.detail;
  } catch { /* not JSON */ }
  if (res.status === 404) return 'Endpoint not found. Make sure the backend is up to date and running.';
  if (res.status === 429) return 'Too many requests. Please wait a moment and try again.';
  return `Server error (${res.status}).`;
}

function authHeaders(): HeadersInit {
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function fetchHealth(signal?: AbortSignal): Promise<Health> {
  const r = await fetch(apiUrl('/api/v1/health'), { signal, credentials: 'include' });
  if (!r.ok) throw new Error(await errorMessage(r));
  return r.json();
}

export async function fetchModels(refresh = false, signal?: AbortSignal): Promise<ProviderCatalog[]> {
  const r = await fetch(apiUrl(`/api/v1/models${refresh ? '?refresh=true' : ''}`), {
    signal,
    credentials: 'include',
  });
  if (!r.ok) throw new Error(await errorMessage(r));
  return (await r.json()).providers as ProviderCatalog[];
}

export async function uploadPdf(file: File, signal?: AbortSignal): Promise<UploadPdfResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const r = await fetch(apiUrl('/api/v1/upload-pdf'), {
    method: 'POST',
    signal,
    headers: { ...authHeaders() },
    body: formData,
    credentials: 'include',
  });
  if (!r.ok) throw new Error(await errorMessage(r));
  return r.json() as Promise<UploadPdfResponse>;
}

export interface StreamMeta { provider: string; model: string; fallback: boolean; trimmed: boolean }
export interface StreamUsage { input_tokens: number; output_tokens: number; estimated: boolean }

export interface StreamArgs {
  provider: string;
  model: string;
  conversationId?: string;
  messages: { role: Role; content: string }[];
  webSearch?: boolean;
  pdfContext?: string | null;
  pdfFilename?: string | null;
  imageFile?: File | null;
  imageBase64?: string | null;
  mimeType?: string | null;
  signal: AbortSignal;
  onToken: (t: string) => void;
  onMeta?: (m: StreamMeta) => void;
  onUsage?: (u: StreamUsage) => void;
}

/**
 * POST /api/v1/chat/stream -> text/event-stream. Events (one JSON object per `data:` line):
 *   {"meta":{provider,model,fallback,trimmed}} {"delta":"..."} {"usage":{...}} {"done":{...}}
 *   {"error":{code,message}}   and finally   [DONE]
 */
export async function streamChat({
  provider,
  model,
  conversationId,
  messages,
  webSearch = false,
  pdfContext = null,
  pdfFilename = null,
  imageFile = null,
  imageBase64 = null,
  mimeType = null,
  signal,
  onToken,
  onMeta,
  onUsage,
}: StreamArgs): Promise<void> {
  let finalImageBase64: string | null = imageBase64;
  let finalMimeType: string | null = mimeType;

  if (imageFile) {
    finalImageBase64 = await fileToDataUrl(imageFile);
    finalMimeType = imageFile.type || 'image/png';
  }

  const bodyPayload = JSON.stringify({
    provider,
    model,
    messages,
    conversation_id: conversationId ?? null,
    web_search: Boolean(webSearch),
    pdf_context: pdfContext ?? null,
    pdf_filename: pdfFilename ?? null,
    image_base64: finalImageBase64 ?? null,
    mime_type: finalMimeType ?? null,
  });

  const request = () =>
    fetch(apiUrl('/api/v1/chat/stream'), {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...authHeaders(),
      },
      body: bodyPayload,
      credentials: 'include',
    });

  let res = await request();
  if (res.status === 401) {
    try {
      const session = await refreshSession();
      setAccessToken(session.access_token);
      res = await request();
    } catch {
      setAccessToken(null);
    }
  }
  if (!res.ok || !res.body) throw new Error(await errorMessage(res));

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    const events = buf.split('\n\n');
    buf = events.pop() ?? '';
    for (const ev of events) {
      for (const line of ev.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        let j: any;
        try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new Error(typeof j.error === 'string' ? j.error : String(j.error.message ?? 'Unknown error'));
        if (j.meta) onMeta?.(j.meta);
        if (j.usage) onUsage?.(j.usage);
        if (j.delta) onToken(String(j.delta));
      }
    }
  }
}

export async function workspaceRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const buildHeaders = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };

  let response = await fetch(apiUrl(`/api/v1${normalizedPath}`), {
    ...init,
    headers: buildHeaders(getAccessToken()),
    credentials: 'include',
  });

  if (response.status === 401) {
    try {
      const session = await refreshSession();
      setAccessToken(session.access_token);
      response = await fetch(apiUrl(`/api/v1${normalizedPath}`), {
        ...init,
        headers: buildHeaders(session.access_token),
        credentials: 'include',
      });
    } catch {
      setAccessToken(null);
    }
  }

  if (!response.ok) throw new Error(await errorMessage(response));
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}