import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import type {
  AppMetadata,
  DeviceHardwareInfo,
  RuntimePlatform,
} from '@/features/example/types/device.types';

function normalizePlatform(raw: string): RuntimePlatform {
  if (raw === 'android' || raw === 'ios') {
    return raw;
  }
  return 'web';
}

export async function fetchAppMetadata(): Promise<AppMetadata> {
  if (!Capacitor.isNativePlatform()) {
    return {
      name: 'Capacitor Template (Web Preview)',
      id: 'com.template.capacitor',
      version: '0.1.0',
      build: 'web',
    };
  }

  try {
    const info = await App.getInfo();
    return {
      name: info.name || 'Capacitor Template',
      id: info.id || 'com.template.capacitor',
      version: info.version || '0.1.0',
      build: info.build || '1',
    };
  } catch {
    return {
      name: 'Capacitor Template',
      id: 'com.template.capacitor',
      version: '0.1.0',
      build: 'unknown',
    };
  }
}

export async function fetchDeviceHardwareInfo(): Promise<DeviceHardwareInfo> {
  const isNative = Capacitor.isNativePlatform();
  const platform = normalizePlatform(Capacitor.getPlatform());

  try {
    const [info, idResult, langResult] = await Promise.all([
      Device.getInfo(),
      Device.getId().catch(() => ({ identifier: 'web-browser-session' })),
      Device.getLanguageCode().catch(() => ({
        value: typeof navigator !== 'undefined' ? navigator.language : 'en',
      })),
    ]);

    return {
      platform,
      isNative,
      model: info.model || 'Browser',
      manufacturer: info.manufacturer || 'Web Engine',
      osVersion: info.osVersion || 'N/A',
      isVirtual: Boolean(info.isVirtual),
      webViewVersion: info.webViewVersion || navigator.userAgent.slice(0, 32) || 'N/A',
      languageCode: langResult.value || 'en',
      deviceId: idResult.identifier || 'unavailable',
    };
  } catch {
    return {
      platform,
      isNative,
      model: 'Web Browser',
      manufacturer: 'Unknown',
      osVersion: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
      isVirtual: false,
      webViewVersion: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 32) : 'Web',
      languageCode: typeof navigator !== 'undefined' ? navigator.language : 'en',
      deviceId: 'web-fallback',
    };
  }
}

export function subscribeAppStateChange(onChange: (isActive: boolean) => void): () => void {
  if (!Capacitor.isNativePlatform()) {
    const handleVisibility = () => {
      onChange(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }

  let removed = false;
  let removeHandle: (() => Promise<void>) | undefined;

  void App.addListener('appStateChange', ({ isActive }) => {
    if (!removed) {
      onChange(isActive);
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      removeHandle = () => listener.remove();
    }
  });

  return () => {
    removed = true;
    if (removeHandle) {
      void removeHandle();
    }
  };
}
