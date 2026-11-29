import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiKeysView } from '../src/components/ApiKeysView.tsx';
import { PresetsView } from '../src/components/PresetsView.tsx';
import type { Project } from '../src/lib/api.ts';

const project: Project = {
  id: 'proj_1',
  ownerId: 'user_1',
  name: 'Centered Project',
  publicKey: 'mv_pk_live_0123456789abcdef0123456789abcdef',
  secretKeyMasked: 'mv_sk_live_****cdef',
  presets: {},
  dailyBandwidthLimitBytes: 1024 * 1024,
  requireSignedUrls: false,
  createdAt: '2026-11-29T00:00:00.000Z',
  updatedAt: '2026-11-29T00:00:00.000Z',
};

describe('Settings views centering', () => {
  afterEach(() => {
    cleanup();
  });

  it('horizontally centers ApiKeysView and PresetsView containers', () => {
    const { container: apiContainer } = render(
      <ApiKeysView project={project} onProjectUpdated={vi.fn()} onProjectDeleted={vi.fn()} />,
    );
    const apiRoot = apiContainer.firstElementChild as HTMLElement;
    expect(apiRoot.className).toContain('mx-auto');
    expect(apiRoot.className).toContain('w-full');
    expect(apiRoot.className).toContain('max-w-[760px]');

    const { container: presetsContainer } = render(
      <PresetsView project={project} onProjectUpdated={vi.fn()} />,
    );
    const presetsRoot = presetsContainer.firstElementChild as HTMLElement;
    expect(presetsRoot.className).toContain('mx-auto');
    expect(presetsRoot.className).toContain('w-full');
  });
});
