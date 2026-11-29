import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaygroundView } from '../src/components/PlaygroundView.tsx';
import { getCdnBaseUrl, type Asset, type Project } from '../src/lib/api.ts';

const PUBLIC_KEY = 'mv_pk_live_0123456789abcdef0123456789abcdef';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj_1',
    ownerId: 'user_1',
    name: 'Demo Project',
    publicKey: PUBLIC_KEY,
    secretKeyMasked: 'mv_sk_live_****cdef',
    presets: {
      avatar: { w: 256, h: 256, c: 'attention', q: 85, f: 'auto' },
    },
    dailyBandwidthLimitBytes: 100 * 1024 * 1024,
    requireSignedUrls: false,
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 'asset_1',
    projectId: 'proj_1',
    path: 'gallery/hero.jpg',
    storageKey: 'origin/proj_1/gallery/hero.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 100_000,
    width: 1920,
    height: 1080,
    blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
    tags: [],
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeFetchResponse() {
  return new Response(new Blob(['img-bytes'], { type: 'image/webp' }), {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'X-Cache': 'HIT',
      'Server-Timing': 'cache;dur=1.00, total;dur=2.00',
    },
  });
}

describe('PlaygroundView & getCdnBaseUrl', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CDN_URL', '');
    vi.stubEnv('VITE_API_URL', '');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('resolves getCdnBaseUrl cleanly without double slashes whether /cdn is included or omitted', () => {
    vi.stubEnv('VITE_CDN_URL', 'https://mediavault-edge.workers.dev');
    expect(getCdnBaseUrl()).toBe('https://mediavault-edge.workers.dev/cdn');

    vi.stubEnv('VITE_CDN_URL', 'https://mediavault-edge.workers.dev/');
    expect(getCdnBaseUrl()).toBe('https://mediavault-edge.workers.dev/cdn');

    vi.stubEnv('VITE_CDN_URL', 'https://mediavault-edge.workers.dev/cdn/');
    expect(getCdnBaseUrl()).toBe('https://mediavault-edge.workers.dev/cdn');

    vi.stubEnv('VITE_CDN_URL', '');
    expect(getCdnBaseUrl()).toBe(`${window.location.origin}/cdn`);
  });

  it('updates URL and snippets without extra fetches until Run is clicked (including typing 1760)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async () => makeFetchResponse());
    vi.stubGlobal('fetch', fetchMock);

    render(<PlaygroundView project={makeProject()} assets={[makeAsset()]} />);

    // Exactly 1 initial fetch for the initial selected asset
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `${window.location.origin}/cdn/${PUBLIC_KEY}/tr:c-fill,f-auto,q-80,w-640/gallery/hero.jpg`,
    );

    // Clear width and type multi-digit "1760" -> ZERO additional fetches while typing
    const widthInput = screen.getByLabelText('Width');
    await user.clear(widthInput);
    await user.type(widthInput, '1760');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        `${window.location.origin}/cdn/${PUBLIC_KEY}/tr:c-fill,f-auto,q-80,w-1760/gallery/hero.jpg`,
      ),
    ).toBeInTheDocument();

    // Adjust Height, Quality, Crop, and Format -> still ZERO additional fetches
    const heightInput = screen.getByLabelText('Height (optional)');
    await user.type(heightInput, '900');

    const qualityInput = screen.getByLabelText('Quality');
    fireEvent.change(qualityInput, { target: { value: '90' } });

    const cropSelect = screen.getByLabelText('Crop');
    await user.selectOptions(cropSelect, 'attention');

    const formatSelect = screen.getByLabelText('Format');
    await user.selectOptions(formatSelect, 'avif');

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const expectedFinalUrl = `${window.location.origin}/cdn/${PUBLIC_KEY}/tr:c-attention,f-avif,h-900,q-90,w-1760/gallery/hero.jpg`;
    expect(screen.getByText(expectedFinalUrl)).toBeInTheDocument();

    // Snippet updates reactively without running fetch
    const snippetPre = screen.getByText((content) => content.includes('quality: 90'));
    expect(snippetPre.textContent).toContain('crop: "attention"');
    expect(snippetPre.textContent).toContain('format: "avif"');

    // Clicking Run fires exactly ONE fetch with the final URL
    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]![0]).toBe(expectedFinalUrl);

    // Selecting a preset also updates URL without firing until Run is clicked
    const presetSelect = screen.getByLabelText('Named Preset (optional)');
    await user.selectOptions(presetSelect, 'avatar');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText(
        `${window.location.origin}/cdn/${PUBLIC_KEY}/tr:f-avif,p-avatar/gallery/hero.jpg`,
      ),
    ).toBeInTheDocument();
  });

  it('prevents duplicate concurrent preview fetches while a request is in flight', async () => {
    const user = userEvent.setup();
    let resolvePending!: (res: Response) => void;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeFetchResponse())
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolvePending = resolve;
          }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<PlaygroundView project={makeProject()} assets={[makeAsset()]} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const widthInput = screen.getByLabelText('Width');
    await user.clear(widthInput);
    await user.type(widthInput, '800');

    const runBtn = screen.getByRole('button', { name: 'Run' });
    await user.click(runBtn);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Running...' })).toBeDisabled();

    // Clicking again while disabled / in-flight does not trigger a 3rd call
    fireEvent.click(screen.getByRole('button', { name: 'Running...' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    resolvePending(makeFetchResponse());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run' })).not.toBeDisabled());
  });
});
