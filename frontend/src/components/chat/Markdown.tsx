import { isValidElement, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import { CopyButton } from '../ui/CopyButton';

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n)
  : Array.isArray(n) ? n.map(textOf).join('')
  : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : '';

function CodeBlock({ children }: { children?: ReactNode }) {
  const cls = isValidElement(children) ? ((children.props as { className?: string }).className ?? '') : '';
  const lang = /language-(\w+)/.exec(cls)?.[1] ?? 'code';
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1 text-xs text-slate-400">
        <span className="font-mono">{lang}</span>
        <CopyButton text={textOf(children).replace(/\n$/, '')} className="btn-icon h-7 w-7 text-slate-400" label="Copy code" />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6">{children}</pre>
    </div>
  );
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}
        components={{ pre: ({ children }) => <CodeBlock>{children}</CodeBlock>, a: ({ ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
