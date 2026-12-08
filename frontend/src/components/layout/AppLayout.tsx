
import { useState } from 'react'
import { Menu } from 'lucide-react'
import { useLocation, Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'

const pageTitles: Record<string, string> = {
  '/': 'Overview',
  '/jobs': 'Jobs',
  '/jobs/new': 'Create Job',
  '/queues': 'Queues',
  '/history': 'Execution History',
  '/dead-letter': 'Dead Letter Queue',
  '/workers': 'Workers',
  '/settings': 'Settings',
  '/docs': 'Documentation',
}

export default function AppLayout() {
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const pageTitle =
    pageTitles[location.pathname] ??
    (location.pathname.startsWith('/jobs/')
      ? 'Job Details'
      : location.pathname.startsWith('/workers/')
        ? 'Worker Details'
        : 'ForgeFlow')

  const closeSidebar = () => setSidebarOpen(false)

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button
          type="button"
          className="mobile-overlay"
          aria-label="Close navigation menu"
          onClick={closeSidebar}
        />
      )}

      <Sidebar
        isOpen={sidebarOpen}
        onClose={closeSidebar}
      />

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu"
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
              aria-controls="forgeflow-sidebar"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>

            <div className="breadcrumb">
              <span>Platform</span>
              <span className="breadcrumb-separator">/</span>
              <strong>{pageTitle}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="topbar-divider" />

            <div className="user-profile">
              <div className="user-avatar">FF</div>
              <div className="user-info">
                <span className="user-name">ForgeFlow</span>
                <span className="user-role">Control Panel</span>
              </div>
            </div>
          </div>
        </header>

        <div className="page-container">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
