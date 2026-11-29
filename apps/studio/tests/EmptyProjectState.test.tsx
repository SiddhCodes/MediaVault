import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiKeysView } from '../src/components/ApiKeysView.tsx';
import { AssetsView } from '../src/components/AssetsView.tsx';
import { PlaygroundView } from '../src/components/PlaygroundView.tsx';
import { PresetsView } from '../src/components/PresetsView.tsx';

describe('EmptyProjectState across workspace views', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders centered empty state and triggers New Project action across Assets, Playground, API Keys, and Presets', async () => {
    const user = userEvent.setup();
    const cases = [
      {
        name: 'AssetsView',
        expectedText: 'Select or create a project first to upload and inspect assets.',
        renderView: (onOpenNewProject: () => void) => (
          <AssetsView
            project={null}
            assets={[]}
            loading={false}
            searchQuery=""
            viewMode="grid"
            onRefreshAssets={vi.fn(async () => {})}
            onAssetDeleted={vi.fn()}
            onOpenNewProject={onOpenNewProject}
          />
        ),
      },
      {
        name: 'PlaygroundView',
        expectedText: 'Select or create a project first to inspect live transformations.',
        renderView: (onOpenNewProject: () => void) => (
          <PlaygroundView
            project={null}
            assets={[]}
            onOpenNewProject={onOpenNewProject}
          />
        ),
      },
      {
        name: 'ApiKeysView',
        expectedText: 'Select or create a project to manage API keys.',
        renderView: (onOpenNewProject: () => void) => (
          <ApiKeysView
            project={null}
            onProjectUpdated={vi.fn()}
            onProjectDeleted={vi.fn()}
            onOpenNewProject={onOpenNewProject}
          />
        ),
      },
      {
        name: 'PresetsView',
        expectedText: 'Select or create a project to configure named transformation presets.',
        renderView: (onOpenNewProject: () => void) => (
          <PresetsView
            project={null}
            onProjectUpdated={vi.fn()}
            onOpenNewProject={onOpenNewProject}
          />
        ),
      },
    ];

    for (const testCase of cases) {
      const onOpenNewProject = vi.fn();
      render(testCase.renderView(onOpenNewProject));

      const wrapper = screen.getByTestId('empty-project-state');
      expect(wrapper.className).toContain('flex');
      expect(wrapper.className).toContain('items-center');
      expect(wrapper.className).toContain('justify-center');

      const card = wrapper.firstElementChild as HTMLElement;
      expect(card.className).toContain('text-center');
      expect(card.className).toContain('items-center');

      expect(screen.getByText(testCase.expectedText)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'New Project' }));
      expect(onOpenNewProject).toHaveBeenCalledTimes(1);

      cleanup();
    }
  });
});
