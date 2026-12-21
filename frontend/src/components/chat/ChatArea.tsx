import { useEffect, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../../store/useApp';
import { Composer } from './Composer';
import { MessageView } from './MessageView';
import { Welcome } from './Welcome';

type ChatAreaProps = {
  onGenerateImage?: (prompt: string) => Promise<void> | void;
};

export function ChatArea({ onGenerateImage }: ChatAreaProps) {
  const conv = useApp((s) => s.conversations.find((c) => c.id === s.activeId));
  const bottom = useRef<HTMLDivElement>(null);
  const last = conv?.messages[conv.messages.length - 1];

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [conv?.id, conv?.messages.length, last?.content, (last as any)?.imageUrl]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!conv || conv.messages.length === 0 ? (
          <Welcome />
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
            <AnimatePresence initial={false}>
              {conv.messages.map((m, i) => (
                <MessageView key={m.id} cid={conv.id} msg={m} isLast={i === conv.messages.length - 1} />
              ))}
            </AnimatePresence>
            <div ref={bottom} />
          </div>
        )}
      </div>
    

      <Composer onGenerateImage={onGenerateImage} />
    </div>
  );
}
