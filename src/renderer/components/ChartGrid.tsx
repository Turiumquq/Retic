import React from 'react';
import { useAppStore } from '../store/useAppStore.js';
import { ChartPane } from './ChartPane.js';

export const ChartGrid: React.FC = () => {
  const layout = useAppStore((s) => s.layout);
  const slots = useAppStore((s) => s.slots);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeSlotId = useAppStore((s) => s.activeSlotId);
  const maximizedSlotId = useAppStore((s) => s.maximizedSlotId);

  const visibleCount = layout === '1' ? 1 : layout === '4' ? 4 : 2;
  const visibleSlots = slots.slice(0, visibleCount);
  const canMaximize = visibleCount > 1;

  const maximizedSlot = maximizedSlotId
    ? visibleSlots.find((s) => s.slotId === maximizedSlotId)
    : undefined;

  if (maximizedSlot) {
    return (
      <div className="chart-grid layout-1">
        <ChartPane
          key={`${activeTabId}:${maximizedSlot.slotId}`}
          tabId={activeTabId}
          slot={maximizedSlot}
          isActive={true}
          showActiveRing={false}
          canMaximize={true}
          isMaximized={true}
        />
      </div>
    );
  }

  return (
    <div className={`chart-grid layout-${layout}`}>
      {visibleSlots.map((slot) => (
        <ChartPane
          key={`${activeTabId}:${slot.slotId}`}
          tabId={activeTabId}
          slot={slot}
          isActive={slot.slotId === activeSlotId}
          showActiveRing={canMaximize}
          canMaximize={canMaximize}
          isMaximized={false}
        />
      ))}
    </div>
  );
};
