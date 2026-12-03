"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Send, Square, Trash2 } from "lucide-react";
import { voiceNoteLimit, voiceNoteSeconds, voiceNoteUrl } from "@/lib/chat-media-types";

const audioFormats = ["audio/mp4", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"];
const iconButton = "grid size-10 shrink-0 place-items-center rounded-lg border border-current/20 hover:bg-current/5 disabled:opacity-50";

export function ChatVoiceNote({ endpoint, id }: { endpoint: string; id: string }) {
  return <audio aria-label="Nota de voz" className="mt-1 h-10 w-56 max-w-full" controls preload="none" src={voiceNoteUrl(endpoint, id)} />;
}

type Recording = { blob: Blob; url: string; id: string };
type Capture = { recorder: MediaRecorder; stream: MediaStream; timer: number };

export function VoiceNoteComposer({ endpoint, disabled, onSent }: {
  endpoint: string;
  disabled?: boolean;
  onSent?: () => void;
}) {
  const [state, setState] = useState<"idle" | "requesting" | "recording" | "draft" | "sending">("idle");
  const [draft, setDraft] = useState<Recording | null>(null);
  const [error, setError] = useState("");
  const capture = useRef<Capture | null>(null);
  const previewUrl = useRef("");
  const alive = useRef(false);
  const pending = useRef(false);
  const upload = useRef<AbortController | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      upload.current?.abort();
      const active = capture.current;
      if (active) {
        window.clearTimeout(active.timer);
        active.recorder.onstop = null;
        if (active.recorder.state !== "inactive") active.recorder.stop();
        active.stream.getTracks().forEach((track) => track.stop());
        capture.current = null;
      }
      URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  async function start() {
    if (pending.current || disabled) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Para grabar, abre el chat en HTTPS con un navegador que admita micrófono.");
      return;
    }
    const format = audioFormats.find((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!format) {
      setError("Este navegador no puede grabar notas de voz.");
      return;
    }
    pending.current = true;
    setState("requesting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream, { mimeType: format, audioBitsPerSecond: 32000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onstop = () => {
        if (capture.current?.recorder !== recorder) return;
        window.clearTimeout(capture.current.timer);
        capture.current.stream.getTracks().forEach((track) => track.stop());
        capture.current = null;
        if (!alive.current) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || format });
        if (!blob.size || blob.size > voiceNoteLimit) {
          setError(blob.size ? "La grabación supera los 2 MB." : "La grabación quedó vacía.");
          setState("idle");
          return;
        }
        const url = URL.createObjectURL(blob);
        previewUrl.current = url;
        setDraft({ blob, url, id: crypto.randomUUID() });
        setState("draft");
      };
      recorder.onerror = () => {
        if (capture.current?.recorder !== recorder) return;
        window.clearTimeout(capture.current.timer);
        capture.current.stream.getTracks().forEach((track) => track.stop());
        capture.current = null;
        setError("No se pudo completar la grabación.");
        setState("idle");
      };
      recorder.start();
      capture.current = { recorder, stream, timer: window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, voiceNoteSeconds * 1000) };
      setState("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (alive.current) {
        setError("No se pudo usar el micrófono. Revisa el permiso del navegador.");
        setState("idle");
      }
    } finally {
      pending.current = false;
    }
  }

  function discard() {
    URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = "";
    setDraft(null);
    setError("");
    setState("idle");
  }

  async function send() {
    if (!draft || upload.current || disabled) return;
    const controller = new AbortController();
    upload.current = controller;
    setState("sending");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": draft.blob.type, "X-Message-Id": draft.id },
        body: draft.blob,
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "No se pudo enviar la nota.");
      }
      if (!alive.current) return;
      discard();
      onSent?.();
    } catch (cause) {
      if (alive.current && !controller.signal.aborted) {
        setError(cause instanceof Error && cause.name === "Error" ? cause.message : "No se pudo enviar la nota. Inténtalo de nuevo.");
        setState("draft");
      }
    } finally {
      upload.current = null;
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={state === "recording" ? "Detener grabación" : "Grabar nota de voz"}
        title={state === "recording" ? "Detener grabación" : "Grabar nota de voz"}
        className={`${iconButton} min-h-10 self-center ${state === "recording" ? "border-rose-500 text-rose-500" : ""}`}
        disabled={state === "recording" ? false : disabled || state !== "idle"}
        onClick={() => {
          if (state === "recording") {
            const recorder = capture.current?.recorder;
            if (recorder?.state === "recording") recorder.stop();
          } else void start();
        }}
      >
        {state === "recording" ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
      </button>
      {(state !== "idle" || error) && (
        <div className="absolute inset-x-2 bottom-full z-10 mb-2 rounded-xl border border-stone-200 bg-white p-2.5 text-sm text-slate-900 shadow-lg">
          {state === "requesting" && <p role="status">Esperando permiso para usar el micrófono…</p>}
          {state === "recording" && <p role="status" className="font-medium text-rose-800">Grabando · Máximo {voiceNoteSeconds} s</p>}
          {draft && (
            <div className="flex flex-wrap items-center gap-2">
              <audio aria-label="Escuchar mi grabación" className="h-10 min-w-0 max-w-full flex-1" controls src={draft.url} />
              <button type="button" className={iconButton} aria-label="Descartar nota" disabled={state === "sending"} onClick={discard}><Trash2 className="size-4" /></button>
              <button type="button" className={iconButton} aria-label="Enviar nota de voz" disabled={disabled || state === "sending"} onClick={() => void send()}><Send className="size-4" /></button>
            </div>
          )}
          {state === "sending" && <p role="status">Enviando nota de voz…</p>}
          {error && <p role="alert" className="mt-1 text-rose-800">{error}</p>}
        </div>
      )}
    </>
  );
}
