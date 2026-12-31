"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { INSTITUTIONAL_WHATSAPP, NAV_ITEMS, ROLE_THEMES, type RoleKey } from "@/lib/themes";
import PushNotificationsInit from "@/components/PushNotificationsInit";

interface ShellUser {
  id: string;
  email: string;
  name: string;
  role: RoleKey;
  isTest: boolean;
}

interface SearchHit {
  id: string;
  legajo: string;
  lastName: string;
  firstName: string;
  dni: string;
  sectionLabel: string;
  status: string;
}

export default function AppShell({
  user,
  activeCycleYear,
  children,
}: {
  user: ShellUser;
  activeCycleYear: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = ROLE_THEMES[user.role];

  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [lightMode, setLightMode] = useState(false);
  const [fontSize, setFontSize] = useState<"sm" | "md" | "lg">("md");
  const [compact, setCompact] = useState(false);
  const [customPrimary, setCustomPrimary] = useState(theme.primary);
  const [unreadCount, setUnreadCount] = useState(0);

  const navItems = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(user.role)),
    [user.role],
  );

  const mobileTabs = useMemo(
    () => navItems.filter((item) => item.mobileQuick).slice(0, 5),
    [navItems],
  );

  // Aplicar paleta del perfil y preferencias visuales
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--role-primary", customPrimary);
    root.style.setProperty("--role-secondary", theme.secondary);
    root.style.setProperty("--role-container", theme.containerBg);
    root.style.setProperty("--role-glow", theme.borderGlow);
    root.classList.toggle("light-theme", lightMode);
    root.classList.toggle("font-sm", fontSize === "sm");
    root.classList.toggle("font-lg", fontSize === "lg");
    root.classList.toggle("density-compact", compact);
  }, [customPrimary, theme, lightMode, fontSize, compact]);

  // Cargar contador de notificaciones
  useEffect(() => {
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.unreadCount === "number") setUnreadCount(d.unreadCount);
      })
      .catch(() => {});
  }, [pathname]);

  // Buscador global (DNI, legajo, apellido/nombre, curso)
  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchHits([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.students) setSearchHits(d.students);
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, [searchQ]);

  return (
    <div className="min-h-screen w-full aero-canvas-glow flex flex-col lg:flex-row relative overflow-x-hidden pb-16 lg:pb-0">
      <PushNotificationsInit />
      {/* Barra superior móvil / tablet */}
      <header className="lg:hidden no-print flex items-center justify-between gap-3 px-4 py-2.5 glass-sidebar sticky top-0 z-30 border-b border-slate-700/50">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Abrir menú"
            onClick={() => setMobileDrawer(true)}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-900/70 border border-slate-700 flex items-center justify-center"
          >
            <span className="material-symbols-outlined">menu</span>
          </button>
          <img
            src="/escudo-ees45.jpeg"
            alt="Escudo E.E.S. N° 45"
            className="w-9 h-11 object-contain rounded-lg bg-slate-950/80 p-0.5 border border-cyan-400/30 shrink-0"
          />
          <div>
            <p className="text-sm font-bold leading-tight">E.E.S. N° 45</p>
            <p className="text-[11px] font-mono" style={{ color: customPrimary }}>
              {theme.shortLabel} · Ciclo {activeCycleYear}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPrefsOpen((v) => !v)}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900/70 border border-slate-700 flex items-center justify-center"
            aria-label="Preferencias visuales"
          >
            <span className="material-symbols-outlined text-[20px]">tune</span>
          </button>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900/70 border border-slate-700 flex items-center justify-center text-rose-400"
            aria-label="Cerrar sesión"
          >
            <span className="material-symbols-outlined text-[20px]">logout</span>
          </button>
        </div>
      </header>

      {/* Drawer móvil */}
      {mobileDrawer && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[82vw] glass-sidebar p-4 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">GESTIÓN ESCOLAR INTEGRAL</span>
                <button
                  type="button"
                  onClick={() => setMobileDrawer(false)}
                  className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(item.href + "/");
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setMobileDrawer(false)}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium min-h-[44px] transition ${
                        active ? "text-white border" : "text-slate-400 hover:text-white"
                      }`}
                      style={
                        active
                          ? { backgroundColor: theme.containerBg, borderColor: customPrimary }
                          : undefined
                      }
                    >
                      <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileDrawer(false)} />
        </div>
      )}

      {/* Sidebar escritorio */}
      <aside
        className={`hidden lg:flex lg:flex-col no-print shrink-0 min-h-screen glass-sidebar p-4 justify-between gap-4 sticky top-0 h-screen overflow-y-auto transition-all ${
          collapsed ? "w-[82px]" : "w-[272px]"
        }`}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Link href={user.role === "familia" ? "/familias" : "/dashboard"} className="flex items-center gap-2.5 min-w-0">
              <img
                src="/escudo-ees45.jpeg"
                alt="Escudo Oficial E.E.S. N° 45"
                className="w-11 h-13 object-contain rounded-xl bg-slate-950/85 p-0.5 border shrink-0"
                style={{
                  borderColor: customPrimary,
                  boxShadow: `0 0 16px ${theme.borderGlow}`,
                }}
              />
              {!collapsed && (
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">E.E.S. N° 45</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {user.role === "familia" ? "Portal de Familias" : "Cs. Sociales · 8 Secciones"}
                  </p>
                </div>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Colapsar menú"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-slate-900/60 border border-slate-700/60 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">
                {collapsed ? "chevron_right" : "menu_open"}
              </span>
            </button>
          </div>

          {!collapsed && (
            <div className="rounded-xl px-3 py-2 bg-slate-900/60 border border-slate-700/60 flex items-center justify-between text-xs">
              <span className="text-slate-400">Ciclo Lectivo</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: customPrimary }}>
                {activeCycleYear} · Res. 1650/24
              </span>
            </div>
          )}

          {!collapsed && (
            <div
              className="rounded-xl px-3 py-2 border text-xs flex items-center justify-between"
              style={{ backgroundColor: theme.containerBg, borderColor: theme.borderGlow }}
            >
              <span className="font-semibold" style={{ color: theme.badgeText }}>
                {theme.label}
              </span>
              {user.isTest && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  TEST
                </span>
              )}
            </div>
          )}

          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={`flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium min-h-[42px] transition ${
                    active ? "text-white border" : "text-slate-400 hover:text-white hover:bg-slate-800/40"
                  }`}
                  style={
                    active
                      ? {
                          backgroundColor: theme.containerBg,
                          borderColor: customPrimary,
                          boxShadow: `0 0 14px ${theme.borderGlow}`,
                        }
                      : undefined
                  }
                >
                  <span
                    className="material-symbols-outlined text-[20px] shrink-0"
                    style={active ? { color: customPrimary } : undefined}
                  >
                    {item.icon}
                  </span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Footer usuario */}
        <div className="border-t border-slate-700/60 pt-3 space-y-2">
          {!collapsed && (
            <div className="px-2">
              <p className="text-xs font-semibold truncate">{user.name}</p>
              <p className="text-[11px] text-slate-400 truncate font-mono">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="w-full min-h-[40px] rounded-xl bg-rose-950/40 border border-rose-500/30 text-rose-300 hover:bg-rose-950/70 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            {!collapsed && <span>Cerrar Sesión</span>}
          </button>
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Encabezado superior escritorio */}
        <div className="hidden lg:flex no-print items-center justify-between gap-4 px-6 py-3 border-b border-slate-800/70 glass-panel sticky top-0 z-20">
          {/* Buscador global: oculto para Familias y Docentes (no acceden a legajos generales) */}
          {user.role === "familia" ? (
            <div className="flex items-center gap-3 text-xs text-sky-300">
              <span className="material-symbols-outlined text-[18px]">chat</span>
              <span>Contacto institucional WhatsApp:</span>
              <a
                href={INSTITUTIONAL_WHATSAPP.url}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-mono font-semibold hover:bg-emerald-500/30"
              >
                {INSTITUTIONAL_WHATSAPP.display}
              </a>
            </div>
          ) : user.role === "docente" ? (
            <div className="text-xs text-slate-400">
              Espacio Docente — Acceso acotado a sus cursos y materias asignadas
            </div>
          ) : (
            <div className="relative w-full max-w-md">
              <span className="material-symbols-outlined text-slate-400 text-[18px] absolute left-3 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="search"
                value={searchQ}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar estudiante por apellido, DNI, legajo (ej: A1/2026) o curso..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-900/70 border border-slate-700/70 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              {searchOpen && searchHits.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-xl glass-panel shadow-2xl overflow-hidden z-40">
                  {searchHits.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={() => {
                        router.push(`/matriculacion?student=${s.id}`);
                        setSearchOpen(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-800/80 flex items-center justify-between gap-3 border-b border-slate-800/60 last:border-0 cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-semibold">
                          {s.lastName}, {s.firstName}
                        </p>
                        <p className="text-xs text-slate-400 font-mono">
                          Legajo {s.legajo} · DNI {s.dni}
                        </p>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300">
                        {s.sectionLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <Link
              href="/familias"
              className="relative min-w-[40px] min-h-[40px] rounded-xl bg-slate-900/60 border border-slate-700/70 flex items-center justify-center hover:border-cyan-400/50"
              title="Notificaciones y comunicados"
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setPrefsOpen((v) => !v)}
              className="min-h-[40px] px-3 rounded-xl bg-slate-900/60 border border-slate-700/70 text-xs font-medium flex items-center gap-1.5 hover:border-cyan-400/50 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">palette</span>
              <span>Apariencia</span>
            </button>
          </div>
        </div>

        {/* Panel flotante de personalización visual */}
        {prefsOpen && (
          <div className="no-print fixed right-4 top-16 z-50 w-72 glass-panel rounded-2xl p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Personalización Visual</span>
              <button type="button" onClick={() => setPrefsOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Tema</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setLightMode(false)}
                  className={`px-2.5 py-1 rounded-lg border cursor-pointer ${!lightMode ? "border-cyan-400 text-cyan-300" : "border-slate-700 text-slate-400"}`}
                >
                  Oscuro
                </button>
                <button
                  type="button"
                  onClick={() => setLightMode(true)}
                  className={`px-2.5 py-1 rounded-lg border cursor-pointer ${lightMode ? "border-cyan-500 text-cyan-600" : "border-slate-700 text-slate-400"}`}
                >
                  Claro
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Tamaño de letra</span>
              <div className="flex gap-1">
                {(["sm", "md", "lg"] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontSize(sz)}
                    className={`px-2 py-1 rounded-lg border uppercase cursor-pointer ${fontSize === sz ? "border-cyan-400 text-cyan-300" : "border-slate-700 text-slate-400"}`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Densidad compacta</span>
              <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Color principal</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={customPrimary}
                  onChange={(e) => setCustomPrimary(e.target.value)}
                  className="w-7 h-7 rounded cursor-pointer bg-transparent"
                />
                <button
                  type="button"
                  onClick={() => setCustomPrimary(theme.primary)}
                  className="text-[11px] text-slate-400 underline cursor-pointer"
                >
                  Restablecer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Contenido principal */}
        <main className="flex-1 p-4 md:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Navegación inferior Android / móvil */}
      <nav className="lg:hidden no-print fixed bottom-0 left-0 right-0 z-30 glass-sidebar border-t border-slate-700/60 flex items-center justify-around px-1 py-1">
        {mobileTabs.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.id}
              href={item.href}
              className="flex flex-col items-center justify-center min-w-[56px] min-h-[48px] px-1 rounded-xl text-[10px] font-medium"
              style={{ color: active ? customPrimary : "#94A3B8" }}
            >
              <span className="material-symbols-outlined text-[22px]">{item.icon}</span>
              <span className="truncate max-w-[68px]">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
