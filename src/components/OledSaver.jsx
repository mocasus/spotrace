import { useEffect, useRef, useState } from 'react';
import { BatteryCharging, BatteryMedium, ShieldAlert, Thermometer, Wifi, WifiOff } from 'lucide-react';
import { fmtClock, fmtMinutes } from '../lib/format';
import { setKeepScreenOn } from '../lib/nativeBridge';

export function OledSaver({
  open,
  onClose,
  minutesToday,
  trackTitle,
  trackArtist,
  isPlaying,
  isOnline,
  batteryPct,
  batteryTempC,
  isCharging,
  uptimePct = 100,
  dimOpacity = 0.72
}) {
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

  const temp = Number(batteryTempC) || 0;
  const thermalDimActive = temp >= 39;
  const effectiveOpacity = thermalDimActive
    ? Math.min(0.32, Math.max(0.22, dimOpacity * 0.45))
    : Math.max(0.25, Math.min(1, dimOpacity));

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
          opacity: effectiveOpacity
        }}
      >
        <div className="oled-clock num">{clock}</div>
        <div className="oled-mins num">{fmtMinutes(minutesToday)} hari ini · Uptime {uptimePct}%</div>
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: temp >= 42 ? '#ef4444' : thermalDimActive ? '#f59e0b' : undefined }}>
            <Thermometer size={13} />
            {temp.toFixed(1)}°C
          </span>
        </div>
        {thermalDimActive && (
          <div className="oled-thermal">
            <ShieldAlert size={13} /> Thermal Guard aktif — layar diredupkan otomatis untuk mendinginkan HP
          </div>
        )}
        <div className="oled-exit">Ketuk 2× layar untuk keluar mode OLED</div>
      </div>
    </div>
  );
}
