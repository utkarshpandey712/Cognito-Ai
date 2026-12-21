import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store/useApp';

const msg = (id: string, role: 'user' | 'assistant', content: string) => ({ id, role, content, createdAt: 1 });

describe('conversation store', () => {
  beforeEach(() => useApp.setState({ conversations: [], activeId: null }));

  it('creates a chat and reuses an empty one', () => {
    const a = useApp.getState().newChat();
    expect(useApp.getState().newChat()).toBe(a);
    expect(useApp.getState().conversations).toHaveLength(1);
  });

  it('titles a chat from the first user message', () => {
    const id = useApp.getState().newChat();
    useApp.getState().addMessage(id, msg('1', 'user', 'Hello world'));
    expect(useApp.getState().conversations[0].title).toBe('Hello world');
  });

  it('streams tokens, truncates and pins', () => {
    const s = useApp.getState();
    const id = s.newChat();
    s.addMessage(id, msg('u', 'user', 'hi'));
    s.addMessage(id, msg('a', 'assistant', ''));
    s.appendToMessage(id, 'a', 'He'); s.appendToMessage(id, 'a', 'llo');
    expect(useApp.getState().conversations[0].messages[1].content).toBe('Hello');
    s.truncate(id, 'a', true);
    expect(useApp.getState().conversations[0].messages).toHaveLength(1);
    s.togglePin(id);
    expect(useApp.getState().conversations[0].pinned).toBe(true);
  });
});

describe('model catalog selection', () => {
  const cat = (over = {}) => ({ id: 'openai', label: 'OpenAI', configured: true, ok: true, error: null, default_model: null, models: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }], ...over });

  it('auto-selects the first working provider, preferring its default model', () => {
    useApp.setState({ provider: '', model: '' });
    useApp.getState().setCatalog([cat({ id: 'x', ok: false, models: [] }), cat({ default_model: 'b' })]);
    expect(useApp.getState().provider).toBe('openai');
    expect(useApp.getState().model).toBe('b');
  });

  it('keeps a still-valid selection and resets an invalid one', () => {
    useApp.setState({ provider: 'openai', model: 'a' });
    useApp.getState().setCatalog([cat()]);
    expect(useApp.getState().model).toBe('a');
    useApp.setState({ provider: 'openai', model: 'gone' });
    useApp.getState().setCatalog([cat()]);
    expect(useApp.getState().model).toBe('a');
  });
});
