import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Les tests de composants montent dans jsdom : on démonte entre chaque test.
afterEach(() => cleanup());

// jsdom n'implémente pas ces API de mise en page.
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.scrollTo = () => undefined;

// recharts (ResponsiveContainer) observe la taille de leur parent.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
