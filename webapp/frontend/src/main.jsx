import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: '#181835',
            color: '#f1f5f9',
            border: '1px solid rgba(124, 58, 237, 0.3)',
            fontFamily: 'Inter, sans-serif',
          },
        }}
      />
      <App />
    </BrowserRouter>
  </React.StrictMode>
)
