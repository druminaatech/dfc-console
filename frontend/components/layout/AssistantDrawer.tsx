'use client'

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { Sparkles, X, ArrowUp, SquarePen, Copy, Check, RotateCcw, ArrowRight, AlertCircle, CalendarClock, Wallet, FileText, Users } from 'lucide-react'
import { chatApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'

type Tone = 'red' | 'amber' | 'green' | 'violet' | 'sky'
interface Reply { text: string; stats?: { label: string; value: string; tone?: Tone }[]; links?: { label: string; href: string }[]; followUps?: string[] }
interface Message { id: string; role: 'user' | 'bot'; content: string; reply?: Reply; error?: boolean; retryText?: string }

const MAX = 1000

// Starters on the empty screen; one ending in "…" is put in the box to finish instead of being sent
const STARTERS: { group: string; icon: typeof Wallet; items: string[] }[] = [
  { group: 'EMIs', icon: CalendarClock, items: ['Overdue EMIs', 'Due today'] },
  { group: 'Money', icon: Wallet, items: ["Today's collection", "This month's collection"] },
  { group: 'Loans', icon: FileText, items: ['Pending approvals', 'Loan summary'] },
  { group: 'Customers', icon: Users, items: ['Find customer …'] },
]

const TONE: Record<Tone, string> = {
  red: 'bg-rose-50 text-rose-700 ring-rose-100',
  amber: 'bg-amber-50 text-amber-700 ring-amber-100',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  violet: 'bg-violet-50 text-violet-700 ring-violet-100',
  sky: 'bg-sky-50 text-sky-700 ring-sky-100',
}

// Replies use **bold** and new lines; render them without a markdown library
function RichText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>)}</>
}

function BotAvatar() {
  return <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--accent-fill)] text-white shadow-sm"><Sparkles size={14} aria-hidden /></span>
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" aria-label={done ? 'Copied' : 'Copy answer'} title="Copy"
      onClick={() => navigator.clipboard?.writeText(text.replace(/\*\*/g, '')).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }).catch(() => {})}
      className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
      {done ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
    </button>
  )
}

interface AssistantDrawerProps { open: boolean; onClose: () => void }

