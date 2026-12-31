"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  denied?: boolean;
  results?: Array<{
    title: string;
    subtitle?: string;
    detail?: string;
    link?: string;
  }>;
  time: string;
}

export default function AsistentePage() {
  const [roleLabel, setRoleLabel] = useState<string>("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/assistant", { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        setRoleLabel(d.roleLabel ?? d.role ?? "");
        setSuggestions(d.suggestions ?? []);
        setMessages([
          {
            id: "welcome",
            sender: "assistant",
            text: `¡Hola! Soy el Asistente de Consultas de la E.E.S. N° 45. Estás conectado con el perfil ${d.roleLabel ?? d.role}, por lo que responderé exclusivamente sobre los datos y funciones habilitadas para tu rol.`,
            time: new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || loading) return;

    const now = new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: "user", text: q, time: now },
    ]);
    setQuestion("");
    setLoading(true);

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const d = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: "assistant",
          text: d.answer ?? d.error ?? "No pude procesar la consulta.",
          denied: Boolean(d.denied),
          results: d.results ?? [],
          time: new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-white">Asistente de Consultas (Chatbox)</h1>
          <p className="text-xs text-slate-300">
            Consultas interactivas en lenguaje natural con control estricto de permisos para tu perfil.
          </p>
        </div>
        {roleLabel && (
          <span className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold">
            Perfil activo: {roleLabel}
          </span>
        )}
      </div>

      {/* Sugerencias rápidas por rol */}
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => ask(s)}
              className="px-3 py-1.5 rounded-full bg-slate-900/80 border border-slate-700 text-xs text-slate-200 hover:border-cyan-400/60 cursor-pointer"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {/* Ventana de Chatbox */}
      <div className="glass-panel rounded-2xl border border-slate-800 flex flex-col h-[60vh]">
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m) => {
            const isUser = m.sender === "user";
            return (
              <div key={m.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm space-y-2 ${
                    isUser
                      ? "bg-cyan-500/25 border border-cyan-400/40 text-white"
                      : m.denied
                        ? "bg-rose-950/60 border border-rose-400/40 text-rose-100"
                        : "bg-slate-900/90 border border-slate-700/80 text-slate-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 text-[10px] text-slate-400">
                    <span className="font-bold uppercase tracking-wider">
                      {isUser ? "Vos" : `Asistente (${roleLabel || "EES 45"})`}
                    </span>
                    <span>{m.time}</span>
                  </div>
                  <p className="leading-relaxed">{m.text}</p>

                  {m.results && m.results.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {m.results.map((r, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl bg-slate-950/80 border border-slate-800 p-2.5 text-xs space-y-0.5"
                        >
                          <p className="font-bold text-white">{r.title}</p>
                          {r.subtitle && <p className="text-cyan-300 font-mono">{r.subtitle}</p>}
                          {r.detail && <p className="text-slate-400">{r.detail}</p>}
                          {r.link && (
                            <Link href={r.link} className="inline-block text-cyan-300 underline pt-1">
                              Abrir sección
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-4 py-2.5 bg-slate-900/80 border border-slate-700 text-xs text-slate-300">
                Consultando información autorizada...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          className="border-t border-slate-800 p-3 flex gap-2 bg-slate-950/60 rounded-b-2xl"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Escribí tu mensaje al chatbox..."
            className="flex-1 min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3.5 text-sm text-white"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="min-h-[42px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
