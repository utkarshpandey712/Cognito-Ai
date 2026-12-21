import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamChat } from '../lib/api';

const enc = new TextEncoder();
const sseResponse = (chunks: string[]) =>
  new Response(new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const args = () => ({ provider: 'openai', model: 'm', messages: [{ role: 'user' as const, content: 'hi' }], signal: new AbortController().signal });

afterEach(() => vi.unstubAllGlobals());

describe('streamChat', () => {
  it('parses meta, deltas split across chunks, and usage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([
      'data: {"meta":{"provider":"openai","model":"m","fallback":false,"trimmed":false}}\n\ndata: {"delta":"Hel',
      'lo"}\n\ndata: {"usage":{"input_tokens":3,"output_tokens":2,"estimated":false}}\n\ndata: [DONE]\n\n'])));
    let text = ''; let usage: unknown; let model = '';
    await streamChat({ ...args(), onToken: (t) => (text += t), onUsage: (u) => (usage = u), onMeta: (m) => (model = m.model) });
    expect(text).toBe('Hello'); expect(model).toBe('m');
    expect(usage).toEqual({ input_tokens: 3, output_tokens: 2, estimated: false });
  });

  it('throws the server error message from an error event', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(['data: {"error":{"code":"provider_auth","message":"Key rejected"}}\n\n'])));
    await expect(streamChat({ ...args(), onToken: () => {} })).rejects.toThrow('Key rejected');
  });

  it('surfaces JSON error bodies from non-200 responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'unknown_model', message: 'Model not available' } }), { status: 400 })));
    await expect(streamChat({ ...args(), onToken: () => {} })).rejects.toThrow('Model not available');
  });
});
