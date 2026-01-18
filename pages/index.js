import { useEffect, useMemo, useRef, useState } from "react";

export default function Home() {
  // Core inputs
  const [token, setToken] = useState("");
  const [dmId, setDmId] = useState("");

  // UX
  const [loading, setLoading] = useState(false);
  const [revealToken, setRevealToken] = useState(false);
  const [status, setStatus] = useState({ type: "idle", message: "" });
  const [log, setLog] = useState([]);

  // Console + telemetry
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleLines, setConsoleLines] = useState([]);
  const consoleEndRef = useRef(null);

  // Progress + RateLimit UI
  const [progress, setProgress] = useState({ deleted: 0, total: 0 }); // total=0 => unknown
  const [rateLimit, setRateLimit] = useState({ active: false, remainingMs: 0 });

  // Deleted items (metadata only)
  const [deletedItems, setDeletedItems] = useState([]); // { id, createdAt?, status?, note? }

  const tokenRef = useRef(null);
  const dmIdRef = useRef(null);

  // Remember dmId only
  useEffect(() => {
    const savedDm = typeof window !== "undefined" ? localStorage.getItem("cm_ops_dmId") : null;
    if (savedDm) setDmId(savedDm);
  }, []);
  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("cm_ops_dmId", dmId);
  }, [dmId]);

  // Rate limit countdown
  useEffect(() => {
    if (!rateLimit.active) return;
    const t = setInterval(() => {
      setRateLimit((prev) => {
        const next = Math.max(0, prev.remainingMs - 250);
        return { ...prev, remainingMs: next, active: next > 0 };
      });
    }, 250);
    return () => clearInterval(t);
  }, [rateLimit.active]);

  // Auto-scroll console
  useEffect(() => {
    if (!consoleOpen) return;
    const t = setTimeout(() => consoleEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }), 30);
    return () => clearTimeout(t);
  }, [consoleLines, consoleOpen]);

  // Validation
  const dmIdClean = useMemo(() => dmId.replace(/\s+/g, ""), [dmId]);
  const dmIdLooksNumeric = useMemo(() => (dmIdClean ? /^\d+$/.test(dmIdClean) : true), [dmIdClean]);
  const dmIdLooksLengthOk = useMemo(() => {
    if (!dmIdClean) return true;
    return dmIdClean.length >= 16 && dmIdClean.length <= 21;
  }, [dmIdClean]);

  const tokenOk = useMemo(() => token.trim().length > 0, [token]);
  const dmOk = useMemo(
    () => dmIdClean.length > 0 && dmIdLooksNumeric && dmIdLooksLengthOk,
    [dmIdClean, dmIdLooksNumeric, dmIdLooksLengthOk]
  );

  const canSubmit = useMemo(() => tokenOk && dmOk && !loading, [tokenOk, dmOk, loading]);

  // Helpers
  const pushLog = (entry) => {
    setLog((prev) =>
      [
        { id: crypto?.randomUUID?.() ?? String(Date.now() + Math.random()), at: new Date(), ...entry },
        ...prev,
      ].slice(0, 10)
    );
  };

  const appendConsole = (type, text) => {
    setConsoleLines((prev) => [
      ...prev,
      { id: crypto?.randomUUID?.() ?? String(Date.now() + Math.random()), at: new Date(), type, text },
    ]);
  };

  const addDeletedItem = (item) => {
    if (!item) return;
    const id = item.id ?? item.messageId ?? item.mid ?? "";
    if (!id) return;
    const normalized = {
      id: String(id),
      createdAt: item.createdAt ? String(item.createdAt) : "",
      status: item.status ? String(item.status) : "deleted",
      note: item.note ? String(item.note) : "",
    };
    setDeletedItems((prev) => {
      const exists = prev.some((x) => x.id === normalized.id);
      const next = exists ? prev : [normalized, ...prev];
      return next.slice(0, 60);
    });
  };

  const resetRunState = () => {
    setProgress({ deleted: 0, total: 0 });
    setRateLimit({ active: false, remainingMs: 0 });
    setDeletedItems([]);
    setConsoleLines([]);
  };

  const handleReset = () => {
    setToken("");
    setStatus({ type: "idle", message: "" });
    setRevealToken(false);
    pushLog({ type: "info", message: "Reset." });
    appendConsole("muted", "RESET • session cleared.");
    tokenRef.current?.focus?.();
  };

  const handleDelete = async () => {
    if (!tokenOk) {
      setStatus({ type: "error", message: "Key fehlt." });
      tokenRef.current?.focus?.();
      return;
    }
    if (!dmOk) {
      setStatus({ type: "error", message: "Ungültige Target-ID." });
      dmIdRef.current?.focus?.();
      return;
    }

    setConsoleOpen(true);
    resetRunState();

    appendConsole("muted", "—");
    appendConsole("info", "CAEDES MACHT // BLACKSITE CONSOLE");
    appendConsole("muted", `TARGET • ${obfuscateId(dmIdClean)}`);
    appendConsole("muted", "PIPE • /api/deleteMessages");
    appendConsole("info", "RUN • initializing…");

    setLoading(true);
    setStatus({ type: "info", message: "Running…" });
    pushLog({ type: "info", message: "Run gestartet." });

    // ambient trace lines while running
    let tick = 0;
    const interval = setInterval(() => {
      tick += 1;
      if (tick % 2 === 0) appendConsole("muted", `TRACE • ${randomHex(12)} ${randomHex(12)} ${randomHex(12)}`);
      if (tick % 7 === 0) appendConsole("muted", `PING • ${Math.floor(18 + Math.random() * 40)}ms`);
    }, 520);

    try {
      const response = await fetch("/api/deleteMessages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify({ token: token.trim(), dmId: dmIdClean }),
      });

      // SSE mode
      if (response.ok && isEventStream(response)) {
        appendConsole("info", "STREAM • linked.");

        await readSSE(response, (evt) => {
          if (!evt || typeof evt !== "object") return;

          if (evt.type === "progress") {
            const deletedCount = safeNum(evt.deletedCount ?? evt.deleted ?? 0);
            const total = safeNum(evt.total ?? 0);
            setProgress({ deleted: deletedCount, total: total > 0 ? total : 0 });
            return;
          }

          if (evt.type === "rateLimit") {
            const waitMs = safeNum(evt.waitMs ?? evt.retryAfterMs ?? 0);
            if (waitMs > 0) {
              setRateLimit({ active: true, remainingMs: waitMs });
              appendConsole("warn", `RATE LIMIT • wait ${formatMs(waitMs)}…`);
            } else {
              appendConsole("warn", "RATE LIMIT • detected");
            }
            return;
          }

          if (evt.type === "deletedItem") {
            addDeletedItem(evt);
            const rid = obfuscateId(evt.id ?? evt.messageId ?? "");
            appendConsole("success", `DELETED • ${rid}${evt.status ? ` • ${evt.status}` : ""}`);
            return;
          }

          if (evt.type === "log") {
            const level = String(evt.level || "info");
            const msg = String(evt.message || "");
            appendConsole(level, msg);
            return;
          }

          if (evt.type === "done") {
            const deletedCount = safeNum(evt.deletedCount ?? evt.deleted ?? 0);
            const total = safeNum(evt.total ?? 0);
            setProgress({ deleted: deletedCount, total: total > 0 ? total : 0 });
            appendConsole("success", `DONE • ${deletedCount}${total ? `/${total}` : ""}`);
            return;
          }
        });

        setStatus({ type: "success", message: "Done." });
        pushLog({ type: "success", message: "Abgeschlossen." });
        appendConsole("success", "OK • link closed.");
        return;
      }

      // JSON mode (fallback)
      const data = await response.json().catch(() => ({}));

      const waitMs = safeNum(data?.rateLimitedMs ?? data?.retryAfterMs ?? 0);
      if (waitMs > 0) {
        setRateLimit({ active: true, remainingMs: waitMs });
        appendConsole("warn", `RATE LIMIT • wait ${formatMs(waitMs)}…`);
      }

      if (Array.isArray(data?.deletedItems)) {
        data.deletedItems.slice(0, 250).forEach(addDeletedItem);
        appendConsole("info", `ITEMS • ${data.deletedItems.length}`);
      }

      if (response.ok) {
        const deletedCount = safeNum(data?.deletedCount ?? data?.count ?? 0);
        const total = safeNum(data?.total ?? 0);
        setProgress({ deleted: deletedCount, total: total > 0 ? total : 0 });

        appendConsole("success", `RESULT • ${deletedCount}${total ? `/${total}` : ""}`);
        setStatus({ type: "success", message: "Done." });
        pushLog({ type: "success", message: "Abgeschlossen." });
      } else {
        const msg = data?.error ? String(data.error) : "Unknown error.";
        appendConsole("error", `ERR • ${msg}`);
        setStatus({ type: "error", message: msg });
        pushLog({ type: "error", message: msg });
      }
    } catch {
      appendConsole("error", "ERR • network failure");
      setStatus({ type: "error", message: "Network failure." });
      pushLog({ type: "error", message: "Netzwerkfehler." });
    } finally {
      clearInterval(interval);
      appendConsole("muted", "—");
      setLoading(false);
    }
  };

  const statusStyle = useMemo(() => {
    if (status.type === "success")
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
    if (status.type === "error")
      return "border-rose-500/30 bg-rose-500/10 text-rose-200";
    return "border-white/10 bg-white/5 text-slate-100";
  }, [status.type]);

  const payloadPreview = useMemo(() => {
    const preview = {
      target: dmIdClean || "",
      endpoint: "/api/deleteMessages",
      method: "POST",
    };
    return JSON.stringify(preview, null, 2);
  }, [dmIdClean]);

  const onKeyDown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      if (canSubmit) handleDelete();
    }
  };

  return (
    <div
      onKeyDown={onKeyDown}
      className="relative min-h-screen overflow-hidden bg-[#05070B] text-slate-100"
    >
      <HackerBackground />

      <div className="relative mx-auto flex min-h-screen max-w-6xl items-center px-4 py-10">
        <div className="w-full space-y-8">
          {/* Header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-3 rounded-full border border-emerald-500/20 bg-black/30 px-4 py-1.5 text-xs shadow-[0_0_40px_rgba(16,185,129,0.08)] backdrop-blur">
                <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
                <span className="font-semibold tracking-[0.18em] text-emerald-200">
                  CAEDES MACHT
                </span>
                <span className="text-emerald-200/40">/</span>
                <span className="font-mono text-emerald-200/70">Discord</span>
              </div>

              <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
                Dashboard
                <span className="ml-2 cm-glitch text-emerald-300/80" data-text="vX">
                </span>
              </h1>

              <p className="max-w-2xl text-sm text-emerald-200/70">
                Discord DM Message Deleter
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConsoleOpen(true)}
                className="inline-flex items-center gap-2 rounded-2xl border border-emerald-500/25 bg-black/30 px-4 py-2 text-sm font-semibold text-emerald-200 shadow-[0_0_30px_rgba(16,185,129,0.08)] backdrop-blur transition hover:bg-black/40"
              >
                <TerminalIcon />
                Console
              </button>
              <button
                type="button"
                onClick={handleReset}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4 py-2 text-sm font-semibold text-slate-100/80 backdrop-blur transition hover:bg-black/30 disabled:opacity-50"
              >
                <ResetIcon />
                Reset
              </button>
            </div>
          </div>

          {/* Main grid */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Left */}
            <div className="lg:col-span-2">
              <div className="cm-card rounded-3xl border border-white/10 bg-black/30 p-6 backdrop-blur">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-emerald-200">Control</div>
                    <div className="text-xs text-emerald-200/50">Ctrl/⌘ + Enter to run</div>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-black/30 px-3 py-1 text-[11px] text-emerald-200/80">
                    <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    {loading ? "RUNNING" : "IDLE"}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-emerald-200/90" htmlFor="token">
                      Discord Token <span className="text-rose-300">*</span>
                    </label>
                    <div className="relative">
                      <input
                        ref={tokenRef}
                        id="token"
                        type={revealToken ? "text" : "password"}
                        autoComplete="off"
                        placeholder="••••••••••••••••"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        className="w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 pr-24 text-slate-100 shadow-[0_0_30px_rgba(16,185,129,0.06)] outline-none transition focus:border-emerald-500/30 focus:ring-4 focus:ring-emerald-500/10"
                      />
                      <button
                        type="button"
                        onClick={() => setRevealToken((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-emerald-200/80 transition hover:bg-black/40"
                      >
                        {revealToken ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-emerald-200/90" htmlFor="dmId">
                      DM Channel ID <span className="text-rose-300">*</span>
                    </label>
                    <input
                      ref={dmIdRef}
                      id="dmId"
                      inputMode="numeric"
                      placeholder="123456789012345678"
                      value={dmId}
                      onChange={(e) => setDmId(e.target.value)}
                      className="w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 text-slate-100 shadow-[0_0_30px_rgba(16,185,129,0.06)] outline-none transition focus:border-emerald-500/30 focus:ring-4 focus:ring-emerald-500/10"
                    />

                    <div className="space-y-1 text-xs">
                      {!dmIdLooksNumeric && dmIdClean.length > 0 ? (
                        <div className="text-rose-300">Digits only.</div>
                      ) : null}
                      {!dmIdLooksLengthOk && dmIdClean.length > 0 ? (
                        <div className="text-rose-300">Length looks off.</div>
                      ) : dmIdClean ? (
                        <div className="text-emerald-200/50">Saved locally.</div>
                      ) : (
                        <div className="text-emerald-200/40">Awaiting target…</div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-6 grid gap-3 sm:grid-cols-3">
                  <button
                    onClick={handleDelete}
                    disabled={!canSubmit}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3 text-sm font-semibold text-emerald-200 shadow-[0_0_30px_rgba(16,185,129,0.08)] backdrop-blur transition hover:bg-emerald-500/15 disabled:opacity-50"
                  >
                    {loading ? (
                      <>
                        <Spinner />
                        Running…
                      </>
                    ) : (
                      <>
                        <BoltIcon />
                        Execute
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText("/api/deleteMessages");
                      setStatus({ type: "success", message: "Copied." });
                      pushLog({ type: "success", message: "Endpoint copied." });
                      appendConsole("success", "COPY • /api/deleteMessages");
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-5 py-3 text-sm font-semibold text-emerald-200/90 transition hover:bg-black/40"
                  >
                    <CopyIcon />
                    Copy
                  </button>

                  <button
                    type="button"
                    onClick={() => setConsoleOpen(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-5 py-3 text-sm font-semibold text-emerald-200/90 transition hover:bg-black/40"
                  >
                    <TerminalIcon />
                    Console
                  </button>
                </div>

                {/* Status */}
                {status.type !== "idle" && (
                  <div className={`mt-5 rounded-2xl border p-4 ${statusStyle}`}>
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">
                        {status.type === "success" ? <CheckIcon /> : status.type === "error" ? <XIcon /> : <InfoIcon />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{status.message}</div>
                        {loading ? (
                          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                            <div className="h-full w-1/3 animate-pulse rounded-full bg-emerald-400/40" />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Stats row */}
              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                <MiniStat
                  label="Progress"
                  value={progress.total ? `${progress.deleted}/${progress.total}` : `${progress.deleted}`}
                  sub={progress.total ? `${Math.min(100, Math.round((progress.deleted / progress.total) * 100))}%` : "—"}
                />
                <MiniStat
                  label="RateLimit"
                  value={rateLimit.active ? "WAIT" : "OK"}
                  sub={rateLimit.active ? formatMs(rateLimit.remainingMs) : "—"}
                />
                <MiniStat label="Items" value={`${deletedItems.length}`} sub="indexed" />
              </div>
            </div>

            {/* Right */}
            <div className="space-y-6">
              <div className="cm-card rounded-3xl border border-white/10 bg-black/30 p-6 backdrop-blur">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-sm font-semibold text-emerald-200">Packet</div>
                  <span className="rounded-full border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-emerald-200/70">
                    preview
                  </span>
                </div>
                <pre className="overflow-auto rounded-2xl border border-white/10 bg-black/40 p-4 text-xs text-emerald-200/80">
                  {payloadPreview}
                </pre>
              </div>

              <div className="cm-card rounded-3xl border border-white/10 bg-black/30 p-6 backdrop-blur">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-sm font-semibold text-emerald-200">Activity</div>
                  <button
                    type="button"
                    onClick={() => setLog([])}
                    className="rounded-xl border border-white/10 bg-black/30 px-2.5 py-1 text-xs font-semibold text-emerald-200/80 transition hover:bg-black/40"
                  >
                    Clear
                  </button>
                </div>

                {log.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-emerald-200/50">
                    No activity.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {log.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-2xl border border-white/10 bg-black/30 p-3 text-xs text-emerald-200/80"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] text-emerald-200/50">
                              [{formatTime(entry.at)}]
                            </span>{" "}
                            <span className={`font-semibold ${pill(entry.type)}`}>{String(entry.type).toUpperCase()}</span>{" "}
                            <span className="text-emerald-200/70">{entry.message}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="cm-card rounded-3xl border border-white/10 bg-black/30 p-6 backdrop-blur">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-sm font-semibold text-emerald-200">Deleted Index</div>
                  <span className="rounded-full border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-emerald-200/70">
                    redacted
                  </span>
                </div>

                {deletedItems.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-emerald-200/50">
                    Empty.
                  </div>
                ) : (
                  <div className="max-h-[340px] space-y-2 overflow-auto pr-1">
                    {deletedItems.map((it) => (
                      <div
                        key={it.id}
                        className="rounded-2xl border border-white/10 bg-black/30 p-3 text-xs text-emerald-200/80"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="font-mono">
                            {obfuscateId(it.id)}
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${badgeStyleDark(it.status)}`}>
                            {String(it.status || "deleted")}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-emerald-200/50">
                          {it.createdAt || "—"} {it.note ? `• ${it.note}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <footer className="text-xs text-emerald-200/40">
            CAEDES MACHT
          </footer>
        </div>
      </div>

      <HackerConsoleModal
        open={consoleOpen}
        onClose={() => setConsoleOpen(false)}
        lines={consoleLines}
        loading={loading}
        endRef={consoleEndRef}
        progress={progress}
        rateLimit={rateLimit}
        deletedItems={deletedItems}
      />
    </div>
  );
}

/* -------------------- Modal -------------------- */

function HackerConsoleModal({ open, onClose, lines, loading, endRef, progress, rateLimit, deletedItems }) {
  if (!open) return null;

  const pct = progress?.total > 0 ? Math.min(100, Math.round((progress.deleted / progress.total) * 100)) : 0;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 cm-overlay" onClick={() => (!loading ? onClose() : null)} />

      <div className="absolute inset-x-0 top-10 mx-auto w-[92vw] max-w-5xl">
        <div className="cm-console overflow-hidden rounded-3xl border border-emerald-500/25 bg-black/80 shadow-[0_0_80px_rgba(16,185,129,0.15)]">
          {/* header */}
          <div className="border-b border-emerald-500/20 bg-black/60 px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-500/90" />
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-amber-500/90" />
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500/90" />
                <div className="ml-3 text-xs font-semibold tracking-[0.2em] text-emerald-200">
                  CAEDES MACHT • CONSOLE
                </div>

                {rateLimit?.active ? (
                  <span className="ml-2 inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                    <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                    WAIT {formatMs(rateLimit.remainingMs)}
                  </span>
                ) : loading ? (
                  <span className="ml-2 inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200">
                    <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    RUNNING
                  </span>
                ) : (
                  <span className="ml-2 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-emerald-200/70">
                    IDLE
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-white/10 disabled:opacity-50"
              >
                Close
              </button>
            </div>

            {/* Progress */}
            <div className="mt-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-emerald-200/70">
                <span>
                  PROGRESS • {progress?.deleted ?? 0}{progress?.total > 0 ? ` / ${progress.total}` : ""}
                </span>
                <span>{progress?.total > 0 ? `${pct}%` : "—"}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full border border-emerald-500/20 bg-white/5">
                <div
                  className="h-full rounded-full bg-emerald-400/60 transition-[width] duration-300"
                  style={{ width: progress?.total > 0 ? `${pct}%` : loading ? "22%" : "0%" }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-emerald-200/50">
                <span>items • {deletedItems?.length ?? 0}</span>
                <span>{rateLimit?.active ? `wait ${formatMs(rateLimit.remainingMs)}…` : ""}</span>
              </div>
            </div>
          </div>

          {/* body */}
          <div className="grid gap-0 lg:grid-cols-3">
            {/* console */}
            <div className="relative lg:col-span-2">
              <div className="pointer-events-none absolute inset-0 cm-scanlines-2 opacity-25" />
              <div className="pointer-events-none absolute inset-0 cm-noise opacity-20" />

              <div className="max-h-[62vh] overflow-auto px-4 py-4 font-mono text-[12px] leading-relaxed text-emerald-200">
                {lines.length === 0 ? (
                  <div className="text-emerald-200/70">No output yet…</div>
                ) : (
                  lines.map((l) => (
                    <div key={l.id} className="flex gap-3">
                      <span className="shrink-0 text-emerald-200/50">{formatTime(l.at)}</span>
                      <span className={lineColor(l.type)}>{l.text}</span>
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>
            </div>

            {/* items */}
            <div className="border-t border-emerald-500/20 bg-black/40 lg:border-l lg:border-t-0">
              <div className="px-4 py-3 text-xs font-semibold tracking-[0.2em] text-emerald-200/80">
                INDEX
              </div>
              <div className="max-h-[62vh] overflow-auto px-4 pb-4">
                {deletedItems?.length ? (
                  <div className="space-y-2">
                    {deletedItems.slice(0, 30).map((it) => (
                      <div key={it.id} className="rounded-2xl border border-emerald-500/20 bg-white/5 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-mono text-[11px] text-emerald-200/90">
                            {obfuscateId(it.id)}
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${badgeStyleDark(it.status)}`}>
                            {String(it.status || "deleted")}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-emerald-200/55">
                          {it.createdAt ? it.createdAt : "—"}
                          {it.note ? ` • ${it.note}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-emerald-500/20 bg-white/5 p-3 text-[11px] text-emerald-200/60">
                    waiting…
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* footer */}
          <div className="flex items-center justify-between border-t border-emerald-500/20 bg-black/60 px-4 py-3">
            <div className="text-[11px] text-emerald-200/60">
              BLACKSITE • live feed
            </div>
            {rateLimit?.active ? (
              <div className="inline-flex items-center gap-2 text-[11px] text-amber-200/80">
                <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                waiting {formatMs(rateLimit.remainingMs)}…
              </div>
            ) : loading ? (
              <div className="inline-flex items-center gap-2 text-[11px] text-emerald-200/70">
                <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                processing…
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <style jsx global>{`
        .cm-overlay {
          background: radial-gradient(900px 500px at 50% 20%, rgba(16,185,129,0.10), transparent 60%),
            rgba(0,0,0,0.65);
          backdrop-filter: blur(10px);
        }
        .cm-console {
          position: relative;
        }
        .cm-console::before {
          content: "";
          position: absolute;
          inset: -2px;
          background: conic-gradient(from 180deg, rgba(16,185,129,0.0), rgba(16,185,129,0.35), rgba(34,211,238,0.18), rgba(139,92,246,0.18), rgba(16,185,129,0.35), rgba(16,185,129,0.0));
          filter: blur(16px);
          opacity: 0.55;
          z-index: -1;
          animation: cmSpin 6s linear infinite;
        }
        @keyframes cmSpin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        .cm-scanlines-2 {
          background: repeating-linear-gradient(
            to bottom,
            rgba(255,255,255,0.03),
            rgba(255,255,255,0.03) 1px,
            transparent 1px,
            transparent 4px
          );
          mix-blend-mode: overlay;
          animation: cmScan 5s linear infinite;
        }
        @keyframes cmScan {
          0% { transform: translateY(0); }
          100% { transform: translateY(18px); }
        }
        .cm-noise {
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='.35'/%3E%3C/svg%3E");
          mix-blend-mode: overlay;
          animation: cmNoise 1.8s steps(2) infinite;
        }
        @keyframes cmNoise {
          0% { transform: translate(0,0); opacity: .18; }
          25% { transform: translate(-2px,1px); opacity: .22; }
          50% { transform: translate(1px,-2px); opacity: .18; }
          75% { transform: translate(2px,2px); opacity: .24; }
          100% { transform: translate(0,0); opacity: .18; }
        }

        .cm-card {
          box-shadow: 0 0 0 1px rgba(255,255,255,0.03), 0 30px 80px rgba(0,0,0,0.55);
        }

        .cm-run {
          background: linear-gradient(135deg, rgba(16,185,129,0.95), rgba(34,211,238,0.65));
        }
        .cm-run:hover {
          filter: brightness(1.05) saturate(1.05);
        }

        .cm-glitch {
          position: relative;
          display: inline-block;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
          letter-spacing: 0.08em;
        }
        .cm-glitch::before,
        .cm-glitch::after {
          content: attr(data-text);
          position: absolute;
          left: 0;
          top: 0;
          opacity: 0.55;
          pointer-events: none;
        }
        .cm-glitch::before {
          transform: translate(1px, 0);
          color: rgba(34,211,238,0.85);
          clip-path: inset(0 0 55% 0);
          animation: cmGlitch 2.2s infinite linear;
        }
        .cm-glitch::after {
          transform: translate(-1px, 0);
          color: rgba(244,63,94,0.7);
          clip-path: inset(55% 0 0 0);
          animation: cmGlitch 1.8s infinite linear;
        }
        @keyframes cmGlitch {
          0% { transform: translate(1px, 0); }
          10% { transform: translate(-2px, 1px); }
          20% { transform: translate(2px, -1px); }
          30% { transform: translate(-1px, 0); }
          40% { transform: translate(3px, 1px); }
          50% { transform: translate(-3px, -1px); }
          60% { transform: translate(1px, 0); }
          70% { transform: translate(-2px, 1px); }
          80% { transform: translate(2px, -1px); }
          90% { transform: translate(-1px, 0); }
          100% { transform: translate(1px, 0); }
        }
      `}</style>
    </div>
  );
}

/* -------------------- Background -------------------- */

function HackerBackground() {
  return (
    <>
      <div className="pointer-events-none absolute inset-0">
        {/* Canvas matrix rain */}
        <MatrixRain />

        {/* Glows */}
        <div className="absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="absolute top-28 right-[-140px] h-[620px] w-[620px] rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="absolute bottom-[-180px] left-[-160px] h-[720px] w-[720px] rounded-full bg-violet-400/10 blur-3xl" />

        {/* Vignette */}
        <div className="absolute inset-0 cm-vignette" />

        {/* Scanlines + noise */}
        <div className="absolute inset-0 cm-scanlines opacity-25" />
        <div className="absolute inset-0 cm-noise2 opacity-20" />
      </div>

      <style jsx global>{`
        .cm-vignette {
          background: radial-gradient(900px 500px at 50% 20%, rgba(16,185,129,0.08), transparent 60%),
            radial-gradient(1400px 900px at 50% 60%, transparent, rgba(0,0,0,0.7));
        }
        .cm-scanlines {
          background: repeating-linear-gradient(
            to bottom,
            rgba(255,255,255,0.03),
            rgba(255,255,255,0.03) 1px,
            transparent 1px,
            transparent 5px
          );
          mix-blend-mode: overlay;
          animation: cmScanA 7s linear infinite;
        }
        @keyframes cmScanA {
          0% { transform: translateY(0); }
          100% { transform: translateY(22px); }
        }
        .cm-noise2 {
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='.35'/%3E%3C/svg%3E");
          mix-blend-mode: overlay;
          animation: cmNoiseB 2.4s steps(2) infinite;
        }
        @keyframes cmNoiseB {
          0% { transform: translate(0,0); }
          25% { transform: translate(-2px,2px); }
          50% { transform: translate(2px,-1px); }
          75% { transform: translate(1px,1px); }
          100% { transform: translate(0,0); }
        }
      `}</style>
    </>
  );
}

function MatrixRain() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d", { alpha: true });
    if (!ctx) return;

    let raf = 0;
    let w = 0;
    let h = 0;

    const chars = "01CAEDESMACHT$#@*+-=<>[]{}()".split("");
    const fontSize = 14;
    let columns = 0;
    let drops = [];

    const resize = () => {
      w = c.width = window.innerWidth;
      h = c.height = window.innerHeight;
      columns = Math.floor(w / fontSize);
      drops = Array.from({ length: columns }, () => Math.floor(Math.random() * (h / fontSize)));
    };

    const draw = () => {
      // fade (trail)
      ctx.fillStyle = "rgba(5, 7, 11, 0.12)";
      ctx.fillRect(0, 0, w, h);

      ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`;

      for (let i = 0; i < drops.length; i++) {
        const text = chars[(Math.random() * chars.length) | 0];
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        // neon-ish: vary alpha a bit
        const a = 0.22 + Math.random() * 0.18;
        ctx.fillStyle = `rgba(16, 185, 129, ${a})`;
        ctx.fillText(text, x, y);

        // occasional bright spark
        if (Math.random() < 0.012) {
          ctx.fillStyle = `rgba(34, 211, 238, ${0.35 + Math.random() * 0.25})`;
          ctx.fillText(chars[(Math.random() * chars.length) | 0], x, y - fontSize);
        }

        if (y > h && Math.random() > 0.975) drops[i] = 0;
        drops[i] += 1;
      }

      raf = requestAnimationFrame(draw);
    };

    resize();
    draw();
    window.addEventListener("resize", resize);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 h-full w-full opacity-70"
      style={{ filter: "blur(0.2px) contrast(1.1) saturate(1.2)" }}
    />
  );
}

/* -------------------- SSE helpers -------------------- */

function isEventStream(res) {
  const ct = res.headers.get("content-type") || "";
  return ct.includes("text/event-stream");
}

// expects "data: {...}\n\n"
async function readSSE(res, onEvent) {
  const reader = res.body?.getReader?.();
  if (!reader) throw new Error("No readable stream.");
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      const lines = chunk.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr) continue;
        try {
          const evt = JSON.parse(dataStr);
          onEvent(evt);
        } catch {
          // ignore parse errors
        }
      }
    }
  }
}

/* -------------------- UI helpers -------------------- */

function MiniStat({ label, value, sub }) {
  return (
    <div className="cm-card rounded-3xl border border-white/10 bg-black/30 p-5 backdrop-blur">
      <div className="text-xs font-semibold tracking-[0.2em] text-emerald-200/60">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-emerald-200">{value}</div>
      <div className="mt-1 text-xs text-emerald-200/50">{sub}</div>
    </div>
  );
}

function pill(type) {
  if (type === "success") return "text-emerald-200";
  if (type === "error") return "text-rose-200";
  if (type === "info") return "text-cyan-200";
  return "text-emerald-200/70";
}

function formatTime(d) {
  try {
    const date = d instanceof Date ? d : new Date(d);
    return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}
function formatMs(ms) {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, "0")}s` : `${s}s`;
}
function safeNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}
function randomHex(len = 8) {
  const chars = "abcdef0123456789";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[(Math.random() * chars.length) | 0];
  return out;
}
function obfuscateId(id) {
  if (!id) return "";
  const s = String(id);
  if (s.length <= 8) return s;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
function lineColor(type) {
  if (type === "success") return "text-emerald-200";
  if (type === "error") return "text-rose-300";
  if (type === "warn") return "text-amber-200";
  if (type === "muted") return "text-emerald-200/45";
  return "text-emerald-200/80";
}
function badgeStyleDark(status) {
  const s = String(status || "").toLowerCase();
  if (s === "failed") return "border border-rose-500/20 bg-rose-500/10 text-rose-200";
  if (s === "skipped") return "border border-amber-500/20 bg-amber-500/10 text-amber-200";
  return "border border-emerald-500/20 bg-emerald-500/10 text-emerald-200";
}
function Spinner() {
  return (
    <span className="inline-flex h-4 w-4 animate-spin rounded-full border-2 border-black/30 border-t-black/80" />
  );
}

/* -------------------- Icons -------------------- */

function CopyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M9 9h10v10H9V9Z" stroke="currentColor" strokeWidth="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
function ResetIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M21 12a9 9 0 1 1-3-6.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M21 3v6h-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" strokeWidth="2" />
      <path d="M12 10v7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 7h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M20 6 9 17l-5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function XIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 6 6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
function BoltIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
function TerminalIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="opacity-90" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M4 5h16v14H4V5Z" stroke="currentColor" strokeWidth="2" />
      <path d="M7 9l3 3-3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 15h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
