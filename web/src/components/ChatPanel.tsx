import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Loader2, MessageSquareText, SendHorizontal, X, Eraser } from 'lucide-react';
import clsx from 'clsx';
import { api, ApiError } from '../lib/api';

interface Msg { role: 'user' | 'assistant'; content: string }

const SUGGESTIONS = [
  '¿Qué recursos puedo eliminar hoy y cuánto ahorro?',
  '¿Por qué cambió el gasto respecto al mes pasado?',
  'Resume el mes en 5 puntos para gerencia',
  '¿Qué ambiente gasta más y en qué servicios?',
];

function Markdown({ text }: { text: string }) {
  return (
    <div className="chat-md space-y-2 text-sm leading-relaxed [&_li]:ml-4 [&_ol]:list-decimal [&_table]:w-full [&_table]:text-xs [&_td]:border-b [&_td]:border-line [&_td]:py-1 [&_td]:pr-2 [&_th]:pr-2 [&_th]:text-left [&_ul]:list-disc">
      {/* Sin imágenes ni enlaces externos: el texto del modelo podría intentar filtrar datos a otro sitio. */}
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{ a: ({ children, href }) => (href?.startsWith('/') ? <a href={href} className="underline">{children}</a> : <span>{children}</span>) }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export function ChatPanel() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [msgs, pending, reduce]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || pending) return;
    const next: Msg[] = [...msgs, { role: 'user', content }];
    setMsgs(next);
    setInput('');
    setError(null);
    setPending(true);
    try {
      const r = await api<{ reply: string }>('/api/chat', { method: 'POST', body: JSON.stringify({ messages: next }) });
      setMsgs([...next, { role: 'assistant', content: r.reply }]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo contactar al asistente');
    } finally {
      setPending(false);
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-accent px-4 py-3 font-semibold text-accent-ink shadow-lg shadow-black/30 lg:bottom-6 lg:right-6"
        >
          <MessageSquareText className="size-5" aria-hidden />
          Preguntar a la IA
        </button>
      )}
      <AnimatePresence>
        {open && (
          <motion.section
            role="dialog"
            aria-label="Asistente FinOps"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 24 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-x-2 bottom-2 top-16 z-50 flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-black/40 sm:inset-x-auto sm:right-6 sm:top-auto sm:bottom-6 sm:h-[min(42rem,85dvh)] sm:w-[28rem]"
          >
            <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <p className="font-display font-semibold">Asistente FinOps</p>
                <p className="text-xs text-muted">Responde con los datos del tablero · Groq</p>
              </div>
              <div className="flex">
                {msgs.length > 0 && (
                  <button type="button" onClick={() => { setMsgs([]); setError(null); }} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text" aria-label="Nueva conversación">
                    <Eraser className="size-4" />
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text" aria-label="Cerrar asistente">
                  <X className="size-4" />
                </button>
              </div>
            </header>

            <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
              {msgs.length === 0 && (
                <div>
                  <p className="text-sm text-muted">Pregunta sobre costos, ambientes, ahorro o recursos sin uso. La IA solo ve el resumen del tablero, no tus credenciales.</p>
                  <div className="mt-4 flex flex-col gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} type="button" onClick={() => void send(s)} className="rounded-xl border border-line px-3 py-2 text-left text-sm hover:bg-surface-2">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={i} className={clsx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                  <div className={clsx('max-w-[90%] rounded-2xl px-3.5 py-2.5', m.role === 'user' ? 'bg-accent text-accent-ink' : 'bg-surface-2')}>
                    {m.role === 'user' ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <Markdown text={m.content} />}
                  </div>
                </div>
              ))}
              {pending && (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Analizando el tablero…
                </p>
              )}
              {error && (
                <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}
            </div>

            <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-line p-3">
              <label className="sr-only" htmlFor="chat-input">Tu pregunta</label>
              <textarea
                id="chat-input"
                ref={inputRef}
                rows={1}
                maxLength={2000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKey}
                placeholder="Escribe tu pregunta…"
                className="max-h-32 min-h-10 flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <button type="submit" disabled={pending || !input.trim()} className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-ink disabled:opacity-40" aria-label="Enviar">
                <SendHorizontal className="size-4" />
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}
