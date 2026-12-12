// The Living plan page after its parts moved to livingPlanParts.jsx (shared with the assistant's
// card): it still loads the student's plan, previews a pick, saves it with an undo, and opens
// "what if" in its side dialog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LivingPlan } from './LivingPlan.jsx';
import { NEXT, recoveryWith } from './livingPlan.fixture.js';
import { ToastProvider } from '../../components/ui';
import { api } from '../../lib/api.js';

vi.mock('../../lib/api.js', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() } }));
vi.mock('../../session/SessionContext.jsx', () => ({ useSession: () => ({ user: { role: 'student' } }) }));

afterEach(cleanup);
beforeEach(() => vi.resetAllMocks());

// jsdom has no modal dialogs
HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function close() {
  this.open = false;
};

const renderPage = () =>
  render(
    <ToastProvider>
      <MemoryRouter>
        <LivingPlan />
      </MemoryRouter>
    </ToastProvider>
  );

describe('LivingPlan page', () => {
  it('loads the plan, previews another pick and saves it', async () => {
    api.get.mockResolvedValue({ recovery: recoveryWith() });
    renderPage();
    expect((await screen.findByTestId('living-plan-graduation')).textContent).toContain('Semester 10');
    expect(api.get).toHaveBeenCalledWith('/plan-recovery/mine');
    expect(screen.getAllByTestId('living-plan-issue')).toHaveLength(1);

    api.post.mockResolvedValue({ recovery: recoveryWith(NEXT) });
    fireEvent.click(screen.getByTestId('living-plan-change'));
    fireEvent.click(screen.getAllByTestId('living-plan-option')[1]);
    await waitFor(() => expect(screen.getByTestId('living-plan-graduation').textContent).toContain('Semester 11'));

    api.put.mockResolvedValue({ recovery: recoveryWith(NEXT, { savedAt: '2026-12-11T10:00:00Z' }) });
    fireEvent.click(screen.getByTestId('living-plan-save'));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/plan-recovery/mine', {
        choices: [{ courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Winter' }],
      })
    );
    expect(await screen.findByText('Your path is saved, and your Advisor has been told.')).toBeTruthy();
  });

  it('opens "what if" in its side dialog', async () => {
    api.get.mockResolvedValue({ recovery: recoveryWith() });
    renderPage();
    fireEvent.click(await screen.findByTestId('living-plan-what-if'));
    expect(await screen.findByTestId('living-plan-what-if-course')).toBeTruthy();
  });
});
