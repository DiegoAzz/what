"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Send } from "lucide-react";
import { changeChatHandoff, type ChatHandoffAction } from "@/lib/chat-media-types";
import ChatCallControl from "@/components/ChatCallControl";
import { ChatVoiceNote, VoiceNoteComposer } from "@/components/ChatVoiceNote";
import type { TableChatMessage } from "@/lib/storefront-channel";

type Chat = { faq: string; messages: TableChatMessage[]; advisorWaiting: boolean; advisorReady: boolean };

export default function TableChat({ api, open, onUnread }: { api: string; open: boolean; onUnread: () => void }) {
  const [chat, setChat] = useState<Chat | null>(null);
  const media = `${api}/media`;
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [changingHandoff, setChangingHandoff] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [sent, setSent] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const sending = useRef(false);
  const sendVersion = useRef(0);
  const lastReply = useRef<string | null>(null);
  const pending = useRef<{ text: string; requestId: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      const version = sendVersion.current;
      try {
        if (sending.current || document.visibilityState === "hidden") return;
        const response = await fetch(api, { cache: "no-store", signal: controller.signal });
        if (response.status === 404) {
          if (!controller.signal.aborted) setUnavailable(true);
          return;
        }
        if (!response.ok) throw new Error("No se pudo abrir el chat.");
        const data: Chat = await response.json();
        if (controller.signal.aborted || version !== sendVersion.current || sending.current) return;
        const newestReply = data.messages.slice().reverse().find((message) => message.sender === "human")?.id;
        if (!open && newestReply && newestReply !== lastReply.current) onUnread();
        lastReply.current = newestReply ?? null;
        setChat(data);
        setUnavailable(false);
        setLoadError("");
      } catch {
        if (!controller.signal.aborted) setLoadError("No se pudo actualizar el chat. Volveremos a intentar en unos segundos.");
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, open ? 3500 : 5500);
      }
    }
    timer = window.setTimeout(refresh, 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [api, open, onUnread]);

  const newestId = chat?.messages.at(-1)?.id;
  useEffect(() => {
    const list = scroll.current;
    if (open && list && stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [newestId, open]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !chat || unavailable || sending.current) return;
    sending.current = true;
    ++sendVersion.current;
    setBusy(true);
    setSent(false);
    setSendError("");
    const submission = pending.current?.text === text ? pending.current : { text, requestId: crypto.randomUUID() };
    pending.current = submission;
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo enviar tu pregunta.");
      const message: TableChatMessage = data.message;
      stickToBottom.current = true;
      setChat((current) => current && !current.messages.some(({ id }) => id === message.id)
        ? { ...current, messages: [...current.messages, message].slice(-100) }
        : current);
      pending.current = null;
      setDraft("");
      setSent(true);
    } catch (error) {
      setSendError(error instanceof Error && error.name === "Error" ? error.message : "No se pudo enviar tu pregunta. Inténtalo de nuevo.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function refreshMediaChat() {
    const version = ++sendVersion.current;
    try {
      const response = await fetch(api, { cache: "no-store" });
      if (!response.ok) return;
      const data: Chat = await response.json();
      if (version !== sendVersion.current) return;
      stickToBottom.current = true;
      setChat(data);
    } catch {
      // The regular poll will load the sent note.
    }
  }

  async function changeHandoff(action: ChatHandoffAction) {
    if (changingHandoff) return;
    setChangingHandoff(true);
    setSendError("");
    try {
      await changeChatHandoff(media, action);
      await refreshMediaChat();
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : "No se pudo actualizar la atención.");
    } finally {
      setChangingHandoff(false);
    }
  }

  return (
    <section hidden={!open} aria-label="Chat de la mesa" className="mx-auto max-w-2xl px-3 py-4 sm:px-5">
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <header className="flex items-end justify-between gap-3 border-b border-stone-200 p-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-emerald-950">Chat de la mesa</h2>
            <p className="mt-1 text-sm text-stone-600">Si tienes una duda sobre el menú o tu pedido, comunícate con el personal.</p>
          </div>
          {open && chat?.advisorReady && !unavailable && <ChatCallControl key={media} endpoint={media} participant="customer" />}
        </header>
        {!unavailable && chat && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-1.5 text-xs">
            {chat.advisorReady || chat.advisorWaiting ? (
              <>
                <span role="status" className="text-stone-600">{chat.advisorReady ? "Atención con asesor" : "Esperando que un asesor acepte"}</span>
                <button type="button" className="min-h-8 font-semibold text-emerald-800 underline underline-offset-2" disabled={changingHandoff} onClick={() => void changeHandoff("handoff-end")}>
                  {chat.advisorReady ? "Finalizar atención" : "Cancelar solicitud"}
                </button>
              </>
            ) : <button type="button" className="ml-auto min-h-8 font-semibold text-emerald-800 underline underline-offset-2" disabled={changingHandoff} onClick={() => void changeHandoff("handoff-request")}>Hablar con un asesor</button>}
          </div>
        )}
        {!unavailable && chat?.faq && (
          <details className="group border-b border-stone-200 bg-emerald-50 px-4 text-sm text-emerald-950">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold">
              Preguntas frecuentes <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p className="pb-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{chat.faq}</p>
          </details>
        )}
        <div
          ref={scroll}
          role="log"
          aria-label="Mensajes de la mesa"
          onScroll={(event) => {
            const list = event.currentTarget;
            stickToBottom.current = list.scrollHeight - list.clientHeight - list.scrollTop < 64;
          }}
          className="max-h-[min(48dvh,28rem)] min-h-28 space-y-2.5 overflow-y-auto overscroll-contain bg-stone-50 p-3 sm:p-4"
        >
          {chat?.messages.map(({ id, sender, content, msg_type }) => (
            <div key={id} className={`flex ${sender === "customer" ? "justify-end" : "justify-start"}`}>
              <div className={`min-w-0 max-w-[90%] rounded-xl px-3 py-2 text-sm ${sender === "customer" ? "bg-emerald-900 text-white" : "border border-stone-200 bg-white text-stone-900"}`}>
                <span className={`block text-xs font-semibold ${sender === "customer" ? "text-emerald-100" : "text-emerald-800"}`}>{sender === "customer" ? "Tú" : "Personal del local"}</span>
                <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
                {msg_type === "audio" && <ChatVoiceNote endpoint={media} id={id} />}
              </div>
            </div>
          ))}
          {!chat && !unavailable && !loadError && <p className="text-sm text-stone-600">Abriendo el chat…</p>}
        </div>
        <form onSubmit={send} className="relative border-t border-stone-200 p-3">
          {unavailable && <p className="mb-2 text-sm text-red-800" role="alert">El chat de esta mesa no está disponible.</p>}
          {!unavailable && (sendError || loadError) && <p className="mb-2 text-sm text-red-800" role="alert">{sendError || loadError}</p>}
          {sent && <p className="sr-only" role="status">Pregunta enviada al personal.</p>}
          <div className="flex items-end gap-2">
            <input
              aria-label="Tu pregunta"
              name="question"
              placeholder="Escribe tu pregunta"
              value={draft}
              maxLength={1000}
              onChange={(event) => setDraft(event.target.value)}
              readOnly={busy}
              disabled={unavailable}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-stone-300 px-3 text-base focus-visible:outline-emerald-700"
            />
            {open && chat?.advisorReady && <VoiceNoteComposer key={media} endpoint={media} disabled={unavailable || busy || changingHandoff} onSent={() => { void refreshMediaChat(); }} />}
            <button type="submit" aria-label="Enviar pregunta" disabled={!chat || unavailable || busy || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-900 text-white disabled:opacity-45">
              <Send className="size-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
