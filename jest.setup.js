import '@testing-library/jest-dom';

// jsdom has no matchMedia; the landing reads it for reduced motion.
if (typeof globalThis.window !== 'undefined' && !globalThis.window.matchMedia) {
  globalThis.window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
}

// Nor ResizeObserver, which the landing measures itself with. Nothing resizes in a test.
if (typeof globalThis.window !== 'undefined' && !globalThis.window.ResizeObserver) {
  globalThis.window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
