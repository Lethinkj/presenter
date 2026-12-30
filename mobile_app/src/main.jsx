import { initAppearance } from './appearance'
import { Capacitor } from '@capacitor/core'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import Feedback from './Feedback.jsx'
import { registerSW } from 'virtual:pwa-register'

// Android serves assets from the installed APK, including while offline.
if (!Capacitor.isNativePlatform()) registerSW({ immediate: true })

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 20, color: 'white', background: '#990000', minHeight: '100vh', fontFamily: 'sans-serif' }}>
          <h2>App Crashed</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem' }}>{this.state.error?.toString()}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

initAppearance()

function Launch() {
  React.useEffect(() => {
    const launch = document.querySelector('#launch')
    if (!launch) return
    launch.classList.add('ready')
    const timer = setTimeout(() => launch.remove(), 700)
    return () => clearTimeout(timer)
  }, [])
  return null
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Launch />
    <ErrorBoundary>
      <App />
      <Feedback />
    </ErrorBoundary>
  </React.StrictMode>,
)
