export function pushAvailable() {
  return "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
}

export function applicationKey(publicKey: string) {
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}
