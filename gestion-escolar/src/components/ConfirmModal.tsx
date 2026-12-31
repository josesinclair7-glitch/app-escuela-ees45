"use client";

import React from "react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "warning" | "danger" | "info";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "warning",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  const toneStyles =
    tone === "danger"
      ? {
          border: "border-rose-400/60",
          icon: "warning",
          iconBg: "bg-rose-500/20 text-rose-300 border-rose-400/50",
          btn: "bg-rose-500 hover:bg-rose-400 text-white",
        }
      : tone === "info"
        ? {
            border: "border-sky-400/60",
            icon: "help",
            iconBg: "bg-sky-500/20 text-sky-300 border-sky-400/50",
            btn: "bg-sky-400 hover:bg-sky-300 text-slate-950",
          }
        : {
            border: "border-amber-400/60",
            icon: "gpp_maybe",
            iconBg: "bg-amber-500/20 text-amber-300 border-amber-400/50",
            btn: "bg-amber-400 hover:bg-amber-300 text-slate-950",
          };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className={`glass-panel rounded-2xl max-w-md w-full p-5 border ${toneStyles.border} space-y-4 shadow-2xl`}>
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${toneStyles.iconBg}`}>
            <span className="material-symbols-outlined text-[22px]">{toneStyles.icon}</span>
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white leading-snug">{title}</h3>
            <div className="text-xs text-slate-300 leading-relaxed">{description}</div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[40px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-[40px] px-4 rounded-xl font-bold text-xs cursor-pointer disabled:opacity-50 ${toneStyles.btn}`}
          >
            {busy ? "Procesando..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
