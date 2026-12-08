
import { lazy, Suspense } from 'react'
import './App.css'
import { BrowserRouter, Route, Routes } from 'react-router-dom'

import AppLayout from './components/layout/AppLayout'

const Overview = lazy(() => import('./pages/Overview'))
const Jobs = lazy(() => import('./pages/Jobs'))
const CreateJob = lazy(() => import('./pages/CreateJob'))
const JobDetails = lazy(() => import('./pages/JobDetails'))
const Queues = lazy(() => import('./pages/Queues'))
const History = lazy(() => import('./pages/History'))
const DeadLetterQueue = lazy(() => import('./pages/DeadLetterQueue'))
const Workers = lazy(() => import('./pages/Workers'))
const WorkerDetails = lazy(() => import('./pages/WorkerDetails'))
const Settings = lazy(() => import('./pages/Settings'))
const Documentation = lazy(() => import('./pages/Documentation'))

function PageLoader() {
  return (
    <div className="page-content">
      <div className="panel">
        <div className="table-message">Loading page...</div>
      </div>
    </div>
  )
}

function NotFound() {
  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <h1>Page not found</h1>
          <p>The page you're looking for doesn't exist.</p>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<Overview />} />

            <Route path="jobs" element={<Jobs />} />
            <Route path="jobs/new" element={<CreateJob />} />
            <Route path="jobs/:jobId" element={<JobDetails />} />

            <Route path="queues" element={<Queues />} />
            <Route path="history" element={<History />} />
            <Route path="dead-letter" element={<DeadLetterQueue />} />

            <Route path="workers" element={<Workers />} />
            <Route
              path="workers/:workerId"
              element={<WorkerDetails />}
            />

            <Route path="settings" element={<Settings />} />
            <Route path="docs" element={<Documentation />} />

            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
