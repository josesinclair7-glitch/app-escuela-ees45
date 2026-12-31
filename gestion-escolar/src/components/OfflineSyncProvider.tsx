"use client";

import { useEffect, useRef, useState } from "react";
import {
  cacheApiGet,
  readCachedApiGet,
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueue,
} from "@/lib/offline-sync";

export default function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const nativeFetchRef = useRef<typeof window.fetch | null>(null);

  async function refreshPending() {
    const q = await getOfflineQueue();
    setPendingCount(q.length);
  }

  async function runSync() {
    if (!nativeFetchRef.current || typeof navigator === "undefined" || !navigator.onLine) return;
    const before = await getOfflineQueue();
    if (before.length === 0) return;

    setSyncing(true);
    try {
      const res = await flushOfflineQueue(nativeFetchRef.current);
      setPendingCount(res.remaining);
      if (res.synced > 0) {
        setSyncStatus(
          `Sincronización automática completada: ${res.synced} cambio(s) aplicado(s) (Last-Write-Wins).`,
        );
        setTimeout(() => setSyncStatus(null), 6000);
      }
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") return;

    setIsOnline(navigator.onLine);
    refreshPending();

    // 1. Registrar Service Worker PWA para soporte offline de activos y navegación
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Silencioso en entornos sin soporte SW
      });
    }

    // 2. Interceptar window.fetch para caché de lectura GET y cola local-first de mutaciones JSON
    const originalFetch = window.fetch.bind(window);
    nativeFetchRef.current = originalFetch;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      const isSameOriginApi =
        urlStr.startsWith("/api/") ||
        (urlStr.startsWith(window.location.origin + "/api/"));

      const isAuthApi = urlStr.includes("/api/auth/");

      if (!isSameOriginApi || isAuthApi) {
        return originalFetch(input, init);
      }

      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const relativeUrl = urlStr.startsWith(window.location.origin)
        ? urlStr.slice(window.location.origin.length)
        : urlStr;

      // Lecturas GET: Network-first con caché local en IndexedDB
      if (method === "GET") {
        try {
          const res = await originalFetch(input, init);
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const clone = res.clone();
            clone
              .text()
              .then((txt) => cacheApiGet(relativeUrl, txt))
              .catch(() => {});
          }
          return res;
        } catch (err) {
          const cached = await readCachedApiGet(relativeUrl);
          if (cached !== null) {
            return new Response(cached, {
              status: 200,
              headers: {
                "Content-Type": "application/json",
                "X-GEI-Offline-Cache": "1",
              },
            });
          }
          throw err;
        }
      }

      // Mutaciones POST / PUT / PATCH / DELETE (solo cuerpos serializables; FormData binario requiere red)
      const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
      if (isFormData) {
        return originalFetch(input, init);
      }

      const bodyStr = typeof init?.body === "string" ? init.body : null;
      let contentType: string | null = "application/json";
      if (init?.headers) {
        const h = new Headers(init.headers);
        contentType = h.get("content-type") ?? contentType;
      }

      if (!navigator.onLine) {
        await enqueueOfflineMutation({ url: relativeUrl, method, body: bodyStr, contentType });
        await refreshPending();
        return new Response(
          JSON.stringify({
            ok: true,
            offlineQueued: true,
            message: "Guardado sin conexión (Modo Offline). Se sincronizará automáticamente al volver internet.",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json", "X-GEI-Offline-Queued": "1" },
          },
        );
      }

      try {
        return await originalFetch(input, init);
      } catch {
        // Error de red inesperado -> encolar localmente en IndexedDB
        await enqueueOfflineMutation({ url: relativeUrl, method, body: bodyStr, contentType });
        await refreshPending();
        return new Response(
          JSON.stringify({
            ok: true,
            offlineQueued: true,
            message: "Conexión interrumpida: cambio guardado en cola local para sincronización automática.",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json", "X-GEI-Offline-Queued": "1" },
          },
        );
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      runSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Intentar sincronizar cualquier pendiente previo al iniciar con red
    if (navigator.onLine) {
      runSync();
    }

    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {(!isOnline || pendingCount > 0 || syncStatus) && (
        <div
          className={`sticky top-0 z-40 px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border-b ${
            !isOnline
              ? "bg-amber-950/95 border-amber-400/60 text-amber-100"
              : pendingCount > 0
                ? "bg-cyan-950/95 border-cyan-400/50 text-cyan-100"
                : "bg-emerald-950/95 border-emerald-400/50 text-emerald-100"
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-base">
              {!isOnline ? "cloud_off" : pendingCount > 0 ? "sync" : "cloud_done"}
            </span>
            <span>
              {!isOnline
                ? `Modo Offline activo — Puede continuar trabajando; los cambios se guardan en este dispositivo (${pendingCount} pendiente/s).`
                : pendingCount > 0
                  ? `${pendingCount} cambio(s) pendiente(s) de sincronizar con el servidor (Last-Write-Wins).`
                  : syncStatus}
            </span>
          </div>
          {isOnline && pendingCount > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={runSync}
              className="px-3 py-1 rounded-lg bg-cyan-400 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
            >
              {syncing ? "Sincronizando..." : "Sincronizar ahora"}
            </button>
          )}
        </div>
      )}
      {children}
    </>
  );
}
