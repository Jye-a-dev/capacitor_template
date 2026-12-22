import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Globe, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { env } from '@/config/env';
import { StatusCard } from '@/features/example/components/StatusCard';
import {
  getNativeRuntimeSnapshot,
  observeAppForeground,
} from '@/features/example/services/deviceService';
import type { NativeRuntimeSnapshot } from '@/features/example/types/device.types';
import { cn } from '@/lib/utils';

export function DeviceDashboard() {
  const [snapshot, setSnapshot] = useState<NativeRuntimeSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isForeground, setIsForeground] = useState<boolean>(true);

  const handleRefresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const next = await getNativeRuntimeSnapshot();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read device runtime info');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getNativeRuntimeSnapshot()
      .then((next) => {
        if (active) {
          setSnapshot(next);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to read device runtime info');
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    const unsubscribe = observeAppForeground((foreground) => {
      setIsForeground(foreground);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-950 p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Pure Capacitor 9 + React 19 + Tailwind v4</span>
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
              isForeground
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-amber-500/15 text-amber-300',
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                isForeground ? 'bg-emerald-400' : 'bg-amber-400',
              )}
            />
            {isForeground ? 'Foreground Active' : 'Background'}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {snapshot?.app.name ?? 'Capacitor Template'}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              App ID:{' '}
              <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">
                {snapshot?.app.id ?? 'com.template.capacitor'}
              </code>
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isLoading}
            className={cn(
              'inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-100 transition hover:bg-zinc-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60',
            )}
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
            <span>{isLoading ? 'Refreshing...' : 'Refresh Runtime'}</span>
          </button>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          {error}
        </div>
      ) : null}

      <section aria-label="Runtime diagnostics" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatusCard
          title="Runtime Mode"
          value={
            snapshot ? (snapshot.device.isNative ? 'Native Bridge' : 'Web Preview') : 'Loading...'
          }
          subtitle={snapshot ? `Platform: ${snapshot.device.platform.toUpperCase()}` : undefined}
          accent={snapshot?.device.isNative ? 'emerald' : 'sky'}
          icon={<Smartphone className="h-5 w-5" />}
        />

        <StatusCard
          title="Hardware & OS"
          value={
            snapshot ? `${snapshot.device.manufacturer} ${snapshot.device.model}` : 'Loading...'
          }
          subtitle={
            snapshot
              ? `OS ${snapshot.device.osVersion} · ${snapshot.device.isVirtual ? 'Emulator' : 'Physical / Host'}`
              : undefined
          }
          accent="amber"
          icon={<Cpu className="h-5 w-5" />}
        />

        <StatusCard
          title="WebView / Locale"
          value={snapshot ? snapshot.device.languageCode.toUpperCase() : 'Loading...'}
          subtitle={snapshot ? `Engine: ${snapshot.device.webViewVersion}` : undefined}
          accent="zinc"
          icon={<Globe className="h-5 w-5" />}
        />

        <StatusCard
          title="API Endpoint (Zod)"
          value={env.API_BASE_URL}
          subtitle={`App URL: ${env.APP_URL} (${env.MODE})`}
          accent="emerald"
          icon={<Activity className="h-5 w-5" />}
        />
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-semibold text-zinc-200">Native Bridge Snapshot</h2>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300">
          {snapshot ? JSON.stringify(snapshot, null, 2) : 'Collecting runtime snapshot...'}
        </pre>
      </section>
    </main>
  );
}
