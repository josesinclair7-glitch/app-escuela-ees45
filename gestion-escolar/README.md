# GESTIÓN ESCOLAR INTEGRAL — E.E.S. N° 45 (PBA)

Plataforma institucional completa para Educación Secundaria Orientada en **Ciencias Sociales** de la Provincia de Buenos Aires (8 secciones iniciales), diseñada sobre la **Resolución Conjunta 1650/24 (DGCyE)** y sus ocho anexos, Ley Provincial 13.688 y Ley 25.326 de Protección de Datos Personales.

## Inicio rápido (Local)

```bash
cd gestion-escolar
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Abrir `http://localhost:3000`.

### Cuentas de prueba (`isTest: true`)
- **Conducción**: `conduccion.ees45@abc.gob.ar`
- **Docente**: `docente.ees45@abc.gob.ar`
- **Preceptor**: `preceptor.ees45@abc.gob.ar`
- **EOE**: `eoe.ees45@abc.gob.ar`
- **Familia**: `familia.prueba@gmail.com`

## Producción (Supabase + Google OAuth 2.0 + FCM)
1. Copiar `.env.example` a `.env.local` y completar `DATABASE_URL` (PostgreSQL / Supabase), `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SMTP_*` y `FIREBASE_*`.
2. Configurar `ALLOW_DEV_LOGIN=false` en producción.
3. Ejecutar `npm run db:migrate` y aplicar `supabase/rls_policies.sql` en el proyecto Supabase.

## Empaquetado Android (Capacitor)
1. Configurar `CAPACITOR_SERVER_URL` hacia la URL HTTPS de producción (o `http://10.0.2.2:3000` en emulador).
2. Ejecutar `npx cap add android` y `npm run android:sync`, luego abrir con `npm run android:open` (Android Studio).

## Pruebas
```bash
npm run typecheck
npm test
npm run build
```
