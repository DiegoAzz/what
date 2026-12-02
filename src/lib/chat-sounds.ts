"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

const preferenceKey = "whatsaas.chat.sounds";
let tabPreference = true;

function readPreference() {
  try {
    const stored = localStorage.getItem(preferenceKey);
    return stored === null ? tabPreference : stored !== "off";
  } catch {
    return tabPreference;
  }
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(preferenceKey, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(preferenceKey, listener);
  };
}

export function useChatSounds() {
  const enabled = useSyncExternalStore(subscribe, readPreference, () => true);
  const audio = useRef<{ context: AudioContext; volume: GainNode } | null>(null);
  const unlock = useCallback(() => {
    if (!readPreference()) return;
    try {
      if (!audio.current) {
        const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Audio) return;
        const context = new Audio();
        const volume = context.createGain();
        volume.gain.value = 0.12;
        volume.connect(context.destination);
        audio.current = { context, volume };
      }
      const { context } = audio.current;
      if (context.state !== "running") void context.resume().catch(() => undefined);
    } catch {
      // El navegador puede bloquear audio y el chat sigue disponible.
    }
  }, []);

  useEffect(() => {
    if (audio.current) audio.current.volume.gain.value = enabled ? 0.12 : 0;
  }, [enabled]);

  useEffect(() => () => {
    const current = audio.current;
    audio.current = null;
    if (current && current.context.state !== "closed") void current.context.close().catch(() => undefined);
  }, []);

  const play = useCallback((kind: "sent" | "received", delay = 0) => {
    const current = audio.current;
    if (!readPreference() || !current || current.context.state !== "running" || document.hidden) return;
    const { context, volume } = current;
    const frequencies = kind === "sent" ? [440, 554] : [659, 784];
    const start = context.currentTime + delay;
    frequencies.forEach((frequency, index) => {
      const at = start + index * 0.065;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.001, at);
      envelope.gain.exponentialRampToValueAtTime(0.38, at + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      oscillator.connect(envelope);
      envelope.connect(volume);
      oscillator.onended = () => envelope.disconnect();
      oscillator.start(at);
      oscillator.stop(at + 0.09);
    });
  }, []);

  function toggle() {
    const next = !readPreference();
    tabPreference = next;
    try {
      localStorage.setItem(preferenceKey, next ? "on" : "off");
    } catch {
      // Conserva la preferencia en esta pestaña si no hay almacenamiento.
    }
    window.dispatchEvent(new Event(preferenceKey));
    if (next) unlock();
  }

  return { enabled, toggle, unlock, play };
}
