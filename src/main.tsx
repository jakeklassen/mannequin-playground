import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'

console.info('Mannequin Playground build', import.meta.env.VITE_BUILD_ID)
createRoot(document.getElementById('root')!).render(<App />)
