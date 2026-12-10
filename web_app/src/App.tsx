import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ToastProvider } from './components/common/Toast'
import { ClaimDetails } from './pages/ClaimDetails'
import { Dashboard } from './pages/Dashboard'
import { DocumentProcessing } from './pages/DocumentProcessing'
import { History } from './pages/History'

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/history" element={<History />} />
          <Route path="/history/:claimId" element={<ClaimDetails />} />
          <Route path="/processing" element={<DocumentProcessing />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  )
}

export default App
