import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' lets the same build run on GitHub Pages or any static host
export default defineConfig({
  base: './',
  plugins: [react()],
})
