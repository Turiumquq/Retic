import React, { useEffect, useRef, useState } from "react";
import { Bell, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { formatTimeframeShort } from "../../shared/timeframeUtils.js";
import { resolveInstrumentLabel } from "../../shared/tabUtils.js";
import { useAppStore } from "../store/useAppStore.js";
import type { AlertSpark, AlertToastItem } from "../utils/alertToast.js";
import { SymbolIcon } from "./SymbolIcon.js";

const W = 150;
const H = 92;
const PAD = 6;

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** The alert's trend picture: watched series, its reference, and the trigger point. */
export const AlertSparkline: React.FC<{ spark: AlertSpark; className?: string }> = ({
  spark,
  className = "alert-card-spark",
}) => {
  const vals = [
    ...spark.main,
    ...(spark.ref ?? []),
    spark.level,
    spark.dot?.value,
  ].filter(finite);
  if (spark.bars) vals.push(0);
  if (vals.length === 0 || spark.main.length < 2) return null;
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1e-12) {
    hi += 1;
    lo -= 1;
  }
  const n = spark.main.length;
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / (n - 1);
  const y = (v: number) => PAD + ((hi - v) * (H - PAD * 2)) / (hi - lo);
  const path = (arr: Array<number | null>) => {
    let d = "";
    let pen = false;
    arr.forEach((v, i) => {
      if (!finite(v)) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const barW = Math.max(1.5, ((W - PAD * 2) / n) * 0.6);
  const base = y(Math.min(Math.max(0, lo), hi));
  return (
    <svg
      className={className}
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
    >
      {spark.level !== undefined && (
        <line
          className="alert-card-spark-level"
          x1={0}
          x2={W}
          y1={y(spark.level)}
          y2={y(spark.level)}
        />
      )}
      {spark.ref && (
        <path className="alert-card-spark-ref" d={path(spark.ref)} />
      )}
      {spark.bars ? (
        spark.main.map((v, i) =>
          finite(v) ? (
            <rect
              key={i}
              className={
                i === spark.dot?.index
                  ? "alert-card-spark-bar hit"
                  : "alert-card-spark-bar"
              }
              x={x(i) - barW / 2}
              y={Math.min(base, y(v))}
              width={barW}
              height={Math.max(1, Math.abs(base - y(v)))}
            />
          ) : null,
        )
      ) : (
        <path
          className="alert-card-spark-main"
          d={path(spark.main)}
          pathLength={1}
        />
      )}
      {spark.dot && !spark.bars && (
        <circle
          className="alert-card-spark-dot"
          cx={x(spark.dot.index)}
          cy={y(spark.dot.value)}
          r={3.6}
        />
      )}
    </svg>
  );
};

function clock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Fired alerts, bottom-right: one card at a time, newest first, paged. */
export const AlertToastStack: React.FC = () => {
  const {
    toasts,
    alerts,
    dismiss,
    clearAll,
    openAlertEditor,
    setSlotInstrument,
    activeSlotId,
    labelMode,
  } = useAppStore(
    useShallow((s) => ({
      toasts: s.alertToasts,
      alerts: s.alerts,
      dismiss: s.dismissAlertToast,
      clearAll: s.clearAlertToasts,
      openAlertEditor: s.openAlertEditor,
      setSlotInstrument: s.setSlotInstrument,
      activeSlotId: s.activeSlotId,
      labelMode: s.uiState.watchlistLabelMode,
    })),
  );
  const [viewId, setViewId] = useState<string | null>(null);
  const hoverRef = useRef(false);
  const newestId = toasts[0]?.id ?? null;

  // A new alert takes the card, unless the pointer is on it (then only the count changes).
  useEffect(() => {
    if (!hoverRef.current || !toasts.some((t) => t.id === viewId))
      setViewId(newestId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestId]);

  if (toasts.length === 0) return null;
  const pos = Math.max(
    0,
    toasts.findIndex((t) => t.id === viewId),
  );
  const cur: AlertToastItem = toasts[pos];
  const count = toasts.length;
  const go = (delta: number) =>
    setViewId(toasts[(pos + delta + count) % count].id);
  const close = () => {
    const rest = toasts.filter((t) => t.id !== cur.id);
    setViewId(rest[Math.min(pos, rest.length - 1)]?.id ?? null);
    dismiss(cur.id);
  };
  const alertExists = alerts.some((a) => a.id === cur.alertId);

  return (
    <div
      className="alert-card-wrap"
      onMouseEnter={() => {
        hoverRef.current = true;
      }}
      onMouseLeave={() => {
        hoverRef.current = false;
        if (viewId !== newestId) setViewId(newestId);
      }}
    >
      {count > 2 && <div className="alert-card-layer l2" />}
      {count > 1 && <div className="alert-card-layer l1" />}
      <div className="alert-card" role="status" aria-live="polite">
        <div className="alert-card-chart" key={`c-${cur.id}`}>
          {cur.spark && cur.spark.main.length >= 2 ? (
            <AlertSparkline spark={cur.spark} />
          ) : (
            <Bell
              className="alert-card-bell"
              size={28}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="alert-card-body" key={`b-${cur.id}`}>
          <div className="alert-card-head">
            <button
              type="button"
              className="alert-card-symbol"
              onClick={() => setSlotInstrument(activeSlotId, cur.instrument)}
            >
              <SymbolIcon instrument={cur.instrument} size={25} />
              <span className="alert-card-code">{resolveInstrumentLabel(cur.instrument, labelMode)}</span>
            </button>
            {cur.timeframe && (
              <span className="alert-card-tf">
                {formatTimeframeShort(cur.timeframe)}
              </span>
            )}
            <span className="alert-card-tools">
              {count > 1 && (
                <span className="alert-card-pager">
                  <button
                    type="button"
                    className="alert-card-icon"
                    onClick={() => go(-1)}
                    aria-label="上一条"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span className="alert-card-page">
                    {pos + 1} / {count}
                  </span>
                  <button
                    type="button"
                    className="alert-card-icon"
                    onClick={() => go(1)}
                    aria-label="下一条"
                  >
                    <ChevronRight size={15} />
                  </button>
                </span>
              )}
              <button
                type="button"
                className="alert-card-icon"
                onClick={close}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </span>
          </div>
          <div className="alert-card-title">{cur.title}</div>
          {cur.detail && <div className="alert-card-detail">{cur.detail}</div>}
          {cur.values && <div className="alert-card-values">{cur.values}</div>}
          <div className="alert-card-foot">
            {alertExists && (
              <button
                type="button"
                className="alert-card-link"
                onClick={() => openAlertEditor({ alertId: cur.alertId })}
              >
                编辑警报
              </button>
            )}
            {count > 1 && (
              <button
                type="button"
                className="alert-card-link"
                onClick={clearAll}
              >
                全部关闭
              </button>
            )}
            <span className="alert-card-time">{clock(cur.at)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
