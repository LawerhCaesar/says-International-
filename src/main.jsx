import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import './index.css'

// Preserve legacy bookmarks that predate HashRouter.
if (!location.hash && /^\/(admin|teacher|accountant|student|parent)\/?$/.test(location.pathname)) {
  history.replaceState(null, '', '/' + location.search + '#' + location.pathname.replace(/\/$/, ''))
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
