
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import History from './History'
import { api, ApiError } from '../api/client'
import type { ExecutionHistoryItem } from '../types/history'

vi.mock('../api/client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/client')>()

  return {
    ...actual,
    api: {
      ...actual.api,
      getExecutionHistory: vi.fn(),
    },
  }
})

function createHistoryItem(
  overrides: Partial<ExecutionHistoryItem> = {},
): ExecutionHistoryItem {
  return {
    id: 'attempt-001',
    job_id: '8202bf08-ba71-4f23-bf31-a21eaa518130',
    task_name: 'demo.echo',
    queue_name: 'default',
    attempt_number: 1,
    worker_id: 'worker-001',
    status: 'completed',
    started_at: '2026-12-07T10:00:00Z',
    finished_at: '2026-12-07T10:00:02Z',
    result: { message: 'Hello ForgeFlow' },
    error_message: null,
    duration_ms: 1250,
    ...overrides,
  }
}

function createResponse(
  items: ExecutionHistoryItem[] = [createHistoryItem()],
  total = items.length,
  offset = 0,
) {
  return {
    items,
    total,
    limit: 20,
    offset,
  }
}

async function renderHistory() {
  render(
    <MemoryRouter>
      <History />
    </MemoryRouter>,
  )

  await screen.findByText('demo.echo')
}

