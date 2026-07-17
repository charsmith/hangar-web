// Polyfills for jsdom test environment

// ResizeObserver is not available in jsdom — provide a no-op stub so that
// Recharts' ResponsiveContainer does not throw during unit tests.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
