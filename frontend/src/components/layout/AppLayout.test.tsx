import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AppLayout from './AppLayout'

function renderLayout(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="*" element={<div>Test page content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('Application layout', () => {
  it('renders the ForgeFlow branding and workspace', () => {
    renderLayout()

    const sidebar = screen.getByRole('complementary', {
      name: 'Main navigation',
    })

    expect(within(sidebar).getByText('ForgeFlow')).toBeInTheDocument()
    expect(screen.getByText('JOB ORCHESTRATION')).toBeInTheDocument()
    expect(screen.getByText('Development')).toBeInTheDocument()
    expect(screen.getByText('System operational')).toBeInTheDocument()
    expect(screen.getByText('ForgeFlow v0.1.0')).toBeInTheDocument()
  })

  it('renders all main navigation links', () => {
    renderLayout()

    const sidebar = screen.getByRole('complementary', {
      name: 'Main navigation',
    })
    const navigation = within(sidebar).getByRole('navigation')

    const expectedLinks = [
      ['Overview', '/'],
      ['Jobs', '/jobs'],
      ['Queues', '/queues'],
      ['Execution History', '/history'],
      ['Dead Letter Queue', '/dead-letter'],
      ['Workers', '/workers'],
      ['Settings', '/settings'],
      ['Documentation', '/docs'],
    ]

    for (const [label, path] of expectedLinks) {
      expect(
        within(navigation).getByRole('link', { name: label }),
      ).toHaveAttribute('href', path)
    }
  })

  it.each([
    ['/', 'Overview'],
    ['/jobs', 'Jobs'],
    ['/jobs/new', 'Create Job'],
    ['/jobs/123', 'Job Details'],
    ['/queues', 'Queues'],
    ['/history', 'Execution History'],
    ['/dead-letter', 'Dead Letter Queue'],
    ['/workers', 'Workers'],
    ['/workers/123', 'Worker Details'],
    ['/settings', 'Settings'],
    ['/docs', 'Documentation'],
    ['/unknown', 'ForgeFlow'],
  ])('displays the correct page title for %s', (path, expectedTitle) => {
    renderLayout(path)

    expect(
      screen.getByText(expectedTitle, { selector: 'strong' }),
    ).toBeInTheDocument()
  })

  it('marks the current navigation link as active', () => {
    renderLayout('/jobs')

    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveClass('active')
    expect(screen.getByRole('link', { name: 'Queues' })).not.toHaveClass(
      'active',
    )
  })

  it('keeps Jobs active on nested job routes', () => {
    renderLayout('/jobs/new')

    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveClass('active')
  })

  it('opens the mobile navigation menu', () => {
    renderLayout()

    const menuButton = screen.getByRole('button', {
      name: 'Open navigation menu',
    })

    const sidebar = screen.getByRole('complementary', {
      name: 'Main navigation',
    })

    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar).not.toHaveClass('sidebar-open')

    fireEvent.click(menuButton)

    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    expect(sidebar).toHaveClass('sidebar-open')
    expect(
      within(sidebar).getByRole('button', {
        name: 'Close navigation menu',
      }),
    ).toBeInTheDocument()
  })

  it('closes the mobile navigation using the sidebar close button', () => {
    renderLayout()

    const menuButton = screen.getByRole('button', {
      name: 'Open navigation menu',
    })

    const sidebar = screen.getByRole('complementary', {
      name: 'Main navigation',
    })

    fireEvent.click(menuButton)

    fireEvent.click(
      within(sidebar).getByRole('button', {
        name: 'Close navigation menu',
      }),
    )

    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar).not.toHaveClass('sidebar-open')
  })

  it('closes the mobile navigation using the overlay', () => {
    renderLayout()

    const menuButton = screen.getByRole('button', {
      name: 'Open navigation menu',
    })

    fireEvent.click(menuButton)

    const overlay = document.querySelector('.mobile-overlay')
    expect(overlay).toBeInTheDocument()

    fireEvent.click(overlay as HTMLElement)

    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes the mobile navigation after selecting a navigation link', () => {
    renderLayout()

    const menuButton = screen.getByRole('button', {
      name: 'Open navigation menu',
    })

    fireEvent.click(menuButton)
    fireEvent.click(screen.getByRole('link', { name: 'Queues' }))

    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('renders the nested page content', () => {
    renderLayout()

    expect(screen.getByText('Test page content')).toBeInTheDocument()
  })
})