describe('History page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    vi.mocked(api.getExecutionHistory).mockResolvedValue(
      createResponse(),
    )
  })

  describe('initial loading and display', () => {
    it('loads execution history when the page opens', async () => {
      await renderHistory()

      expect(api.getExecutionHistory).toHaveBeenCalledWith(
        20,
        0,
        {
          status: '',
          worker_id: undefined,
          task_name: undefined,
          queue_name: undefined,
          started_after: undefined,
          started_before: undefined,
        },
      )
    })

    it('displays the execution history heading', async () => {
      await renderHistory()

      expect(
        screen.getByRole('heading', {
          name: 'Execution History',
        }),
      ).toBeInTheDocument()
    })

    it('displays execution task and queue information', async () => {
      await renderHistory()

      expect(screen.getByText('demo.echo')).toBeInTheDocument()
      expect(screen.getByText('default')).toBeInTheDocument()
      expect(screen.getByText('worker-001')).toBeInTheDocument()
    })

    it('displays the attempt number and shortened job ID', async () => {
      await renderHistory()

      expect(screen.getAllByText('#1')).toHaveLength(1)
      expect(screen.getByText('8202bf08...')).toBeInTheDocument()
    })

    it('displays completed execution status', async () => {
      await renderHistory()

      expect(screen.getByText('completed')).toBeInTheDocument()
    })

    it('displays execution duration in seconds', async () => {
      await renderHistory()

      expect(screen.getByText('1.25 s')).toBeInTheDocument()
    })

    it('displays execution duration in milliseconds', async () => {
      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([
          createHistoryItem({ duration_ms: 450 }),
        ]),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(await screen.findByText('450 ms')).toBeInTheDocument()
    })

    it('displays matching execution metrics', async () => {
      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([
          createHistoryItem({
            id: 'attempt-1',
            status: 'completed',
          }),
          createHistoryItem({
            id: 'attempt-2',
            status: 'completed',
          }),
          createHistoryItem({
            id: 'attempt-3',
            status: 'failed',
          }),
          createHistoryItem({
            id: 'attempt-4',
            status: 'running',
          }),
        ], 4),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      await screen.findAllByText('demo.echo')

      const totalCard = screen.getByText(
        'Total matching executions',
      ).closest('.metric-card')

      const completedCard = screen.getByText(
        'Completed on this page',
      ).closest('.metric-card')

      const failedCard = screen.getByText(
        'Failed on this page',
      ).closest('.metric-card')

      const runningCard = screen.getByText(
        'Running on this page',
      ).closest('.metric-card')

      expect(totalCard?.querySelector('.metric-value')).toHaveTextContent('4')
      expect(completedCard?.querySelector('.metric-value')).toHaveTextContent('2')
      expect(failedCard?.querySelector('.metric-value')).toHaveTextContent('1')
      expect(runningCard?.querySelector('.metric-value')).toHaveTextContent('1')
    })

    it('shows a loading state while the API request is pending', () => {
      vi.mocked(api.getExecutionHistory).mockReturnValue(
        new Promise(() => {}),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(
        screen.getByText('Loading execution history...'),
      ).toBeInTheDocument()
    })

    it('displays an empty state when no records exist', async () => {
      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([], 0),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(
        await screen.findByText(
          'No execution records match these filters.',
        ),
      ).toBeInTheDocument()
    })

    it('displays an error when the API request fails', async () => {
      vi.mocked(api.getExecutionHistory).mockRejectedValueOnce(
        new Error('Backend unavailable'),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Backend unavailable',
      )
    })

    it('supports API-specific errors', async () => {
      vi.mocked(api.getExecutionHistory).mockRejectedValueOnce(
        new ApiError('Service unavailable', 503),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Service unavailable',
      )
    })

    it('displays a fallback message for non-Error failures', async () => {
      vi.mocked(api.getExecutionHistory).mockRejectedValueOnce(
        'unexpected failure',
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to load execution history.',
      )
    })

    it('shows an empty result message after a request failure', async () => {
      vi.mocked(api.getExecutionHistory).mockRejectedValueOnce(
        new Error('Backend unavailable'),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(
        await screen.findByText(
          'Execution history could not be loaded.',
        ),
      ).toBeInTheDocument()
    })
  })

  describe('status and text filters', () => {
    it('filters by completed status', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'completed',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: 'completed',
          }),
        )
      })
    })

    it('filters by failed status', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'failed',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: 'failed',
          }),
        )
      })
    })

    it('filters by running status', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'running',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: 'running',
          }),
        )
      })
    })

    it('filters by worker ID', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.type(
        screen.getByRole('textbox', {
          name: 'Filter by worker ID',
        }),
        'worker-002',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            worker_id: 'worker-002',
          }),
        )
      })
    })

    it('filters by task name', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.type(
        screen.getByRole('textbox', {
          name: 'Filter by task name',
        }),
        'demo.add',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            task_name: 'demo.add',
          }),
        )
      })
    })

    it('filters by queue name', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.type(
        screen.getByRole('textbox', {
          name: 'Filter by queue name',
        }),
        'priority',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            queue_name: 'priority',
          }),
        )
      })
    })

    it('trims whitespace from text filters', async () => {

      await renderHistory()

      const workerInput = screen.getByRole('textbox', {
        name: 'Filter by worker ID',
      })

      fireEvent.change(workerInput, {
        target: { value: '  worker-003  ' },
      })

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            worker_id: 'worker-003',
          }),
        )
      })
    })

    it('shows the clear filters button when filters are active', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'failed',
      )

      expect(
        await screen.findByRole('button', {
          name: 'Clear filters',
        }),
      ).toBeInTheDocument()
    })

    it('clears all filters', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'failed',
      )

      await user.type(
        screen.getByRole('textbox', {
          name: 'Filter by worker ID',
        }),
        'worker-009',
      )

      await user.click(
        screen.getByRole('button', {
          name: 'Clear filters',
        }),
      )

      expect(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
      ).toHaveValue('')

      expect(
        screen.getByRole('textbox', {
          name: 'Filter by worker ID',
        }),
      ).toHaveValue('')

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: '',
            worker_id: undefined,
            task_name: undefined,
            queue_name: undefined,
            started_after: undefined,
            started_before: undefined,
          }),
        )
      })
    })
  })

  describe('date filters', () => {
    it('passes the start date as an ISO timestamp', async () => {
      await renderHistory()

      fireEvent.change(
        screen.getByLabelText('Started after'),
        {
          target: { value: '2026-12-01T09:30' },
        },
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            started_after: new Date(
              '2026-12-01T09:30',
            ).toISOString(),
          }),
        )
      })
    })

    it('passes the end date as an ISO timestamp', async () => {
      await renderHistory()

      fireEvent.change(
        screen.getByLabelText('Started before'),
        {
          target: { value: '2026-12-07T18:00' },
        },
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            started_before: new Date(
              '2026-12-07T18:00',
            ).toISOString(),
          }),
        )
      })
    })

    it('rejects an invalid date range', async () => {
  await renderHistory()

  const initialCallCount = vi.mocked(api.getExecutionHistory).mock.calls.length

  fireEvent.change(
    screen.getByLabelText('Started after'),
    {
      target: { value: '2026-12-10T10:00' },
    },
  )

  fireEvent.change(
    screen.getByLabelText('Started before'),
    {
      target: { value: '2026-12-05T10:00' },
    },
  )

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The start date must be earlier than or equal to the end date.',
  )

  expect(api.getExecutionHistory).toHaveBeenCalledTimes(initialCallCount)

  expect(
  await screen.findByText('No execution records match these filters.'),
).toBeInTheDocument()

  expect(screen.queryByText('demo.echo')).not.toBeInTheDocument()
})

    it('clears the invalid date range when corrected', async () => {
      await renderHistory()

      fireEvent.change(
        screen.getByLabelText('Started after'),
        {
          target: { value: '2026-12-10T10:00' },
        },
      )

      fireEvent.change(
        screen.getByLabelText('Started before'),
        {
          target: { value: '2026-12-05T10:00' },
        },
      )

      expect(await screen.findByRole('alert')).toBeInTheDocument()

      fireEvent.change(
        screen.getByLabelText('Started before'),
        {
          target: { value: '2026-12-12T10:00' },
        },
      )

      await waitFor(() => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      })
    })
  })

  describe('pagination', () => {
    it('requests the first page with offset zero', async () => {
      await renderHistory()

      expect(api.getExecutionHistory).toHaveBeenCalledWith(
        20,
        0,
        expect.any(Object),
      )
    })

    it('displays the current page number', async () => {
      await renderHistory()

      expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    })

    it('loads the next page', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([createHistoryItem()], 45),
      )

      await renderHistory()

      await user.click(
        screen.getByRole('button', { name: /Next/ }),
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          20,
          expect.any(Object),
        )
      })

      expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
    })

    it('loads the previous page', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([createHistoryItem()], 45),
      )

      await renderHistory()

      await user.click(
        screen.getByRole('button', { name: /Next/ }),
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          20,
          expect.any(Object),
        )
      })

      await user.click(
        screen.getByRole('button', { name: /Previous/ }),
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.any(Object),
        )
      })

      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    })

    it('disables previous on the first page', async () => {
      await renderHistory()

      expect(
        screen.getByRole('button', { name: /Previous/ }),
      ).toBeDisabled()
    })

    it('disables next when there is only one page', async () => {
      await renderHistory()

      expect(
        screen.getByRole('button', { name: /Next/ }),
      ).toBeDisabled()
    })

    it('resets pagination when a filter changes', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([createHistoryItem()], 45),
      )

      await renderHistory()

      await user.click(
        screen.getByRole('button', { name: /Next/ }),
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          20,
          expect.any(Object),
        )
      })

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'Filter by execution status',
        }),
        'failed',
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: 'failed',
          }),
        )
      })
    })
  })

  describe('execution details modal', () => {
    it('opens execution details when a row is clicked', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      expect(
        screen.getByRole('dialog', {
          name: 'Execution details',
        }),
      ).toBeInTheDocument()
    })

    it('displays execution details in the modal', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      const dialog = screen.getByRole('dialog')

      expect(
        within(dialog).getByText(
          '8202bf08-ba71-4f23-bf31-a21eaa518130',
        ),
      ).toBeInTheDocument()

      expect(
        within(dialog).getByText('worker-001'),
      ).toBeInTheDocument()

      expect(
        within(dialog).getByText('completed'),
      ).toBeInTheDocument()
    })

    it('displays the execution result as formatted JSON', async () => {
  const user = userEvent.setup()

  await renderHistory()

  await user.click(
    screen.getByRole('row', {
      name: /View execution details for demo.echo/,
    }),
  )

  const resultText = screen.getByText(/Hello ForgeFlow/)

  expect(resultText).toHaveTextContent('"message": "Hello ForgeFlow"')
  expect(resultText).toHaveTextContent('{')
  expect(resultText).toHaveTextContent('}')
})

    it('displays an error message for failed executions', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getExecutionHistory).mockResolvedValue(
        createResponse([
          createHistoryItem({
            status: 'failed',
            error_message: 'Task execution failed',
            result: null,
          }),
        ]),
      )

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      await user.click(
        await screen.findByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      expect(
        screen.getByText('Task execution failed'),
      ).toBeInTheDocument()
    })

    it('closes the modal using the close button', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'Close execution details',
        }),
      )

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('closes the modal using the footer close button', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      const dialog = screen.getByRole('dialog')

      await user.click(
        within(dialog).getByRole('button', {
          name: 'Close',
        }),
      )

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('closes the modal when the overlay is clicked', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      await user.click(screen.getByRole('presentation'))

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('does not close the modal when its panel is clicked', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      await user.click(
        screen.getByRole('dialog').querySelector('.modal-panel') ??
          screen.getByRole('dialog'),
      )

      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('opens execution details using the Enter key', async () => {
      await renderHistory()

      const row = screen.getByRole('row', {
        name: /View execution details for demo.echo/,
      })

      fireEvent.keyDown(row, { key: 'Enter' })

      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('opens execution details using the Space key', async () => {
      await renderHistory()

      const row = screen.getByRole('row', {
        name: /View execution details for demo.echo/,
      })

      fireEvent.keyDown(row, { key: ' ' })

      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('links to the related job details page', async () => {
      const user = userEvent.setup()

      await renderHistory()

      await user.click(
        screen.getByRole('row', {
          name: /View execution details for demo.echo/,
        }),
      )

      expect(
        screen.getByRole('link', {
          name: 'View job details',
        }),
      ).toHaveAttribute(
        'href',
        '/jobs/8202bf08-ba71-4f23-bf31-a21eaa518130',
      )
    })

    it('links to the worker details page', async () => {
      await renderHistory()

      expect(
        screen.getByRole('link', {
          name: 'worker-001',
        }),
      ).toHaveAttribute('href', '/workers/worker-001')
    })
  })

  describe('refresh and retry', () => {
    it('refreshes execution history when Refresh is clicked', async () => {
      const user = userEvent.setup()

      await renderHistory()

      vi.mocked(api.getExecutionHistory).mockClear()

      await user.click(
        screen.getByRole('button', { name: /Refresh/ }),
      )

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenCalledWith(
          20,
          0,
          expect.any(Object),
        )
      })
    })

    it('allows retrying after an API error', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getExecutionHistory)
        .mockRejectedValueOnce(new Error('Backend unavailable'))
        .mockResolvedValueOnce(createResponse())

      render(
        <MemoryRouter>
          <History />
        </MemoryRouter>,
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Backend unavailable',
      )

      await user.click(
        screen.getByRole('button', { name: 'Retry' }),
      )

      expect(await screen.findByText('demo.echo')).toBeInTheDocument()

      await waitFor(() => {
        expect(api.getExecutionHistory).toHaveBeenCalledTimes(2)
      })
    })
  })
})
