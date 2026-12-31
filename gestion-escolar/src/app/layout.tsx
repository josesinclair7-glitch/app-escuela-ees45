import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GESTIÓN ESCOLAR INTEGRAL — E.E.S. N° 45 (PBA)",
  description:
    "Sistema Integral de Gestión Escolar para Educación Secundaria Orientada en Ciencias Sociales — E.E.S. N° 45 (Resolución Conjunta 1650/24).",
  manifest: "/manifest.json",
  icons: {
    icon: "/escudo-ees45.jpeg",
    shortcut: "/escudo-ees45.jpeg",
    apple: "/escudo-ees45.jpeg",
  },
};

export const viewport: Viewport = {
  themeColor: "#070B14",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700&family=Source+Code+Pro:wght@500;600&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased selection:bg-cyan-400 selection:text-slate-950">
        {children}
      </body>
    </html>
  );
}
