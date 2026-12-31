import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './components/ErrorBoundary'
import { SettingsProvider } from './settings'
import { installMotionVars } from './motion'
import { installScrollbarVar } from './scrollbar'
import { installViewportVars } from './viewport'

installMotionVars()
installViewportVars()
installScrollbarVar()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </ErrorBoundary>
  </StrictMode>,
)
