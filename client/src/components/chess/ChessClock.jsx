import React, { useState, useEffect, useRef } from 'react';
import { Clock } from 'lucide-react';
import { soundManager } from '../../utils/chessSound';

/**
 * Server-Synchronized Authoritative Chess Clock Component
 *
 * Smoothly interpolates milliseconds between server broadcasts, displays
 * fractional seconds under 20s, and triggers visual low-time alerts.
 *
 * @param {object} props
 * @param {number} props.remainingMs - Authoritative remaining time in milliseconds
 * @param {boolean} props.isActive - Whether this player's clock is currently running
 * @param {boolean} props.isMatchActive - Whether match is currently IN_PROGRESS
 * @param {string} [props.playerName] - Player name label
 * @param {'w'|'b'} props.color - Clock color
 */
export const ChessClock = ({
  remainingMs,
  isActive,
  isMatchActive,
  playerName = '',
  color = 'w',
}) => {
  const [displayedMs, setDisplayedMs] = useState(remainingMs || 0);
  const lastSyncRef = useRef({ time: Date.now(), ms: remainingMs || 0 });
  const hasTickedForLowTime = useRef(false);

  // Synchronize when authoritative server time arrives
  useEffect(() => {
    setDisplayedMs(remainingMs);
    lastSyncRef.current = { time: Date.now(), ms: remainingMs };
  }, [remainingMs]);

  // Smooth interpolation every 50ms while clock is active
  useEffect(() => {
    if (!isActive || !isMatchActive) return;

    const interval = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastSyncRef.current.time;
      const current = Math.max(0, lastSyncRef.current.ms - elapsed);
      setDisplayedMs(current);

      // Audio tick warning when time is critical (< 15s)
      if (current < 15000 && current > 0 && Math.floor(current / 1000) !== hasTickedForLowTime.current) {
        hasTickedForLowTime.current = Math.floor(current / 1000);
        soundManager.playClockTick();
      }
    }, 50);

    return () => clearInterval(interval);
  }, [isActive, isMatchActive]);

  const totalSeconds = Math.max(0, Math.floor(displayedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((displayedMs % 1000) / 100);

  // Formatting: display mm:ss normally, or ss.t when under 20 seconds
  const isCritical = displayedMs <= 30000 && displayedMs > 0;
  const isEmergency = displayedMs <= 10000 && displayedMs > 0;
  const showFraction = displayedMs < 20000;

  const formattedTime = showFraction
    ? `${minutes > 0 ? `${minutes}:` : ''}${String(seconds).padStart(2, '0')}.${tenths}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return (
    <div
      className={`relative flex items-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl transition-all duration-200 border select-none ${
        isActive
          ? isEmergency
            ? 'bg-rose-950/40 border-rose-500 shadow-[0_0_15px_rgba(239,68,68,0.35)] animate-pulse'
            : isCritical
            ? 'bg-amber-950/40 border-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
            : 'bg-[#1C1C1E] border-[#E8C27A] shadow-[0_0_15px_rgba(232,194,122,0.25)]'
          : 'bg-[#131314] border-[#262628] opacity-80'
      }`}
    >
      <Clock
        className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-colors ${
          isActive
            ? isEmergency
              ? 'text-rose-400 animate-spin'
              : isCritical
              ? 'text-amber-400'
              : 'text-[#E8C27A]'
            : 'text-[#71717A]'
        }`}
      />

      <span
        className={`digital-clock-display text-sm sm:text-base md:text-lg font-bold font-mono tracking-wider tabular-nums ${
          isActive
            ? isEmergency
              ? 'text-rose-400'
              : isCritical
              ? 'text-amber-300'
              : 'text-[#FAF7F2]'
            : 'text-[#A1A1AA]'
        }`}
      >
        {formattedTime}
      </span>

      {isActive && (
        <span
          className={`w-2 h-2 rounded-full ${
            isEmergency ? 'bg-rose-500 animate-ping' : isCritical ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400 animate-pulse'
          }`}
        />
      )}
    </div>
  );
};

export default ChessClock;
