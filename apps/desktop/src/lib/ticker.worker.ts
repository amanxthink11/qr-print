// Timers in a Worker are not throttled like timers in a hidden/minimised
// window, so the heartbeat keeps its pace when the app is in the background.
const INTERVAL_MS = 20_000
const scope = globalThis as unknown as { postMessage(message: string): void }
setInterval(() => scope.postMessage('tick'), INTERVAL_MS)
scope.postMessage('tick')

export {}
