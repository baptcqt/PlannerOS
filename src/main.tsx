import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installKeyboardGuard } from './lib/keyboard'
import { ErrorBoundary } from './components/common/ErrorBoundary'

// App installée sur iPhone ou iPad (écran d'accueil) : voir html.ios-app dans index.css
if ((navigator as Navigator & { standalone?: boolean }).standalone) document.documentElement.classList.add('ios-app')

installKeyboardGuard()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
