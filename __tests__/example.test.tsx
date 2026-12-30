import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import Home from '../app/page';

const realFetch = globalThis.fetch;

describe('Home', () => {
  beforeEach(() => {
    // The landing loads its gigs and artists when it opens: none here.
    globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ artists: [], events: [] }) })) as unknown as typeof fetch;
    // jsdom can't draw: without WebGL the landing leaves the 3D studio out.
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    globalThis.fetch = realFetch;
  });

  it('renders a heading', async () => {
    render(<Home />);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toMatch(/^Muse-ing/);
  });
});
