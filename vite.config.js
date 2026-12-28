import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { exeConsole } from './server/plugin.js'

const { remote } = JSON.parse(readFileSync('config.json', 'utf8'))

export default defineConfig({
  plugins: [svelte(), exeConsole()],
  // Solo loopback: la consola ejecuta agentes con tus permisos. Tailscale llega por `tailscale serve`.
  server: { host: '127.0.0.1', port: 5199, strictPort: true, allowedHosts: remote ? [remote.host] : [] },
})
