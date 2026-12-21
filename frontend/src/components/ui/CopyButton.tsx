import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyButton({ text, className = 'btn-icon h-8 w-8', label = 'Copy' }: { text: string; className?: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className={className} title={label} aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* clipboard blocked */ }
    }}>
      {ok ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
    </button>
  );
}
