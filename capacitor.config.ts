import 'dotenv/config';
import type { CapacitorConfig } from '@capacitor/cli';

const port = process.env.PORT || '8000';
const liveReload = process.env.CAP_LIVE_RELOAD === '1';
const liveReloadUrl = process.env.PORT
  ? `http://localhost:${port}`
  : process.env.APP_URL || `http://localhost:${port}`;

const config: CapacitorConfig = {
  appId: 'com.template.capacitor',
  appName: 'Capacitor Template',
  webDir: 'dist',
  backgroundColor: '#09090b',
  plugins: {
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
  },
  ...(liveReload
    ? {
        server: {
          url: liveReloadUrl,
          cleartext: true,
        },
      }
    : {}),
};

export default config;
