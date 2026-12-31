"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  buildDailyWelcomeCard,
  extractFirstName,
  type DailyWelcomeCardData,
  type DailyWelcomeContext,
  type WelcomeCategory,
  type WelcomeRole,
} from "@/lib/daily-welcome";

interface Props {
  user: {
    id: string;
    name: string;
    role: WelcomeRole;
  };
}

function getLocalTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const CATEGORY_VISUALS: Record<
  WelcomeCategory,
  { icon: string; border: string; badgeBg: string; iconBg: string; btnBg: string }
> = {
  conduccion_urgente: {
    icon: "campaign",
    border: "border-cyan-400/75 shadow-[0_0_42px_rgba(34,211,238,0.28)]",
    badgeBg: "bg-cyan-400/25 text-cyan-100 border-cyan-300/60",
    iconBg: "bg-cyan-400/25 text-cyan-200 border-cyan-300/60",
    btnBg: "bg-cyan-400 text-slate-950 hover:bg-cyan-300",
  },
  conduccion_personalizado: {
    icon: "brand_awareness",
    border: "border-teal-400/60 shadow-[0_0_36px_rgba(45,212,191,0.22)]",
    badgeBg: "bg-teal-400/20 text-teal-100 border-teal-300/50",
    iconBg: "bg-teal-400/20 text-teal-200 border-teal-300/50",
    btnBg: "bg-teal-400 text-slate-950 hover:bg-teal-300",
  },
  cumpleanos: {
    icon: "cake",
    border: "border-amber-400/60 shadow-[0_0_40px_rgba(251,191,36,0.22)]",
    badgeBg: "bg-amber-400/20 text-amber-200 border-amber-300/40",
    iconBg: "bg-amber-400/20 text-amber-300 border-amber-300/40",
    btnBg: "bg-amber-400 text-slate-950 hover:bg-amber-300",
  },
  cumpleanos_estudiante: {
    icon: "celebration",
    border: "border-pink-400/60 shadow-[0_0_38px_rgba(244,114,182,0.22)]",
    badgeBg: "bg-pink-500/20 text-pink-100 border-pink-300/50",
    iconBg: "bg-pink-500/20 text-pink-200 border-pink-300/50",
    btnBg: "bg-pink-400 text-slate-950 hover:bg-pink-300",
  },
  ultimo_dia_habil: {
    icon: "event_upcoming",
    border: "border-rose-400/50 shadow-[0_0_35px_rgba(251,113,133,0.2)]",
    badgeBg: "bg-rose-500/20 text-rose-200 border-rose-400/40",
    iconBg: "bg-rose-500/20 text-rose-300 border-rose-400/40",
    btnBg: "bg-rose-400 text-slate-950 hover:bg-rose-300",
  },
  alerta: {
    icon: "notifications_active",
    border: "border-cyan-400/50 shadow-[0_0_35px_rgba(34,211,238,0.18)]",
    badgeBg: "bg-cyan-500/20 text-cyan-200 border-cyan-400/40",
    iconBg: "bg-cyan-500/20 text-cyan-300 border-cyan-400/40",
    btnBg: "bg-cyan-400 text-slate-950 hover:bg-cyan-300",
  },
  calendario: {
    icon: "calendar_month",
    border: "border-sky-400/50 shadow-[0_0_35px_rgba(56,189,248,0.18)]",
    badgeBg: "bg-sky-500/20 text-sky-200 border-sky-400/40",
    iconBg: "bg-sky-500/20 text-sky-300 border-sky-400/40",
    btnBg: "bg-sky-400 text-slate-950 hover:bg-sky-300",
  },
  efemeride: {
    icon: "auto_stories",
    border: "border-indigo-400/50 shadow-[0_0_35px_rgba(129,140,248,0.18)]",
    badgeBg: "bg-indigo-500/20 text-indigo-200 border-indigo-400/40",
    iconBg: "bg-indigo-500/20 text-indigo-300 border-indigo-400/40",
    btnBg: "bg-indigo-400 text-slate-950 hover:bg-indigo-300",
  },
  tip: {
    icon: "tips_and_updates",
    border: "border-emerald-400/50 shadow-[0_0_35px_rgba(52,211,153,0.18)]",
    badgeBg: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
    iconBg: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    btnBg: "bg-emerald-400 text-slate-950 hover:bg-emerald-300",
  },
  frase_docente: {
    icon: "favorite",
    border: "border-violet-400/50 shadow-[0_0_35px_rgba(167,139,250,0.2)]",
    badgeBg: "bg-violet-500/20 text-violet-200 border-violet-400/40",
    iconBg: "bg-violet-500/20 text-violet-300 border-violet-400/40",
    btnBg: "bg-violet-400 text-slate-950 hover:bg-violet-300",
  },
};

