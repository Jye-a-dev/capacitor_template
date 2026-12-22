export type RuntimePlatform = 'android' | 'ios' | 'web';

export interface AppMetadata {
  name: string;
  id: string;
  version: string;
  build: string;
}

export interface DeviceHardwareInfo {
  platform: RuntimePlatform;
  isNative: boolean;
  model: string;
  manufacturer: string;
  osVersion: string;
  isVirtual: boolean;
  webViewVersion: string;
  languageCode: string;
  deviceId: string;
}

export interface NativeRuntimeSnapshot {
  app: AppMetadata;
  device: DeviceHardwareInfo;
  collectedAt: string;
}
