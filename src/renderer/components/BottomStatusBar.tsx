import React, { useEffect, useState } from 'react';
import type { TimezoneId } from '../../shared/types.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { FeedStatusDot } from './FeedStatusDot.js';

// Real calendar spans, measured back from the newest bar (works on any timeframe).
const RANGE_PRESETS: Array<{ label: string; months: number }> = [
  { label: '1M', months: 1 },
  { label: '3M', months: 3 },
  { label: '6M', months: 6 },
  { label: '1Y', months: 12 },
  { label: '全部', months: 0 },
];

/** Only equities have split/dividend adjustment. */
const FQT_MARKETS = new Set(['CN_A', 'HK', 'US']);

const TIMEZONE_LABELS: Record<TimezoneId, string> = {
  'Asia/Shanghai': 'UTC+8',
  'America/New_York': '美东',
  UTC: 'UTC',
};

const FQT_LABELS: Record<0 | 1 | 2, string> = {
  1: '前复权',
  0: '不复权',
  2: '后复权',
};

export const BottomStatusBar: React.FC = () => {
  const {
    slots,
    activeSlotId,
    settings,
    editorOpen,
    yAxisAutoBySlot,
    setEditorOpen,
    setSlotYAxisMode,
    dispatchRangePreset,
    dispatchResetYAxis,
    updateSettings,
    openSettingsAt,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      settings: s.settings,
      editorOpen: s.editorOpen,
      yAxisAutoBySlot: s.yAxisAutoBySlot,
      setEditorOpen: s.setEditorOpen,
      setSlotYAxisMode: s.setSlotYAxisMode,
      dispatchRangePreset: s.dispatchRangePreset,
      dispatchResetYAxis: s.dispatchResetYAxis,
      updateSettings: s.updateSettings,
      openSettingsAt: s.openSettingsAt,
    })),
  );

  const [clock, setClock] = useState('');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const fmt = new Intl.DateTimeFormat('zh-CN', {
        timeZone: settings.timezone,
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setClock(fmt.format(now));
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [settings.timezone]);

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const yMode = activeSlot.yAxisMode ?? 'normal';
  const isAreaMode = activeSlot.intraday === true;
  const yAxisAuto = yAxisAutoBySlot[activeSlot.slotId] ?? true;

  const cycleTimezone = () => {
    const next: TimezoneId =
      settings.timezone === 'Asia/Shanghai'
        ? 'America/New_York'
        : settings.timezone === 'America/New_York'
          ? 'UTC'
          : 'Asia/Shanghai';
    updateSettings({ timezone: next });
  };

  const cycleFqt = () => {
    const next: 0 | 1 | 2 =
      settings.defaultFqt === 1 ? 0 : settings.defaultFqt === 0 ? 2 : 1;
    updateSettings({ defaultFqt: next });
  };

  return (
    <div className="bottom-statusbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.label}
              className="status-pill-btn mono"
              onClick={() => dispatchRangePreset(activeSlot.slotId, 0, p.months || undefined)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="toolbar-sep" />

        <button
          className={`status-pill-btn ${editorOpen ? 'active' : ''}`}
          onClick={() => setEditorOpen(!editorOpen)}
        >
          <span>自定义脚本</span>
        </button>

        <div className="toolbar-sep" />

        <button
          className="status-pill-btn"
          onClick={() => openSettingsAt('data')}
          aria-label="数据源状态"
        >
          <FeedStatusDot instrument={activeSlot.instrument} />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>

        {FQT_MARKETS.has(activeSlot.instrument.market) && (
          <button
            className="status-pill-btn"
            onClick={cycleFqt}
          >
            {FQT_LABELS[settings.defaultFqt]}
          </button>
        )}

        <button
          className="status-pill-btn mono"
          onClick={cycleTimezone}
        >
          {clock} {TIMEZONE_LABELS[settings.timezone]}
        </button>

        <div className="toolbar-sep" />

        <button
          className={`status-pill-btn mono ${yMode === 'percentage' ? 'active' : ''}`}
          onClick={() =>
            setSlotYAxisMode(
              activeSlot.slotId,
              yMode === 'percentage' ? 'normal' : 'percentage',
            )
          }
        >
          %
        </button>
        {/* 分时 spans one day: a log scale would not change it. */}
        {!isAreaMode && (
        <button
          className={`status-pill-btn mono ${yMode === 'logarithm' ? 'active' : ''}`}
          onClick={() =>
            setSlotYAxisMode(
              activeSlot.slotId,
              yMode === 'logarithm' ? 'normal' : 'logarithm',
            )
          }
        >
          log
        </button>
        )}
        <button
          className={`status-pill-btn ${yAxisAuto ? 'active' : ''}`}
          onClick={() => dispatchResetYAxis(activeSlot.slotId)}
        >
          自动
        </button>
        <button
          className="status-pill-btn"
          onClick={() => {
            setSlotYAxisMode(activeSlot.slotId, 'normal');
            dispatchResetYAxis(activeSlot.slotId);
            dispatchRangePreset(activeSlot.slotId, 120);
          }}
        >
          重置
        </button>
      </div>
    </div>
  );
};
