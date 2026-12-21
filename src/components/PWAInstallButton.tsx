import React, { useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  /** Compact mode for TopBar; expanded mode for SettingsModal */
  variant?: 'topbar' | 'panel';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'topbar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showManualGuide, setShowManualGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'panel') {
      return (
        <p className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
          PhosphorWrite is already installed and running as a standalone app.
        </p>
      );
    }
    return null;
  }

  // Chromium / Edge / Brave / Android DeX native one-click install
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install PhosphorWrite app"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-fg)',
          outlineColor: 'var(--accent)',
        }}
      >
        <MonitorDown className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  // In topbar, show compact button only on iOS (browsers without beforeinstallprompt)
  if (variant === 'topbar' && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowManualGuide(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
        style={{
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent)',
          color: 'var(--accent)',
          outlineColor: 'var(--accent)',
        }}
      >
        <MonitorDown className="w-3.5 h-3.5" />
        <span>{isIOS ? 'Install on iOS' : 'How to Install from Browser'}</span>
      </button>

      {showManualGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onClick={() => setShowManualGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Browser install instructions"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md border p-5 space-y-3 shadow-2xl text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
                Install PhosphorWrite (Zero Terminal)
              </h3>
              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                aria-label="Close install instructions"
                className="w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p style={{ color: 'var(--text-secondary)' }}>
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Tap <strong>Add to Home Screen</strong>.
              </p>
            ) : (
              <ul className="list-disc pl-4 space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
                <li>
                  <strong>Chrome / Edge / Brave (macOS, Fedora, Android DeX):</strong> Open the published app URL directly in a browser tab, then click the <strong>Install icon</strong> in the right side of the address bar (or Menu → <em>Save and Share → Install PhosphorWrite</em>).
                </li>
                <li>
                  <strong>Safari on macOS Sonoma+:</strong> Open the app URL in Safari, then choose <strong>File → Add to Dock…</strong> to create a standalone Mac app icon.
                </li>
              </ul>
            )}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                className="px-3.5 py-1.5 rounded font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
