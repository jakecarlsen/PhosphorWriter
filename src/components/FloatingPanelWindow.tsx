import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Monitor, PanelLeftClose } from 'lucide-react';

interface FloatingPanelWindowProps {
  title: string;
  initialX?: number;
  initialY?: number;
  initialWidth?: number;
  initialHeight?: number;
  zIndex?: number;
  onFocus?: () => void;
  onRedock: () => void;
  children: React.ReactNode;
}

/**
 * Web/browser fallback for detached panels (avoids window.open in iframe preview).
 * Inside the native macOS/Linux Tauri desktop app, detaching opens a real OS window
 * via `open_detached_panel` that can be dragged onto a second monitor.
 */
export const FloatingPanelWindow: React.FC<FloatingPanelWindowProps> = ({
  title,
  initialX = 88,
  initialY = 92,
  initialWidth = 340,
  initialHeight = 560,
  zIndex = 45,
  onFocus,
  onRedock,
  children,
}) => {
  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const [size, setSize] = useState({ w: initialWidth, h: initialHeight });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const resizeRef = useRef<{ startX: number; startY: number; origW: number; origH: number } | null>(
    null
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragRef.current) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const maxX = Math.max(24, window.innerWidth - 180);
        const maxY = Math.max(24, window.innerHeight - 80);
        setPos({
          x: Math.max(8, Math.min(maxX, dragRef.current.origX + dx)),
          y: Math.max(8, Math.min(maxY, dragRef.current.origY + dy)),
        });
      } else if (resizeRef.current) {
        const dx = e.clientX - resizeRef.current.startX;
        const dy = e.clientY - resizeRef.current.startY;
        setSize({
          w: Math.max(280, Math.min(window.innerWidth - 40, resizeRef.current.origW + dx)),
          h: Math.max(300, Math.min(window.innerHeight - 40, resizeRef.current.origH + dy)),
        });
      }
    };

    const onUp = () => {
      dragRef.current = null;
      resizeRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  return (
    <div
      role="region"
      aria-label={`Detached ${title} window`}
      onMouseDown={onFocus}
      className="no-print fixed flex flex-col rounded-md border shadow-2xl overflow-hidden"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: `${size.h}px`,
        zIndex,
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--accent)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Draggable Title Bar */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          onFocus?.();
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          };
        }}
        className="flex items-center justify-between gap-2 px-3 py-2 border-b cursor-move select-none shrink-0"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="text-xs font-semibold truncate">{title}</span>
        </div>

        <button
          type="button"
          onClick={onRedock}
          aria-label={`Re-dock ${title} panel`}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer shrink-0"
          style={{
            borderColor: 'var(--border-strong)',
            color: 'var(--text-secondary)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <PanelLeftClose className="w-3 h-3" />
          <span>Re-dock</span>
        </button>
      </div>

      {/* Multi-monitor Desktop Hint */}
      <div
        className="flex items-center gap-1.5 px-3 py-1 border-b text-[10px] shrink-0"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <Monitor className="w-3 h-3 shrink-0" />
        <span className="truncate">
          Floating preview · On macOS/Linux desktop app, detaches as a real OS window for Monitor 2
        </span>
      </div>

      {/* Panel Body */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</div>

      {/* Bottom-Right Resize Grip */}
      <div
        aria-hidden="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          onFocus?.();
          resizeRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origW: size.w,
            origH: size.h,
          };
        }}
        className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize"
        style={{
          background:
            'linear-gradient(135deg, transparent 50%, var(--border-strong) 50%, var(--border-strong) 65%, transparent 65%, transparent 80%, var(--accent) 80%)',
        }}
      />
    </div>
  );
};
