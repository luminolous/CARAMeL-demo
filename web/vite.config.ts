import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// GitHub Pages serves the site from /CARAMeL-demo/. `vite preview` also runs
// as "serve", so it needs the production base to find the built assets.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/CARAMeL-demo/' : '/',
  plugins: [react()],
  test: {
    environment: 'happy-dom',
  },
}))
