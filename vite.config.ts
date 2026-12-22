import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawPort = process.env.PORT ?? env.PORT ?? '8000';
  const parsedPort = Number.parseInt(rawPort, 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8000;

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    envPrefix: ['VITE_', 'APP_', 'API_'],
    define: {
      'import.meta.env.VITE_APP_URL': JSON.stringify(
        process.env.APP_URL ?? env.APP_URL ?? `http://localhost:${port}`,
      ),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(
        process.env.API_BASE_URL ?? env.API_BASE_URL ?? 'http://localhost:3000/api',
      ),
    },
    server: {
      host: true,
      port,
      strictPort: true,
    },
    preview: {
      host: true,
      port,
    },
  };
});
