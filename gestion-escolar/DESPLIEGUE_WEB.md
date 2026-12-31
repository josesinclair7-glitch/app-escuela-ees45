# Despliegue Web en Producción — App Escolar E.E.S. N° 45

La aplicación ya funciona **sin entorno de prueba** (acceso exclusivo por **Google OAuth 2.0** con validación de dominio `@abc.gob.ar` + lista de usuarios autorizados por Conducción y familias vinculadas).

---

## 1. Base de datos PostgreSQL en la nube (Supabase o Neon — Plan Gratuito)
1. Creá un proyecto en **Supabase** (https://supabase.com) o **Neon** (https://neon.tech).
2. Copiá la cadena de conexión **PostgreSQL** (`DATABASE_URL`), por ejemplo:
   `postgresql://postgres:[PASSWORD]@db.[PROYECTO].supabase.co:5432/postgres`
3. Las migraciones de Drizzle (`drizzle/`) se ejecutan automáticamente al iniciar la aplicación contra `DATABASE_URL`.

---

## 2. Credenciales Google OAuth 2.0 (Google Cloud Console)
1. Ingresá a https://console.cloud.google.com/apis/credentials
2. Creá (o editá) un **ID de cliente de OAuth 2.0** de tipo **Aplicación web**.
3. Agregá en **URI de redirección autorizados**:
   - `https://TU-DOMINIO.vercel.app/api/auth/callback/google`
4. Copiá **Client ID** (`GOOGLE_CLIENT_ID`) y **Client Secret** (`GOOGLE_CLIENT_SECRET`).

---

## 3. Publicación en Vercel desde GitHub (3 minutos)
1. Entrá a https://vercel.com/new e importá el repositorio `josesinclair7-glitch/app-escuela-ees45`.
2. En **Root Directory**, seleccioná **`gestion-escolar`** (muy importante, ya que la app Next.js está dentro de esa carpeta).
3. En **Environment Variables**, cargá las 5 variables obligatorias:
   - `DATABASE_URL` → cadena PostgreSQL de Supabase/Neon
   - `AUTH_SECRET` → clave aleatoria larga (ej. generada con `openssl rand -base64 32`)
   - `NEXTAUTH_URL` → `https://TU-DOMINIO.vercel.app`
   - `GOOGLE_CLIENT_ID` → de Google Cloud Console
   - `GOOGLE_CLIENT_SECRET` → de Google Cloud Console
4. Hacé clic en **Deploy**.
5. Verificá que la app respondió correctamente visitando:
   - `https://TU-DOMINIO.vercel.app/api/health`
   - `https://TU-DOMINIO.vercel.app/login`
