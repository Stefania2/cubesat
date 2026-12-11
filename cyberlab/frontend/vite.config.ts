import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// El laboratorio usa puertos propios (5180 / 8100) para convivir con la
// plataforma de telemetría (5173 / 8000). LAB_API y LAB_PUERTO permiten
// levantar una segunda copia para pruebas sin tocar la que está en uso.
declare const process: { env: Record<string, string | undefined> }
const api = process.env.LAB_API ?? 'http://127.0.0.1:8100'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Las páginas se cargan de forma diferida (main.tsx). El único fragmento grande
  // que queda es Satelite3D (three.js, ~0,9 MB), que solo se descarga al abrir
  // Mission Control; el aviso por defecto (500 kB) saltaría siempre por él.
  build: { chunkSizeWarningLimit: 1000 },
  server: {
    port: Number(process.env.LAB_PUERTO ?? 5180),
    strictPort: true,
    proxy: {
      '/api': api,
      '/ws': { target: api.replace(/^http/, 'ws'), ws: true },
    },
  },
})
