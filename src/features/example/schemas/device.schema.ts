import { z } from 'zod';

export const runtimePlatformSchema = z.enum(['android', 'ios', 'web']);

export const appMetadataSchema = z.object({
  name: z.string().min(1),
  id: z.string().min(1),
  version: z.string().min(1),
  build: z.string().min(1),
});

export const deviceHardwareInfoSchema = z.object({
  platform: runtimePlatformSchema,
  isNative: z.boolean(),
  model: z.string().min(1),
  manufacturer: z.string().min(1),
  osVersion: z.string().min(1),
  isVirtual: z.boolean(),
  webViewVersion: z.string().min(1),
  languageCode: z.string().min(1),
  deviceId: z.string().min(1),
});

export const nativeRuntimeSnapshotSchema = z.object({
  app: appMetadataSchema,
  device: deviceHardwareInfoSchema,
  collectedAt: z.string().datetime(),
});