export default function DailyWelcomeModal({ user }: Props) {
  const [card, setCard] = useState<DailyWelcomeCardData | null>(null);
  const [open, setOpen] = useState(false);

  const seenStorageKey = `gei_daily_welcome_seen_${user.id}`;
  const seenUrgentKey = `gei_daily_welcome_urgent_${user.id}`;
  const ctxCacheKey = `gei_daily_welcome_ctx_${user.id}`;

  const evaluateAndShow = useCallback(async () => {
    try {
      const todayStr = getLocalTodayStr();
      const alreadySeenToday = window.localStorage.getItem(seenStorageKey) === todayStr;

      let ctxPayload: (Partial<DailyWelcomeContext> & { aicAccepted?: boolean }) | null = null;

      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          const res = await fetch(`/api/daily-welcome?date=${encodeURIComponent(todayStr)}`, {
            cache: "no-store",
          });
          if (res.ok) {
            ctxPayload = await res.json();
            window.localStorage.setItem(ctxCacheKey, JSON.stringify(ctxPayload));
          }
        } catch {
          // Modo offline o caída temporal de red -> usar caché local
        }
      }

      if (!ctxPayload) {
        const cachedRaw = window.localStorage.getItem(ctxCacheKey);
        if (cachedRaw) {
          try {
            ctxPayload = JSON.parse(cachedRaw);
          } catch {
            ctxPayload = null;
          }
        }
      }

      // Restricción: No superponer este cartel si Familia aún tiene pendiente aceptar los AIC EES45
      if (user.role === "familia") {
        const aicOk = Boolean(ctxPayload?.aicAccepted);
        if (!aicOk) {
          return;
        }
      }

      const fullCtx: DailyWelcomeContext = {
        userId: user.id,
        role: user.role,
        todayStr,
        firstName: ctxPayload?.firstName || extractFirstName(user.name),
        birthDate: ctxPayload?.birthDate ?? null,
        customMessages: ctxPayload?.customMessages ?? [],
        studentBirthdaysToday: ctxPayload?.studentBirthdaysToday ?? [],
        holidayDates: ctxPayload?.holidayDates ?? [],
        openCursadaPeriods: ctxPayload?.openCursadaPeriods ?? [],
        openMesaPeriods: ctxPayload?.openMesaPeriods ?? [],
        eoePendingReferrals: ctxPayload?.eoePendingReferrals ?? 0,
        eoeConsecutiveAlertsCount: ctxPayload?.eoeConsecutiveAlertsCount ?? 0,
        familyUnreadAnnouncements: ctxPayload?.familyUnreadAnnouncements ?? 0,
        upcomingEvent: ctxPayload?.upcomingEvent ?? null,
      };

      const built = buildDailyWelcomeCard(fullCtx);

      // Si ya vio el cartel estándar del día, solo volver a mostrar si Conducción publicó un nuevo cartel urgente (Prioridad 1) aún no visto hoy
      if (alreadySeenToday) {
        if (built.priority === 1 && built.customMessageId) {
          const urgentToken = `${todayStr}::${built.customMessageId}`;
          if (window.localStorage.getItem(seenUrgentKey) === urgentToken) return;
        } else {
          return;
        }
      }

      setCard(built);
      setOpen(true);
    } catch {
      // Silencioso ante bloqueos de localStorage
    }
  }, [ctxCacheKey, seenStorageKey, seenUrgentKey, user.id, user.name, user.role]);

  useEffect(() => {
    evaluateAndShow();
    const onAicAccepted = () => {
      evaluateAndShow();
    };
    window.addEventListener("gei:aic-accepted", onAicAccepted);
    return () => window.removeEventListener("gei:aic-accepted", onAicAccepted);
  }, [evaluateAndShow]);

  const handleDismiss = useCallback(() => {
    try {
      const todayStr = getLocalTodayStr();
      window.localStorage.setItem(seenStorageKey, todayStr);
      if (card?.priority === 1 && card.customMessageId) {
        window.localStorage.setItem(seenUrgentKey, `${todayStr}::${card.customMessageId}`);
      }
    } catch {
      // ignore
    }
    setOpen(false);
  }, [card, seenStorageKey, seenUrgentKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, handleDismiss]);

  if (!open || !card) return null;

  const vis = CATEGORY_VISUALS[card.category] ?? CATEGORY_VISUALS.tip;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-welcome-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
    >
      <div
        className={`relative w-full max-w-md rounded-3xl bg-slate-900/95 border p-6 space-y-4 text-slate-100 ${vis.border}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${vis.iconBg}`}
            >
              <span className="material-symbols-outlined text-[24px]">{vis.icon}</span>
            </div>
            <div>
              <span
                className={`inline-block text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${vis.badgeBg}`}
              >
                {card.badge}
              </span>
              <h2 id="daily-welcome-title" className="text-xl font-extrabold text-white mt-1">
                {card.greeting}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Cerrar cartel de bienvenida"
            className="w-8 h-8 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4 space-y-1.5">
          <p className="text-xs font-bold text-slate-200">{card.title}</p>
          <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{card.message}</p>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          {card.actionHref && card.actionText && (
            <Link
              href={card.actionHref}
              onClick={handleDismiss}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500 text-xs font-semibold flex items-center"
            >
              {card.actionText}
            </Link>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className={`min-h-[40px] px-5 rounded-xl font-bold text-xs transition cursor-pointer ${vis.btnBg}`}
          >
            {card.ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
