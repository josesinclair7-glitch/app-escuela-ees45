"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";

/**
 * Inicializa Firebase Cloud Messaging (FCM) automáticamente cuando la app
 * corre empaquetada en Android con Capacitor, y registra el token en el servidor.
 */
export default function PushNotificationsInit() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let mounted = true;

    async function setupPush() {
      try {
        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === "prompt") {
          permStatus = await PushNotifications.requestPermissions();
        }
        if (permStatus.receive !== "granted") return;

        await PushNotifications.addListener("registration", async (token) => {
          if (!mounted || !token?.value) return;
          await fetch("/api/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pushToken: token.value }),
          }).catch(() => {});
        });

        await PushNotifications.register();
      } catch (err) {
        console.warn("[push] No se pudo registrar FCM en este dispositivo:", err);
      }
    }

    setupPush();

    return () => {
      mounted = false;
      PushNotifications.removeAllListeners().catch(() => {});
    };
  }, []);

  return null;
}
