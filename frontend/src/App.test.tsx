
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from './App'

vi.mock('./pages/Overview', () => ({
  default: () => <div>Overview test page</div>,
}))

vi.mock('./pages/Jobs', () => ({
  default: () => <div>Jobs test page</div>,
}))

vi.mock('./pages/CreateJob', () => ({
  default: () => <div>Create Job test page</div>,
}))

vi.mock('./pages/JobDetails', () => ({
  default: () => <div>Job Details test page</div>,
}))

vi.mock('./pages/Queues', () => ({
  default: () => <div>Queues test page</div>,
}))

vi.mock('./pages/History', () => ({
  default: () => <div>Execution History test page</div>,
}))

vi.mock('./pages/DeadLetterQueue', () => ({
  default: () => <div>Dead Letter Queue test page</div>,
}))

vi.mock('./pages/Workers', () => ({
  default: () => <div>Workers test page</div>,
}))

vi.mock('./pages/WorkerDetails', () => ({
  default: () => <div>Worker Details test page</div>,
}))

vi.mock('./pages/Settings', () => ({
  default: () => <div>Settings test page</div>,
}))

vi.mock('./pages/Documentation', () => ({
  default: () => <div>Documentation test page</div>,
}))

describe('Application routing', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })

  const routes = [
    ['/', 'Overview', 'Overview test page'],
    ['/jobs', 'Jobs', 'Jobs test page'],
    ['/jobs/new', 'Create Job', 'Create Job test page'],
    ['/jobs/job-123', 'Job Details', 'Job Details test page'],
    ['/queues', 'Queues', 'Queues test page'],
    ['/history', 'Execution History', 'Execution History test page'],
    ['/dead-letter', 'Dead Letter Queue', 'Dead Letter Queue test page'],
    ['/workers', 'Workers', 'Workers test page'],
    ['/workers/worker-123', 'Worker Details', 'Worker Details test page'],
    ['/settings', 'Settings', 'Settings test page'],
    ['/docs', 'Documentation', 'Documentation test page'],
  ]

  it.each(routes)(
    'renders the correct page and title for %s',
    async (path, title, pageContent) => {
      window.history.pushState({}, '', path)

      render(<App />)

      expect(await screen.findByText(pageContent)).toBeInTheDocument()
      expect(screen.getByText(title, { selector: 'strong' })).toBeInTheDocument()
    },
  )

  it('renders the not-found page for an unknown route', async () => {
    window.history.pushState({}, '', '/unknown-route')

    render(<App />)

    expect(
      await screen.findByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument()

    expect(screen.getByText('ForgeFlow', { selector: 'strong' })).toBeInTheDocument()
  })
})
