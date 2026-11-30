// Thin client for the iOS app's native bridge (see ios/Pulse/Bridge.swift).
// In a normal browser `isNative` is false and the web sensors are used instead.

export const isNative = typeof window !== 'undefined' && !!window.__PULSE_NATIVE__ && !!window.webkit?.messageHandlers?.pulse;

export function call(cmd, args = {}) {
  if (!isNative) return Promise.reject(new Error('Not running in the Pulse app'));
  return window.webkit.messageHandlers.pulse.postMessage({ cmd, ...args });
}

/** Subscribe to native → page events ({ kind: 'activity' | 'fence' | 'auth' | 'error', ... }). */
export function onNative(fn) {
  const h = (e) => fn(e.detail);
  window.addEventListener('pulse-native', h);
  return () => window.removeEventListener('pulse-native', h);
}
