import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import clsx from 'clsx';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Respaldo para navegadores sin permiso de portapapeles.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyButton({ text, label, copiedLabel = 'Copiado', className, variant = 'ghost' }: { text: string; label: string; copiedLabel?: string; className?: string; variant?: 'ghost' | 'primary' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        }
      }}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
        variant === 'primary' ? 'bg-accent text-accent-ink hover:opacity-90' : 'border border-line hover:bg-surface-2',
        className,
      )}
      aria-live="polite"
    >
      {done ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {done ? copiedLabel : label}
    </button>
  );
}
