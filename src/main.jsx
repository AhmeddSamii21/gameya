import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/baloo-bhaijaan-2/600.css'
import '@fontsource/baloo-bhaijaan-2/700.css'
import '@fontsource/readex-pro/400.css'
import '@fontsource/readex-pro/500.css'
import '@fontsource/readex-pro/600.css'
import './index.css'
import Root from './Root'
import { ErrorBoundary } from './ErrorBoundary.jsx'

// Capture the install prompt as early as possible so App can show the
// install card; App also listens for the event itself.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  window.__gameyaInstallPrompt = event
  window.dispatchEvent(new CustomEvent('gameya:install-prompt'))
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
)

// Register the service worker in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .then((registration) => {
        registration.update().catch(() => {})
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing
          if (!installing) return
          const check = () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              window.__gameyaUpdateAvailable = true
              window.dispatchEvent(new CustomEvent('gameya:update-available'))
            }
          }
          installing.addEventListener('statechange', check)
          check()
        })
      })
      .catch(() => {})
  })
}
