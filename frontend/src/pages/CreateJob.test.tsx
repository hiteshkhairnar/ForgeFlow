
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CreateJob from './CreateJob'
import { api, ApiError } from '../api/client'

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('react-router-dom')>()

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('../api/client', () => {
  class MockApiError extends Error {
    status: number
    details: unknown

    constructor(message: string, status: number, details?: unknown) {
      super(message)
      this.name = 'ApiError'
      this.status = status
      this.details = details
    }
  }

  return {
    api: {
      createJob: vi.fn(),
    },
    ApiError: MockApiError,
  }
})

const mockCreateJob = vi.mocked(api.createJob)

const createdJob = {
  id: 'job-123',
} as Awaited<ReturnType<typeof api.createJob>>

function renderPage() {
  return render(<CreateJob />)
}

function getForm() {
  const button = screen.getByRole('button', { name: 'Create job' })
  const form = button.closest('form')

  if (!form) {
    throw new Error('Create job form was not found')
  }

  return form
}

// Dispatching submit directly allows testing the component's own validation,
// independently of the browser's native form validation.
function submitForm() {
  fireEvent.submit(getForm())
}

async function fillValidForm() {
  const user = userEvent.setup()

  await user.clear(screen.getByLabelText(/task name/i))
  await user.type(screen.getByLabelText(/task name/i), 'demo.echo')

  await user.clear(screen.getByLabelText(/queue name/i))
  await user.type(screen.getByLabelText(/queue name/i), 'default')

  await user.clear(screen.getByLabelText(/json payload/i))
  fireEvent.change(screen.getByLabelText(/json payload/i), {
  target: { value: '{"message":"Hello ForgeFlow"}' },
})
}

