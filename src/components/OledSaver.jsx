import { useEffect, useRef, useState } from 'react';
import { BatteryCharging, BatteryMedium, Thermometer, Wifi, WifiOff } from 'lucide-react';
import { fmtClock, fmtMinutes } from '../lib/format';
import { setKeepScreenOn } from '../lib/nativeBridge';

export function OledSaver({ open, onClose, minutesToday, trackTitle, trackArtist, isPlaying, isOnline, batteryPct, batteryTempC, isCharging, dimOpacity = 0.72 }) {
  const [clock, setClock] = useState(() => fmtClock());
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (!open) return undefined;
    setKeepScreenOn(true).catch(() => {});
    const tick = setInterval(() => {
      setClock(fmtClock());
      // Subtle pixel shift every 45s to reduce OLED burn-in on 24/7 spare phones
      const x = Math.round((Math.random() - 0.5) * 36);
      const y = Math.round((Math.random() - 0.5) * 44);
      setOffset({ x, y });
    }, 45000);
    const clockTick = setInterval(() => setClock(fmtClock()), 10000);
    return () => {
      clearInterval(tick);
      clearInterval(clockTick);
      setKeepScreenOn(false).catch(() => {});
    };
  }, [open]);

  if (!open) return null;

  const handleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 360) {
      onClose?.();
    }
    lastTapRef.current = now;
  };

  return (
    <div className="oled-saver" onClick={handleTap} role="dialog" aria-modal="true" aria-label="OLED Screen Saver">
      <div
        className="oled-content"
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px)`,
          opacity: Math.max(0.25, Math.min(1, dimOpacity))
        }}
      >
        <div className="oled-clock num">{clock}</div>
        <div className="oled-mins num">{fmtMinutes(minutesToday)} hari ini</div>
        <div className="oled-track">
          {isPlaying ? `▶ ${trackTitle || 'Spotify aktif'}${trackArtist ? ` — ${trackArtist}` : ''}` : '⏸ Tidak sedang memutar'}
        </div>
        <div className="oled-meta num">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
            {isOnline ? 'Online' : 'Offline'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {isCharging ? <BatteryCharging size={13} /> : <BatteryMedium size={13} />}
            {batteryPct}%
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: batteryTempC >= 42 ? '#ef4444' : undefined }}>
            <Thermometer size={13} />
            {Number(batteryTempC || 0).toFixed(1)}°C
          </span>
        </div>
        <div className="oled-exit">Ketuk 2× layar untuk keluar mode OLED</div>
      </div>
    </div>
  );
}
