import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'


// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|react-router-dom|scheduler)[\\/]/ },
            { name: 'xlsx-vendor', test: /node_modules[\\/]xlsx[\\/]/ },
            { name: 'pdf-vendor', test: /node_modules[\\/]pdfjs-dist[\\/]/ },
            { name: 'konva-vendor', test: /node_modules[\\/](konva|react-konva)[\\/]/ },
            { name: 'editor-vendor', test: /node_modules[\\/](quill|react-quill-new|mammoth)[\\/]/ },
            { name: 'icons-vendor', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: true,
    allowedHosts: true,
  },
})
