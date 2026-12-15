'use client';

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

export function AtlasPlacePanelFrame({
  className, style, dragging, modal, suspended, titleId, onCollapse, children,
}: {
  className: string;
  style?: CSSProperties;
  dragging: boolean;
  modal: boolean;
  suspended: boolean;
  titleId: string;
  onCollapse: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const priorControlRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!modal || suspended || !dialog) return;

    // A native modal lives above the entire map and makes everything else
    // inert to both pointer and keyboard, including navigation and map pins.
    dialog.showModal();
    const prior = priorControlRef.current;
    const focusTarget = prior && dialog.contains(prior) ? prior : dialog.querySelector<HTMLElement>('[data-atlas-place-focus]');
    focusTarget?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      priorControlRef.current = active instanceof HTMLElement && dialog.contains(active) ? active : null;
      dialog.close();
    };
  }, [modal, suspended]);

  const dragState = dragging ? 'true' : undefined;
  if (!modal) return <div className={className} style={style} data-sheet-dragging={dragState}>{children}</div>;

  return (
    <dialog
      ref={dialogRef}
      className={`${className} atlas-mobile-place-dialog`}
      style={style}
      data-sheet-dragging={dragState}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onCollapse(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || suspended || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        onCollapse();
      }}
    >
      {children}
    </dialog>
  );
}
