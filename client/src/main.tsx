import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/albert-sans'
import '@fontsource-variable/spline-sans-mono'
import './styles/tokens.css'
import { WorkspaceApp } from './local/WorkspaceApp'
import { registerOffline } from './local/offline'
registerOffline()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceApp />
  </React.StrictMode>,
)
