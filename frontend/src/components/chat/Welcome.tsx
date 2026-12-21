import { motion } from 'framer-motion';
import { Bug, FileText, Lightbulb, PenLine } from 'lucide-react';
import { greeting } from '../../lib/utils';
import { sendMessage } from '../../hooks/useChat';

const SUGGESTIONS = [
  { icon: Lightbulb, title: 'Explain a concept', prompt: 'Explain how transformers work in simple terms.' },
  { icon: Bug, title: 'Debug code', prompt: 'Help me debug a Python IndexError: list index out of range.' },
  { icon: PenLine, title: 'Draft something', prompt: 'Draft a polite email asking for a deadline extension.' },
  { icon: FileText, title: 'Plan a project', prompt: 'Create a 4-week study plan for learning FastAPI.' },
];

export function Welcome() {
  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 text-center">
      <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="text-4xl font-semibold tracking-tight md:text-5xl">
        {greeting()}, <span className="gradient-text">there</span>
      </motion.h1>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }} className="mt-3 text-muted">How can Cognito help you today?</motion.p>
      <div className="mt-10 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map((s, i) => (
          <motion.button key={s.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.06 }}
            whileHover={{ y: -2 }} onClick={() => sendMessage(s.prompt)}
            className="rounded-2xl border border-line bg-panel/70 p-4 text-left backdrop-blur transition hover:border-accent/60">
            <s.icon size={18} className="text-accent" />
            <div className="mt-2 font-medium">{s.title}</div>
            <div className="mt-0.5 line-clamp-2 text-sm text-muted">{s.prompt}</div>
          </motion.button>
        ))}
      </div>
    </div>
  );
}