describe('CreateJob page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCreateJob.mockResolvedValue(createdJob)
  })

  afterEach(() => {
    cleanup()
  })

  describe('initial rendering', () => {
    it('renders the page heading', () => {
      renderPage()

      expect(
        screen.getByRole('heading', { name: 'Create a new job' }),
      ).toBeInTheDocument()
    })

    it('renders the task configuration section', () => {
      renderPage()

      expect(
        screen.getByRole('heading', { name: 'Task configuration' }),
      ).toBeInTheDocument()
    })

    it('renders the execution settings section', () => {
      renderPage()

      expect(
        screen.getByRole('heading', { name: 'Execution settings' }),
      ).toBeInTheDocument()
    })

    it('renders the idempotency section', () => {
      renderPage()

      expect(
        screen.getByRole('heading', { name: 'Idempotency' }),
      ).toBeInTheDocument()
    })

    it('renders the submission summary', () => {
      renderPage()

      expect(
        screen.getByRole('heading', { name: 'Submission summary' }),
      ).toBeInTheDocument()
    })

    it('uses demo.echo as the default task name', () => {
      renderPage()

      expect(screen.getByLabelText(/task name/i)).toHaveValue('demo.echo')
    })

    it('uses default as the default queue name', () => {
      renderPage()

      expect(screen.getByLabelText(/queue name/i)).toHaveValue('default')
    })

    it('uses a default JSON payload', () => {
      renderPage()

      expect(screen.getByLabelText(/json payload/i)).toHaveValue(
        JSON.stringify({ message: 'Hello from ForgeFlow' }, null, 2),
      )
    })

    it('uses priority 5 by default', () => {
      renderPage()

      expect(screen.getByLabelText('Priority')).toHaveValue('5')
    })

    it('uses three maximum attempts by default', () => {
      renderPage()

      expect(screen.getByLabelText('Maximum attempts')).toHaveValue(3)
    })

    it('leaves the scheduled execution time empty', () => {
      renderPage()

      expect(
        screen.getByLabelText('Scheduled execution time'),
      ).toHaveValue('')
    })

    it('leaves the idempotency key empty', () => {
      renderPage()

      expect(screen.getByLabelText('Idempotency key')).toHaveValue('')
    })

    it('shows the immediate schedule in the summary', () => {
      renderPage()

      expect(screen.getByText('Immediate')).toBeInTheDocument()
    })

    it('does not submit a request on initial rendering', () => {
      renderPage()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })
  })

  describe('submission summary', () => {
    it('updates the task name in the summary', async () => {
      const user = userEvent.setup()
      renderPage()

      const input = screen.getByLabelText(/task name/i)
      await user.clear(input)
      await user.type(input, 'demo.add')

      expect(screen.getByText('demo.add')).toBeInTheDocument()
    })

    it('updates the queue name in the summary', async () => {
      const user = userEvent.setup()
      renderPage()

      const input = screen.getByLabelText(/queue name/i)
      await user.clear(input)
      await user.type(input, 'priority')

      expect(screen.getByText('priority')).toBeInTheDocument()
    })

    it('updates the priority in the summary', async () => {
      const user = userEvent.setup()
      renderPage()

      await user.selectOptions(screen.getByLabelText('Priority'), '10')

      expect(screen.getByText('10 / 10')).toBeInTheDocument()
    })

    it('updates the maximum attempts in the summary', async () => {
      const user = userEvent.setup()
      renderPage()

      const input = screen.getByLabelText('Maximum attempts')
      await user.clear(input)
      await user.type(input, '8')

      expect(screen.getByText('8', { selector: 'strong' })).toBeInTheDocument()
    })

    it('shows Scheduled when a run time is selected', async () => {
      const user = userEvent.setup()
      renderPage()

      await user.type(
        screen.getByLabelText('Scheduled execution time'),
        '2099-01-01T10:00',
      )

      expect(screen.getByText('Scheduled')).toBeInTheDocument()
    })

    it('shows Not specified for an empty task name', async () => {
      const user = userEvent.setup()
      renderPage()

      await user.clear(screen.getByLabelText(/task name/i))

      expect(screen.getByText('Not specified')).toBeInTheDocument()
    })
  })

  describe('JSON payload validation', () => {
    it('accepts a valid JSON object', async () => {
      renderPage()
      await fillValidForm()

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledTimes(1)
      })
    })

    it('rejects malformed JSON', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: '{"message":' },
      })

      submitForm()

      expect(
        screen.getByText('Invalid JSON. Please check your payload syntax.'),
      ).toBeInTheDocument()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })

    it('rejects a JSON array', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: '[1,2,3]' },
      })

      submitForm()

      expect(
        screen.getByText('Payload must be a valid JSON object.'),
      ).toBeInTheDocument()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })

    it('rejects a JSON string', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: '"hello"' },
      })

      submitForm()

      expect(
        screen.getByText('Payload must be a valid JSON object.'),
      ).toBeInTheDocument()
    })

    it('rejects a JSON number', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: '123' },
      })

      submitForm()

      expect(
        screen.getByText('Payload must be a valid JSON object.'),
      ).toBeInTheDocument()
    })

    it('rejects JSON null', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: 'null' },
      })

      submitForm()

      expect(
        screen.getByText('Payload must be a valid JSON object.'),
      ).toBeInTheDocument()
    })

    it('clears the payload error when the payload changes', async () => {
      const user = userEvent.setup()
      renderPage()

      fireEvent.change(screen.getByLabelText(/json payload/i), {
        target: { value: '{invalid' },
      })

      submitForm()

      expect(
        screen.getByText('Invalid JSON. Please check your payload syntax.'),
      ).toBeInTheDocument()

      await user.clear(screen.getByLabelText(/json payload/i))
      fireEvent.change(screen.getByLabelText(/json payload/i), {
  target: { value: '{"message":"valid"}' },
})

      expect(
        screen.queryByText('Invalid JSON. Please check your payload syntax.'),
      ).not.toBeInTheDocument()
    })

    it('formats valid JSON when Format JSON is clicked', async () => {
      const user = userEvent.setup()
      renderPage()

      const payload = screen.getByLabelText(/json payload/i)

      await user.clear(payload)
      fireEvent.change(payload, {
  target: { value: '{"message":"formatted","count":2}' },
})

      await user.click(screen.getByRole('button', { name: 'Format JSON' }))

      expect(payload).toHaveValue(
        JSON.stringify({ message: 'formatted', count: 2 }, null, 2),
      )
    })

    it('does not format invalid JSON', async () => {
      const user = userEvent.setup()
      renderPage()

      const payload = screen.getByLabelText(/json payload/i)

      await user.clear(payload)
      fireEvent.change(payload, {
  target: { value: '{invalid' },
})

      await user.click(screen.getByRole('button', { name: 'Format JSON' }))

      expect(payload).toHaveValue('{invalid')
      expect(
        screen.getByText('Invalid JSON. Please check your payload syntax.'),
      ).toBeInTheDocument()
    })
  })

  describe('priority validation', () => {
    it.each(['0', '11', '1.5', '-1'])(
      'rejects priority value %s',
      async (value) => {
        renderPage()

        fireEvent.change(screen.getByLabelText('Priority'), {
          target: { value },
        })

        submitForm()

        expect(
          screen.getByText(
            'Priority must be an integer between 1 and 10.',
          ),
        ).toBeInTheDocument()

        expect(mockCreateJob).not.toHaveBeenCalled()
      },
    )

    it.each(['1', '5', '10'])(
      'accepts valid priority value %s',
      async (value) => {
        renderPage()

        fireEvent.change(screen.getByLabelText('Priority'), {
          target: { value },
        })

        submitForm()

        await waitFor(() => {
          expect(mockCreateJob).toHaveBeenCalledTimes(1)
        })

        expect(mockCreateJob).toHaveBeenCalledWith(
          expect.objectContaining({ priority: Number(value) }),
        )
      },
    )
  })

  describe('maximum attempts validation', () => {
    it.each(['0', '21', '1.5', '-1'])(
      'rejects maximum attempts value %s',
      async (value) => {
        renderPage()

        fireEvent.change(screen.getByLabelText('Maximum attempts'), {
          target: { value },
        })

        submitForm()

        expect(
          screen.getByText(
            'Maximum attempts must be an integer between 1 and 20.',
          ),
        ).toBeInTheDocument()

        expect(mockCreateJob).not.toHaveBeenCalled()
      },
    )

    it.each(['1', '3', '20'])(
      'accepts maximum attempts value %s',
      async (value) => {
        renderPage()

        fireEvent.change(screen.getByLabelText('Maximum attempts'), {
          target: { value },
        })

        submitForm()

        await waitFor(() => {
          expect(mockCreateJob).toHaveBeenCalledTimes(1)
        })

        expect(mockCreateJob).toHaveBeenCalledWith(
          expect.objectContaining({ max_attempts: Number(value) }),
        )
      },
    )
  })

  describe('required fields', () => {
    it('rejects an empty task name', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/task name/i), {
        target: { value: '' },
      })

      submitForm()

      expect(
        screen.getByText('Task name and queue name are required.'),
      ).toBeInTheDocument()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })

    it('rejects an empty queue name', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/queue name/i), {
        target: { value: '' },
      })

      submitForm()

      expect(
        screen.getByText('Task name and queue name are required.'),
      ).toBeInTheDocument()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })

    it('trims task and queue names before submission', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText(/task name/i), {
        target: { value: '  demo.echo  ' },
      })

      fireEvent.change(screen.getByLabelText(/queue name/i), {
        target: { value: '  default  ' },
      })

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledWith(
          expect.objectContaining({
            task_name: 'demo.echo',
            queue_name: 'default',
          }),
        )
      })
    })
  })

  describe('scheduled execution', () => {
    it('rejects a scheduled time in the past', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText('Scheduled execution time'), {
        target: { value: '2000-01-01T00:00' },
      })

      submitForm()

      expect(
        screen.getByText(
          'Scheduled execution time cannot be in the past.',
        ),
      ).toBeInTheDocument()

      expect(mockCreateJob).not.toHaveBeenCalled()
    })

    it('includes a future scheduled time in the API request', async () => {
      renderPage()

      const scheduledTime = '2099-01-01T10:00'

      fireEvent.change(screen.getByLabelText('Scheduled execution time'), {
        target: { value: scheduledTime },
      })

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledWith(
          expect.objectContaining({
            run_at: new Date(scheduledTime).toISOString(),
          }),
        )
      })
    })

    it('omits run_at when no schedule is selected', async () => {
      renderPage()

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledTimes(1)
      })

      expect(mockCreateJob.mock.calls[0][0]).not.toHaveProperty('run_at')
    })
  })

  describe('idempotency', () => {
    it('includes a trimmed idempotency key when provided', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText('Idempotency key'), {
        target: { value: '  invoice-2026-0001  ' },
      })

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledWith(
          expect.objectContaining({
            idempotency_key: 'invoice-2026-0001',
          }),
        )
      })
    })

    it('omits the idempotency key when empty', async () => {
      renderPage()

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledTimes(1)
      })

      expect(mockCreateJob.mock.calls[0][0]).not.toHaveProperty(
        'idempotency_key',
      )
    })

    it('omits the idempotency key when it contains only whitespace', async () => {
      renderPage()

      fireEvent.change(screen.getByLabelText('Idempotency key'), {
        target: { value: '   ' },
      })

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledTimes(1)
      })

      expect(mockCreateJob.mock.calls[0][0]).not.toHaveProperty(
        'idempotency_key',
      )
    })
  })

  describe('successful submission', () => {
    it('submits the complete job configuration', async () => {
      renderPage()
      await fillValidForm()

      submitForm()

      await waitFor(() => {
        expect(mockCreateJob).toHaveBeenCalledWith({
          task_name: 'demo.echo',
          queue_name: 'default',
          payload: { message: 'Hello ForgeFlow' },
          priority: 5,
          max_attempts: 3,
        })
      })
    })

    it('shows the success screen after creating a job', async () => {
      renderPage()

      submitForm()

      expect(
        await screen.findByRole('heading', {
          name: 'Your job has been created.',
        }),
      ).toBeInTheDocument()
    })

    it('displays the created job ID', async () => {
      renderPage()

      submitForm()

      expect(await screen.findByText('job-123')).toBeInTheDocument()
    })

    it('navigates to the created job details', async () => {
      const user = userEvent.setup()
      renderPage()

      submitForm()

      await screen.findByRole('heading', {
        name: 'Your job has been created.',
      })

      await user.click(
        screen.getByRole('button', { name: 'View job details' }),
      )

      expect(mockNavigate).toHaveBeenCalledWith('/jobs/job-123')
    })

    it('allows creating another job after success', async () => {
      const user = userEvent.setup()
      renderPage()

      submitForm()

      await screen.findByRole('heading', {
        name: 'Your job has been created.',
      })

      await user.click(
        screen.getByRole('button', { name: /create another job/i }),
      )

      expect(
        screen.getByRole('heading', { name: 'Create a new job' }),
      ).toBeInTheDocument()

      expect(screen.getByLabelText(/task name/i)).toHaveValue('demo.echo')
      expect(screen.getByLabelText(/queue name/i)).toHaveValue('default')
      expect(screen.getByLabelText('Maximum attempts')).toHaveValue(3)
    })
  })

  describe('API error handling', () => {
    it('shows an ApiError message for a failed request', async () => {
      mockCreateJob.mockRejectedValueOnce(
        new ApiError('Task is not registered', 400),
      )

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Task is not registered',
      )
    })

    it('shows the duplicate idempotency message for HTTP 409', async () => {
      mockCreateJob.mockRejectedValueOnce(
        new ApiError('Conflict', 409),
      )

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'A job with this idempotency key already exists. Use a different key.',
      )
    })

    it('uses ApiError details when they are a string', async () => {
      mockCreateJob.mockRejectedValueOnce(
        new ApiError('Generic error', 400, 'Invalid task configuration'),
      )

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Invalid task configuration',
      )
    })

    it('uses the ApiError message when details are not a string', async () => {
      mockCreateJob.mockRejectedValueOnce(
        new ApiError('Request rejected', 422, { reason: 'invalid' }),
      )

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Request rejected',
      )
    })

    it('shows a regular Error message', async () => {
      mockCreateJob.mockRejectedValueOnce(
        new Error('Network connection failed'),
      )

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Network connection failed',
      )
    })

    it('shows a fallback message for an unknown error', async () => {
      mockCreateJob.mockRejectedValueOnce('unexpected failure')

      renderPage()
      submitForm()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to create the job. Please try again.',
      )
    })

    it('allows another submission after an API failure', async () => {
      mockCreateJob
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(createdJob)

      renderPage()

      submitForm()

      expect(await screen.findByRole('alert')).toBeInTheDocument()

      submitForm()

      expect(
        await screen.findByRole('heading', {
          name: 'Your job has been created.',
        }),
      ).toBeInTheDocument()

      expect(mockCreateJob).toHaveBeenCalledTimes(2)
    })
  })

  describe('reset and navigation', () => {
    it('resets all form fields to their defaults', async () => {
      const user = userEvent.setup()
      renderPage()

      await user.clear(screen.getByLabelText(/task name/i))
      await user.type(screen.getByLabelText(/task name/i), 'demo.add')

      await user.clear(screen.getByLabelText(/queue name/i))
      await user.type(screen.getByLabelText(/queue name/i), 'priority')

      await user.clear(screen.getByLabelText('Maximum attempts'))
      await user.type(screen.getByLabelText('Maximum attempts'), '8')

      await user.clear(screen.getByLabelText('Idempotency key'))
      await user.type(
        screen.getByLabelText('Idempotency key'),
        'test-key',
      )

      await user.click(
        screen.getByRole('button', { name: 'Reset form' }),
      )

      expect(screen.getByLabelText(/task name/i)).toHaveValue('demo.echo')
      expect(screen.getByLabelText(/queue name/i)).toHaveValue('default')
      expect(screen.getByLabelText('Priority')).toHaveValue('5')
      expect(screen.getByLabelText('Maximum attempts')).toHaveValue(3)
      expect(screen.getByLabelText('Scheduled execution time')).toHaveValue('')
      expect(screen.getByLabelText('Idempotency key')).toHaveValue('')
    })

    it('navigates back to the jobs page', async () => {
      const user = userEvent.setup()
      renderPage()

      await user.click(
        screen.getByRole('button', { name: /back to jobs/i }),
      )

      expect(mockNavigate).toHaveBeenCalledWith('/jobs')
    })
  })
})
