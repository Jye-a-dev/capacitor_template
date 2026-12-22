import {
  fetchAppMetadata,
  fetchDeviceHardwareInfo,
  subscribeAppStateChange,
} from '@/features/example/api/nativeDeviceApi';
import { nativeRuntimeSnapshotSchema } from '@/features/example/schemas/device.schema';
import type { NativeRuntimeSnapshot } from '@/features/example/types/device.types';

export async function getNativeRuntimeSnapshot(): Promise<NativeRuntimeSnapshot> {
  const [app, device] = await Promise.all([fetchAppMetadata(), fetchDeviceHardwareInfo()]);

  return nativeRuntimeSnapshotSchema.parse({
    app,
    device,
    collectedAt: new Date().toISOString(),
  });
}

export function observeAppForeground(onChange: (isActive: boolean) => void): () => void {
  return subscribeAppStateChange(onChange);
}
