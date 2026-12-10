import { useEffect, useRef } from 'react';
import type React from 'react';

export interface BackdropDismissOptions {
  stopMouseDownPropagation?: boolean;
}

export interface BackdropMouseEventLike {
  button?: number;
  target: unknown;
  currentTarget: unknown;
  stopPropagation: () => void;
}

export interface BackdropDismissHandlers {
  onMouseDownCapture: (e: BackdropMouseEventLike) => void;
  onMouseUpCapture: (e: BackdropMouseEventLike) => void;
  onClick: (e: BackdropMouseEventLike) => void;
  onMouseDown?: (e: BackdropMouseEventLike) => void;
}

/**
 * Pure handler builder for modal/drawer backdrops. Only dismisses when a
 * primary-button press starts directly on the backdrop and releases directly
 * on the backdrop, preventing text drag-selection from dismissing the modal.
 */
export function createBackdropDismissHandlers(
  armedRef: { current: boolean },
  onClose: () => void,
  options?: BackdropDismissOptions,
): BackdropDismissHandlers {
  const handlers: BackdropDismissHandlers = {
    onMouseDownCapture: (e) => {
      armedRef.current = e.button === 0 && e.target === e.currentTarget;
    },
    onMouseUpCapture: (e) => {
      if (e.target !== e.currentTarget) {
        armedRef.current = false;
      }
    },
    onClick: (e) => {
      const shouldClose = armedRef.current && e.target === e.currentTarget;
      armedRef.current = false;
      if (shouldClose) onClose();
    },
  };

  if (options?.stopMouseDownPropagation) {
    handlers.onMouseDown = (e) => {
      e.stopPropagation();
    };
  }

  return handlers;
}

export type BackdropDismissBinder = (onClose: () => void) => {
  onMouseDownCapture: React.MouseEventHandler<HTMLElement>;
  onMouseUpCapture: React.MouseEventHandler<HTMLElement>;
  onClick: React.MouseEventHandler<HTMLElement>;
  onMouseDown?: React.MouseEventHandler<HTMLElement>;
};

/**
 * Hook returning a binder function for modal/drawer backdrop elements so
 * dragging out of the modal card (e.g. text selection) never closes the modal.
 */
export function useBackdropDismiss(
  options?: BackdropDismissOptions,
): BackdropDismissBinder {
  const armedRef = useRef(false);
  const stopMouseDownPropagation = options?.stopMouseDownPropagation;

  return (onClose: () => void) =>
    createBackdropDismissHandlers(armedRef, onClose, {
      stopMouseDownPropagation,
    }) as ReturnType<BackdropDismissBinder>;
}

/**
 * Esc for a modal dialog, one layer per press: while a popover from inside it
 * (SelectBox menu, color picker) is open, Esc is left to that popover; only
 * the next press cancels the dialog. Runs in the window capture phase and
 * stops there, so the app-wide Esc handler never also fires.
 */
export function useModalEscape(active: boolean, onEscape: () => void): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-popover-layer]')) return;
      e.stopPropagation();
      e.preventDefault();
      onEscapeRef.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);
}

/**
 * Close a popover when the user presses Escape or presses the mouse anywhere
 * outside `anchorRef`. Unlike a full-screen transparent backdrop, the outside
 * press is NOT swallowed: the clicked button/chart still receives it.
 */
export function useDismiss(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const anchor = anchorRef.current;
      if (anchor && e.target instanceof Node && anchor.contains(e.target)) return;
      // Portalled popovers (SelectBox options) belong to whatever opened them.
      if (e.target instanceof Element && e.target.closest('[data-popover-layer]')) return;
      onCloseRef.current();
    };
    // Escape closes this popover only. Listening on `document` (bubble) runs
    // after the focused element's own handlers but before the app-wide
    // listener on `window`, so stopping here keeps one Esc from also closing
    // the modal or cancelling the drawing tool underneath.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCloseRef.current();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorRef]);
}
