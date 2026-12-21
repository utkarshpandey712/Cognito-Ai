import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Download, Pencil, RefreshCw } from 'lucide-react';
import type { Message } from '../../lib/types';
import { formatTime } from '../../lib/utils';
import { editMessage, regenerate } from '../../hooks/useChat';
import { useApp } from '../../store/useApp';
import { CopyButton } from '../ui/CopyButton';
import { Markdown } from './Markdown';

function CognitoAvatar() {
  const [logoMissing, setLogoMissing] = useState(false);

  if (logoMissing) {
    return (
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent2 to-accent text-white shadow-sm shadow-accent/25">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
          <circle cx="12" cy="12" r="2.1" fill="currentColor" />
          <path
            d="M16.2 7.8A6 6 0 1 0 16.2 16.2"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M18.6 5.4A9.3 9.3 0 1 0 18.6 18.6"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <img
      src="/cognito-logo.png"
      alt="Cognito AI"
      onError={() => setLogoMissing(true)}
      className="mt-1 h-8 w-8 shrink-0 rounded-xl object-cover shadow-sm shadow-accent/25"
    />
  );
}

export function MessageView({ cid, msg, isLast }: { cid: string; msg: Message; isLast: boolean }) {
  const streaming = useApp((s) => s.streamingId !== null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);
  const isUser = msg.role === 'user';
  const live = streaming && isLast && !isUser;
  const imageSrc = (msg as any).imageUrl as string | undefined;

  const handleDownloadImage = () => {
    if (!imageSrc) return;
    const link = document.createElement('a');
    link.href = imageSrc;
    link.download = `cognito-image-${msg.id.slice(0, 8)}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`group flex gap-3 ${isUser ? 'justify-end' : ''}`}
    >
      {!isUser && <CognitoAvatar />}
      <div className={`min-w-0 ${isUser ? 'max-w-[85%]' : 'flex-1'}`}>
        {isUser && editing ? (
          <div className="rounded-2xl border border-line bg-panel p-3">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              className="w-full resize-none bg-transparent text-[15px] text-[#f5f5f4] outline-none"
            />
            <div className="mt-2 flex justify-end gap-2 text-sm">
              <button
                type="button"
                className="rounded-lg px-3 py-1 text-muted hover:bg-elev"
                onClick={() => {
                  setEditing(false);
                  setDraft(msg.content);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg border border-line bg-[#1c1917] px-3 py-1 text-[#f5f5f4] hover:bg-[#292524]"
                onClick={() => {
                  setEditing(false);
                  editMessage(cid, msg.id, draft);
                }}
              >
                Save & resend
              </button>
            </div>
          </div>
        ) : isUser ? (
          <div className="whitespace-pre-wrap rounded-2xl rounded-tr-md border border-line bg-[#1c1917] px-4 py-2.5 text-[15px] text-[#f5f5f4] shadow-sm">
            {msg.content}
          </div>
        ) : msg.error ? (
          <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{msg.content}</span>
          </div>
        ) : imageSrc ? (
          <div className="space-y-3">
            {msg.content && <Markdown>{msg.content}</Markdown>}
            <div className="relative inline-block max-w-md overflow-hidden rounded-2xl border border-line bg-panel shadow-lg">
              <img
                src={imageSrc}
                alt={msg.content || 'Generated image'}
                className="block max-h-[420px] w-full object-contain"
              />
              <div className="flex items-center justify-between border-t border-line bg-base/80 px-3 py-2 text-xs text-muted">
                <span>AI Generated Image</span>
                <button
                  type="button"
                  onClick={handleDownloadImage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-elev px-2.5 py-1 font-medium text-main hover:brightness-110"
                >
                  <Download size={13} />
                  Download
                </button>
              </div>
            </div>
          </div>
        ) : msg.content ? (
          <Markdown>{msg.content}</Markdown>
        ) : (
          <div className="flex gap-1 py-3" aria-label="Thinking">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-2 w-2 animate-pulse rounded-full bg-muted"
                style={{ animationDelay: `${i * 150}ms` }}
              />
            ))}
          </div>
        )}

        {!editing && (
          <div className={`mt-1 flex items-center gap-1 text-xs text-muted ${isUser ? 'justify-end' : ''}`}>
            <span>{live ? 'Generating...' : formatTime(msg.createdAt)}</span>
            {!live && (
              <span className="flex opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                {msg.content && !msg.error && <CopyButton text={msg.content} />}
                {isUser && !streaming && (
                  <button
                    type="button"
                    className="btn-icon h-8 w-8"
                    title="Edit prompt"
                    aria-label="Edit prompt"
                    onClick={() => setEditing(true)}
                  >
                    <Pencil size={15} />
                  </button>
                )}
                {!isUser && isLast && !streaming && !imageSrc && (
                  <button
                    type="button"
                    className="btn-icon h-8 w-8"
                    title="Regenerate"
                    aria-label="Regenerate"
                    onClick={() => regenerate(cid, msg.id)}
                  >
                    <RefreshCw size={15} />
                  </button>
                )}
              </span>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
