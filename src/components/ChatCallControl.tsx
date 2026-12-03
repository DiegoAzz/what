"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Volume2 } from "lucide-react";
import type { ChatCall, ChatParticipant } from "@/lib/chat-media-types";

type ActivePeer = {
  id?: string;
  stream: MediaStream;
  peer: RTCPeerConnection;
  disconnected?: number;
  connecting?: number;
  remoteApplied: boolean;
};

function withParams(endpoint: string, params: Record<string, string>) {
  return `${endpoint}${endpoint.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;
}

function closePeer(active: ActivePeer | null) {
  if (!active) return;
  window.clearTimeout(active.disconnected);
  window.clearTimeout(active.connecting);
  active.peer.close();
  active.stream.getTracks().forEach((track) => track.stop());
}

async function localDescription(peer: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await peer.setLocalDescription(description);
  // Wait for ICE candidates so each side can send its SDP in a single request.
  if (peer.iceGatheringState !== "complete") await new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (peer.iceGatheringState === "complete") done(); };
    const timer = window.setTimeout(done, 5500);
    peer.addEventListener("icegatheringstatechange", check);
    check();
  });
  if (!peer.localDescription?.sdp || peer.connectionState === "closed") throw new Error("La llamada se cerró.");
  if (!/(?:^|\n)a=candidate:/.test(peer.localDescription.sdp)) {
    throw new Error("Esta red no permitió abrir el audio en vivo. Puedes enviar una nota de voz.");
  }
  return peer.localDescription.sdp;
}

export default function ChatCallControl({ endpoint, participant, enabled = true }: {
  endpoint: string;
  participant: ChatParticipant;
  enabled?: boolean;
}) {
  const [call, setCall] = useState<ChatCall | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [blockedAudio, setBlockedAudio] = useState(false);
  const [feedback, setFeedback] = useState("");
  const device = useRef("");
  const current = useRef<ActivePeer | null>(null);
  const activeEffect = useRef<AbortController | null>(null);
  const microphonePending = useRef(false);
  const uiVersion = useRef(0);
  const operation = useRef(0);
  const audio = useRef<HTMLAudioElement>(null);
  const actorName = participant === "human" ? "el cliente" : "el negocio";

  function deviceId() {
    device.current ||= crypto.randomUUID();
    return device.current;
  }

  function cleanup() {
    const active = current.current;
    current.current = null;
    closePeer(active);
    if (audio.current) audio.current.srcObject = null;
    setConnected(false);
    setMuted(false);
    setBlockedAudio(false);
  }

  async function signal(action: "start" | "answer" | "end", id?: string, sdp?: string) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, device: deviceId(), id, sdp }),
      keepalive: action === "end",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "No se pudo actualizar la llamada.");
    return data as { id?: string };
  }

  async function playRemote() {
    try {
      await audio.current?.play();
      setBlockedAudio(false);
    } catch {
      setBlockedAudio(true);
    }
  }

  function fail(active: ActivePeer, text: string) {
    if (current.current !== active) return;
    if (active.id) void signal("end", active.id).catch(() => undefined);
    ++uiVersion.current;
    ++operation.current;
    cleanup();
    setPreparing(false);
    setCall(null);
    setFeedback(text);
  }

  async function connect(incoming?: ChatCall) {
    if (microphonePending.current || current.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setFeedback("Las llamadas requieren un navegador compatible y una conexión HTTPS.");
      return;
    }
    const lifetime = activeEffect.current;
    if (!lifetime || lifetime.signal.aborted) return;
    const attempt = ++operation.current;
    const finished = () => lifetime.signal.aborted || attempt !== operation.current;
    microphonePending.current = true;
    ++uiVersion.current;
    setPreparing(true);
    setFeedback("");
    let stream: MediaStream | undefined;
    let peer: RTCPeerConnection | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (finished()) return;
      const response = await fetch(withParams(endpoint, { device: deviceId(), ice: "1" }), { signal: lifetime.signal, cache: "no-store" });
      if (!response.ok) throw new Error("No se pudo preparar la conexión de audio.");
      const config: { iceServers: RTCIceServer[] } = await response.json();
      if (finished()) return;
      peer = new RTCPeerConnection(config);
      const active: ActivePeer = { stream, peer, remoteApplied: Boolean(incoming) };
      current.current = active;
      for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
      peer.ontrack = ({ track, streams }) => {
        if (!audio.current || current.current !== active) return;
        audio.current.srcObject = streams[0] || new MediaStream([track]);
        void playRemote();
      };
      peer.onconnectionstatechange = () => {
        if (current.current !== active) return;
        window.clearTimeout(active.disconnected);
        if (active.peer.connectionState === "connected") {
          window.clearTimeout(active.connecting);
          setConnected(true);
        } else if (active.peer.connectionState === "disconnected") {
          active.disconnected = window.setTimeout(() => fail(active, "Se perdió la conexión de la llamada."), 8000);
        } else if (active.peer.connectionState === "failed") {
          fail(active, "No se pudo conectar el audio. Revisa la red e inténtalo de nuevo.");
        }
      };
      let description: RTCSessionDescriptionInit;
      if (incoming?.offer) {
        await peer.setRemoteDescription({ type: "offer", sdp: incoming.offer });
        description = await peer.createAnswer();
      } else {
        description = await peer.createOffer();
      }
      const sdp = await localDescription(peer, description);
      if (finished()) return;
      const result = await signal(incoming ? "answer" : "start", incoming?.id, sdp);
      if (!result.id) throw new Error("La llamada no quedó registrada.");
      if (finished()) {
        void signal("end", result.id).catch(() => undefined);
        return;
      }
      ++uiVersion.current;
      active.id = result.id;
      setCall({ id: result.id, caller: incoming?.caller ?? participant, status: incoming ? "answered" : "ringing", owned: true });
      if (incoming) {
        active.connecting = window.setTimeout(() => {
          if (active.peer.connectionState !== "connected") fail(active, "El audio no logró conectarse.");
        }, 20000);
      }
    } catch (error) {
      if (!finished()) {
        cleanup();
        const message = error instanceof Error && error.name === "Error" ? error.message : "No se pudo abrir el micrófono o conectar la llamada.";
        setFeedback(message);
      }
    } finally {
      if (current.current?.peer !== peer || !peer) stream?.getTracks().forEach((track) => track.stop());
      microphonePending.current = false;
      if (!finished()) setPreparing(false);
    }
  }

  async function hangUp(id: string) {
    ++operation.current;
    ++uiVersion.current;
    cleanup();
    setPreparing(false);
    setFeedback("");
    try {
      await signal("end", id);
      ++uiVersion.current;
      setCall(null);
    } catch {
      setFeedback("No se pudo avisar que terminó la llamada.");
    }
  }

  useEffect(() => {
    if (!enabled || !globalThis.crypto?.randomUUID) return;
    const controller = new AbortController();
    activeEffect.current = controller;
    let timer: number;
    const owner = deviceId();

    function finishOnExit() {
      const active = current.current;
      current.current = null;
      closePeer(active);
      if (active?.id) void fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end", id: active.id, device: owner }),
        keepalive: true,
      }).catch(() => undefined);
    }

    async function poll() {
      const version = uiVersion.current;
      try {
        const response = await fetch(withParams(endpoint, { device: owner }), { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted || version !== uiVersion.current) return;
        if (response.status === 404 && current.current?.id) {
          const active = current.current;
          current.current = null;
          closePeer(active);
          if (audio.current) audio.current.srcObject = null;
          setConnected(false);
          setMuted(false);
          setBlockedAudio(false);
          setCall(null);
          setFeedback("La conversación ya no está disponible.");
          return;
        }
        if (!response.ok) return;
        const { call: next }: { call: ChatCall | null } = await response.json();
        if (controller.signal.aborted || version !== uiVersion.current) return;
        setCall(next);
        const active = current.current;
        if (!active?.id) return;
        if (next?.id !== active.id) {
          current.current = null;
          closePeer(active);
          if (audio.current) audio.current.srcObject = null;
          setConnected(false);
          setMuted(false);
          setBlockedAudio(false);
          setFeedback("La llamada terminó o no fue contestada.");
        } else if (next.answer && !active.remoteApplied) {
          active.remoteApplied = true;
          try {
            await active.peer.setRemoteDescription({ type: "answer", sdp: next.answer });
            active.connecting = window.setTimeout(() => {
              if (active.peer.connectionState === "connected" || current.current !== active) return;
              finishOnExit();
              setConnected(false);
              setMuted(false);
              setBlockedAudio(false);
              setFeedback("El audio no logró conectarse.");
            }, 20000);
          } catch {
            if (current.current !== active) return;
            finishOnExit();
            setConnected(false);
            setMuted(false);
            setBlockedAudio(false);
            setFeedback("No se pudo conectar el audio.");
          }
        }
      } catch {
        // Temporary interruptions are retried without interrupting connected audio.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, current.current ? 1250 : 2800);
      }
    }
    void poll();
    window.addEventListener("pagehide", finishOnExit);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", finishOnExit);
      finishOnExit();
    };
  }, [enabled, endpoint]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 10000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const incoming = call?.status === "ringing" && call.caller !== participant;
  const ownCall = call?.owned;
  const hasStatus = preparing || incoming || ownCall || feedback;
  const label = preparing ? "Preparando llamada…" : incoming ? `Llamada de ${actorName}`
    : connected ? "En llamada" : call?.status === "answered" ? "Conectando audio…" : "Llamando…";

  return (
    <div className="relative shrink-0">
      <audio ref={audio} autoPlay aria-label="Audio de la llamada" />
      <button
        type="button"
        className={`grid size-10 place-items-center rounded-lg border border-current/20 disabled:opacity-60 ${incoming ? "animate-pulse bg-emerald-600 text-white motion-reduce:animate-none" : ""}`}
        aria-label={incoming ? "Contestar llamada" : ownCall ? "Colgar llamada" : "Llamar por WhatSaaS"}
        title={incoming ? "Contestar llamada" : ownCall ? "Colgar llamada" : "Llamar por WhatSaaS"}
        disabled={!enabled || preparing || Boolean(call && !ownCall && !incoming)}
        onClick={() => {
          if (ownCall && call) void hangUp(call.id);
          else void connect(incoming ? call : undefined);
        }}
      >
        {ownCall ? <PhoneOff className="size-4" /> : <Phone className="size-4" />}
      </button>
      {hasStatus && (
        <div className="absolute right-0 top-[calc(100%+3.5rem)] z-20 mt-2 w-56 max-w-[calc(100vw-3rem)] space-y-2 rounded-xl border border-stone-200 bg-white p-3 text-sm text-slate-900 shadow-lg">
          {(preparing || incoming || ownCall) && <p role="status" className="font-semibold">{label}</p>}
          {incoming && (
            <div className="flex gap-2">
              <button type="button" className="rounded-lg bg-emerald-700 px-2.5 py-2 text-white disabled:opacity-60" disabled={preparing} onClick={() => void connect(call)}>Contestar</button>
              <button type="button" className="rounded-lg border px-2.5 py-2" onClick={() => void hangUp(call.id)}>Rechazar</button>
            </div>
          )}
          {connected && (
            <button type="button" className="flex items-center gap-1.5 rounded-lg border px-2.5 py-2" onClick={() => {
              const active = current.current;
              if (!active) return;
              active.stream.getAudioTracks().forEach((track) => { track.enabled = muted; });
              setMuted(!muted);
            }}>{muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}{muted ? "Activar micrófono" : "Silenciar"}</button>
          )}
          {blockedAudio && <button type="button" className="flex items-center gap-1.5 rounded-lg border px-2.5 py-2" onClick={() => void playRemote()}><Volume2 className="size-4" />Activar audio</button>}
          {feedback && <div className="flex items-start gap-2"><p role="status">{feedback}</p><button type="button" className="shrink-0 underline" onClick={() => setFeedback("")}>Cerrar</button></div>}
        </div>
      )}
    </div>
  );
}
