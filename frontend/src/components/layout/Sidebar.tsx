
import { NavLink } from 'react-router-dom'
import {
  Activity,
  BookOpen,
  BriefcaseBusiness,
  Clock3,
  LayoutDashboard,
  ListChecks,
  Settings,
  ShieldAlert,
  Workflow,
  X,
} from 'lucide-react'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
}

const navigationItems = [
  { label: 'Overview', path: '/', icon: LayoutDashboard, end: true },
  { label: 'Jobs', path: '/jobs', icon: BriefcaseBusiness },
  { label: 'Queues', path: '/queues', icon: ListChecks },
  { label: 'Execution History', path: '/history', icon: Clock3 },
  { label: 'Dead Letter Queue', path: '/dead-letter', icon: ShieldAlert },
  { label: 'Workers', path: '/workers', icon: Activity },
]

const secondaryItems = [
  { label: 'Settings', path: '/settings', icon: Settings },
  { label: 'Documentation', path: '/docs', icon: BookOpen },
]

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  return (
    <aside
      id="forgeflow-sidebar"
      className={`sidebar${isOpen ? ' sidebar-open' : ''}`}
      aria-label="Main navigation"
    >
      <div className="sidebar-brand">
        <div className="brand-icon">
          <Workflow size={22} />
        </div>

        <div className="brand-text">
          <span className="brand-name">ForgeFlow</span>
          <span className="brand-subtitle">JOB ORCHESTRATION</span>
        </div>

        <button
          type="button"
          className="sidebar-close icon-button"
          aria-label="Close navigation menu"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>

      <div className="sidebar-workspace">
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace-name">
          <span className="workspace-dot" />
          <span>Development</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        <div className="nav-section-label">PLATFORM</div>

        {navigationItems.map((item) => {
          const Icon = item.icon

          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}

        <div className="nav-section-label nav-section-secondary">
          PREFERENCES
        </div>

        {secondaryItems.map((item) => {
          const Icon = item.icon

          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={onClose}
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-status">
          <span className="status-indicator" />
          <span>System operational</span>
        </div>
        <div className="sidebar-version">ForgeFlow v0.1.0</div>
      </div>
    </aside>
  )
}
