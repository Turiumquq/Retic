import { useEffect, useRef } from 'react';
import { useAppStore } from '../../store/useAppStore.js';

/**
 * Latches `fastFade` once when entering `(active, instrumentId)` so that
 * `seenCount` updates never flip animation classes mid-view. Marks the
 * instrument as seen only when leaving that view/company.
 */
export function useSessionFastFade(
  instrumentId: string,
  hasData: boolean,
  active = true,
): boolean {
  const sessionKeyRef = useRef<string>('');
  const fastFadeRef = useRef<boolean>(false);
  const sawDataRef = useRef<boolean>(false);

  const nextKey = active ? instrumentId : '';
  if (sessionKeyRef.current !== nextKey) {
    sessionKeyRef.current = nextKey;
    fastFadeRef.current = active
      ? (useAppStore.getState().fundamentalsById[instrumentId]?.seenCount ?? 0) > 0
      : false;
    sawDataRef.current = false;
  }

  if (active && hasData) {
    sawDataRef.current = true;
  }

  useEffect(() => {
    if (!active) return;
    return () => {
      if (sawDataRef.current) {
        useAppStore.getState().markFundamentalsSeen(instrumentId);
      }
    };
  }, [active, instrumentId]);

  return fastFadeRef.current;
}
