import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ar.gob.abc.ees45.gestionescolar",
  appName: "Gestión Escolar Integral EES45",
  webDir: "public",
  server: {
    // En producción apuntar al dominio HTTPS del servidor Next.js (ej. https://ees45.edu.ar)
    url: process.env.CAPACITOR_SERVER_URL || "http://10.0.2.2:3000",
    cleartext: true,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