export function AssistantDrawer({ open, onClose }: AssistantDrawerProps) {
  const router = useRouter()
  const firstName = useAuthStore(s => s.user?.name?.split(' ')[0])
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [historyFailed, setHistoryFailed] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [confirmNew, setConfirmNew] = useState(false)
  const loadedRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => setMounted(true), [])

  // Load the saved conversation the first time the panel opens
  useEffect(() => {
    if (!open || loadedRef.current) return
    loadedRef.current = true
    setHistoryFailed(false)
    chatApi.getHistory()
      .then((data: { messages: Message[] }) => setMessages(data.messages ?? []))
      .catch(() => { loadedRef.current = false; setHistoryFailed(true) })
  }, [open])

  // Escape closes (unless a dialog is open on top), the page behind doesn't scroll, the box gets focus
  useEffect(() => {
    if (!open) return
    // The panel is a modal itself, so only another modal on top (the confirm) should take Escape
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && document.querySelectorAll('[role=dialog][aria-modal=true]').length <= 1 && onClose()
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const t = setTimeout(() => inputRef.current?.focus(), 300)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; clearTimeout(t) }
  }, [open, onClose])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, loading])

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || loading) return
    if (content.endsWith('…')) { setInput(content.replace(/\s*…$/, ' ')); inputRef.current?.focus(); return }
    const tempId = `tmp-${Date.now()}`
    // A retry replaces the failed attempt instead of stacking another copy
    setMessages(prev => [...prev.filter(m => !(m.error && m.retryText === content)), { id: tempId, role: 'user', content }])
    setInput('')
    setLoading(true)
    try {
      const { userMsg, botMsg } = await chatApi.sendMessage(content)
      setMessages(prev => [...prev.filter(m => m.id !== tempId), userMsg, botMsg])
    } catch (e) {
      setMessages(prev => [...prev.filter(m => m.id !== tempId), { id: tempId, role: 'user', content },
        { id: `err-${Date.now()}`, role: 'bot', content: e instanceof Error && e.message ? e.message : 'Something went wrong.', error: true, retryText: content }])
    } finally {
      setLoading(false)
      inputRef.current?.focus()
    }
  }

  const newChat = async () => {
    setConfirmNew(false)
    setMessages([])
    setInput('')
    inputRef.current?.focus()
    try { await chatApi.clearHistory() } catch { /* the next history load shows what is left */ }
  }

  const go = (href: string) => { onClose(); router.push(href) }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input) }
  }

  const lastBot = [...messages].reverse().find(m => m.role === 'bot' && !m.error)?.id
  const iconBtn = 'grid h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:pointer-events-none'

  // Portal to body: the Topbar's backdrop-filter would otherwise become the containing block for `fixed`
  if (!mounted) return null
  return createPortal(
    <div className={`fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-slate-900/40 backdrop-blur-[2px] transition-opacity duration-300 ${open ? 'opacity-100' : 'opacity-0'}`} />

      {/* Full screen on phones, 440px panel on larger screens */}
      <aside role="dialog" aria-modal="true" aria-labelledby="assistant-title"
        className={`absolute right-0 top-0 flex h-full w-full flex-col bg-slate-50 shadow-2xl transition-transform duration-300 ease-out sm:w-[440px] sm:rounded-l-3xl sm:overflow-hidden ${open ? 'translate-x-0' : 'translate-x-full'}`}>

        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--accent-tint)] text-[var(--accent)]"><Sparkles size={18} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h2 id="assistant-title" className="text-[15px] font-semibold leading-tight text-slate-900">Ask AI</h2>
            <p className="text-xs leading-tight text-slate-500">Live answers from your loan data</p>
          </div>
          <button onClick={() => setConfirmNew(true)} disabled={!messages.length || loading} className={iconBtn} aria-label="New chat" title="New chat"><SquarePen size={18} /></button>
          <button onClick={onClose} className={iconBtn} aria-label="Close" title="Close (Esc)"><X size={19} /></button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
          {historyFailed && (
            <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              Couldn&apos;t load your earlier messages.
              <button className="font-semibold underline" onClick={() => { loadedRef.current = false; setHistoryFailed(false); chatApi.getHistory().then((d: { messages: Message[] }) => { loadedRef.current = true; setMessages(d.messages ?? []) }).catch(() => setHistoryFailed(true)) }}>Retry</button>
            </div>
          )}

          {messages.length === 0 && !loading ? (
            <div className="flex flex-col items-center pt-6 text-center animate-[fadeUp_.4s_ease-out]">
              <span className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[var(--accent-fill)] text-white shadow-lg shadow-[var(--accent)]/25"><Sparkles size={26} aria-hidden /></span>
              <h3 className="text-lg font-semibold text-slate-900">Hi{firstName ? ` ${firstName}` : ''}, what do you need?</h3>
              <p className="mb-6 mt-1 text-sm text-slate-500">Ask about EMIs, collections, loans or customers. Answers use live data from your branch.</p>
              <div className="w-full space-y-4 text-left">
                {STARTERS.map(g => (
                  <div key={g.group}>
                    <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400"><g.icon size={13} aria-hidden />{g.group}</p>
                    <div className="flex flex-wrap gap-2">
                      {g.items.map(s => (
                        <button key={s} onClick={() => send(s)}
                          className="rounded-full bg-white px-3.5 py-2 text-sm text-slate-700 shadow-sm ring-1 ring-slate-200 transition hover:text-[var(--accent)] hover:ring-[var(--accent)]">
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <ol className="space-y-5">
              {messages.map(m => m.role === 'user' ? (
                <li key={m.id} className="flex justify-end animate-[fadeUp_.25s_ease-out]">
                  <p className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[var(--accent-fill)] px-3.5 py-2.5 text-sm text-white shadow-sm">{m.content}</p>
                </li>
              ) : m.error ? (
                <li key={m.id} className="flex gap-2 animate-[fadeUp_.25s_ease-out]">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-600"><AlertCircle size={15} aria-hidden /></span>
                  <div className="rounded-2xl rounded-bl-md bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 ring-1 ring-rose-100">
                    <p>{m.content}</p>
                    {m.retryText && (
                      <button onClick={() => send(m.retryText!)} disabled={loading} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-50">
                        <RotateCcw size={12} />Try again
                      </button>
                    )}
                  </div>
                </li>
              ) : (
                <li key={m.id} className="flex gap-2 animate-[fadeUp_.25s_ease-out]">
                  <BotAvatar />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="group rounded-2xl rounded-tl-md bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-700 shadow-sm ring-1 ring-slate-200/70">
                      <p className="whitespace-pre-wrap break-words"><RichText text={m.reply?.text ?? m.content} /></p>
                      {!!m.reply?.stats?.length && (
                        <dl className="mt-3 grid grid-cols-2 gap-2">
                          {m.reply.stats.map(s => (
                            <div key={s.label} className={`rounded-xl px-3 py-2 ring-1 ${s.tone ? TONE[s.tone] : 'bg-slate-50 text-slate-700 ring-slate-100'}`}>
                              <dd className="text-base font-bold tabular-nums leading-tight">{s.value}</dd>
                              <dt className="mt-0.5 text-[11px] font-medium opacity-80">{s.label}</dt>
                            </div>
                          ))}
                        </dl>
                      )}
                      {!!m.reply?.links?.length && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {m.reply.links.map(l => (
                            <button key={l.href} onClick={() => go(l.href)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-tint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-tint-md)]">
                              {l.label}<ArrowRight size={13} aria-hidden />
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="-mb-1 -mr-1 mt-1 flex justify-end opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                        <CopyButton text={m.reply?.text ?? m.content} />
                      </div>
                    </div>
                    {m.id === lastBot && !loading && !!m.reply?.followUps?.length && (
                      <div className="flex flex-wrap gap-1.5" aria-label="Suggested questions">
                        {m.reply.followUps.map(f => (
                          <button key={f} onClick={() => send(f)} className="rounded-full bg-white px-3 py-1.5 text-xs text-slate-600 ring-1 ring-slate-200 transition hover:text-[var(--accent)] hover:ring-[var(--accent)]">{f}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}

              {loading && (
                <li className="flex gap-2 animate-[fadeUp_.25s_ease-out]" aria-label="Assistant is typing">
                  <BotAvatar />
                  <div className="flex items-center gap-1 rounded-2xl rounded-tl-md bg-white px-4 py-3.5 shadow-sm ring-1 ring-slate-200/70">
                    {[0, 150, 300].map(d => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--accent)]" style={{ animationDelay: `${d}ms` }} />)}
                  </div>
                </li>
              )}
            </ol>
          )}
        </div>

        <footer className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4">
          <form onSubmit={e => { e.preventDefault(); send(input) }}
            className="flex items-end gap-2 rounded-2xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200 transition focus-within:bg-white focus-within:ring-2 focus-within:ring-[var(--accent)]">
            <label htmlFor="assistant-input" className="sr-only">Message</label>
            <textarea id="assistant-input" ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKeyDown}
              rows={1} maxLength={MAX} placeholder="Ask about loans, EMIs, customers…"
              className="max-h-32 flex-1 resize-none bg-transparent py-1.5 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              style={{ fieldSizing: 'content' } as React.CSSProperties} />
            <button type="submit" disabled={!input.trim() || loading} aria-label="Send"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-fill)] text-white transition hover:bg-[var(--accent-fill-hover)] active:scale-95 disabled:opacity-40">
              <ArrowUp size={17} />
            </button>
          </form>
          <p className="mt-1.5 flex justify-between px-1 text-[11px] text-slate-400">
            <span>Enter to send · Shift+Enter for a new line</span>
            {input.length > MAX - 200 && <span className={input.length >= MAX ? 'text-rose-500' : ''}>{input.length}/{MAX}</span>}
          </p>
        </footer>
      </aside>

      <ConfirmDialog open={confirmNew} title="Start a new chat?" message="This conversation will be deleted. This can't be undone."
        confirmText="New chat" isDanger onConfirm={newChat} onCancel={() => setConfirmNew(false)} />

      <style>{`@keyframes fadeUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){[class*="animate-[fadeUp"]{animation:none!important}}`}</style>
    </div>,
    document.body
  )
}
