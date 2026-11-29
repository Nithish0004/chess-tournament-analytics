import React, { useState, useEffect } from 'react';
import { ShieldAlert, LogOut, Copy, Check, Users, Clock, Loader2 } from 'lucide-react';
import { ChessPiece } from './ChessPiece';
import { soundManager } from '../../utils/chessSound';

/**
 * Waiting Room Screen
 *
 * Handles both Casual waiting (invite link) and Official Tournament waiting
 * (server-authoritative 60-second walkover countdown).
 *
 * @param {object} props
 * @param {string} props.roomId
 * @param {'CASUAL'|'TOURNAMENT'} [props.roomType='CASUAL']
 * @param {object} [props.player] - Present player
 * @param {number|null} [props.waitingDeadline=null] - Authoritative walkover deadline timestamp
 * @param {object} [props.timeControl] - Time control object
 * @param {() => void} props.onCancel - Cancel/leave callback
 */
export const WaitingScreen = ({
  roomId,
  roomType = 'CASUAL',
  player,
  waitingDeadline = null,
  timeControl = { name: '10+5' },
  onCancel,
}) => {
  const [secondsRemaining, setSecondsRemaining] = useState(60);
  const [copied, setCopied] = useState(false);

  // Authoritative server deadline synchronization
  useEffect(() => {
    if (!waitingDeadline) return;

    const updateTimer = () => {
      const now = Date.now();
      const diff = Math.max(0, Math.ceil((waitingDeadline - now) / 1000));
      setSecondsRemaining(diff);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 500);

    return () => clearInterval(interval);
  }, [waitingDeadline]);

  const copyRoomInvite = () => {
    soundManager.playClick();
    const inviteUrl = `${window.location.origin}/play/${encodeURIComponent(roomId)}`;
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = secondsRemaining % 60;
  const formattedCountdown = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isTournament = roomType === 'TOURNAMENT';
  const progressPercent = Math.max(0, Math.min(100, (secondsRemaining / 60) * 100));

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="p-6 sm:p-10 rounded-2xl max-w-lg w-full border border-[#E8C27A]/25 bg-[#161617] text-center shadow-2xl relative">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-32 bg-[#E8C27A]/10 blur-3xl pointer-events-none" />

        {/* Room Header Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#1C1C1E] border border-[#E8C27A]/30 text-xs font-semibold text-[#E8C27A] mb-6 font-condensed uppercase tracking-wider">
          <span>ROOM #{roomId}</span>
          <span>•</span>
          <span>{isTournament ? 'Official Tournament' : 'Casual Match'}</span>
          <span>•</span>
          <span>{timeControl.name || `${Math.floor((timeControl.initialSeconds || 600) / 60)}+${timeControl.incrementSeconds || 0}`}</span>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
        </div>

        {/* Present Player Card */}
        {player && (
          <div className="flex items-center justify-between p-4 rounded-xl bg-[#131314] border border-[#262628] mb-6 text-left">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full border-2 border-[#E8C27A]/40 bg-[#1C1C1E] flex items-center justify-center font-bold text-lg text-[#E8C27A]">
                {player.name?.charAt(0)?.toUpperCase() || 'P'}
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm text-[#FAF7F2]">{player.name}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E8C27A]/15 text-[#E8C27A] border border-[#E8C27A]/30 font-bold uppercase">
                    Present
                  </span>
                </div>
                <div className="text-xs text-[#A1A1AA] flex items-center gap-2 mt-0.5">
                  <span>Rating: {player.rating || 1500}</span>
                  <span className="text-emerald-400 font-medium flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Connected
                  </span>
                </div>
              </div>
            </div>
            <div className="w-8 h-8 flex items-center justify-center">
              <ChessPiece type="p" color={player.color || 'w'} size={30} />
            </div>
          </div>
        )}

        {/* Status Section */}
        {isTournament ? (
          /* Official Walkover Countdown with Restored Original Circular SVG Progress Ring */
          <div className="p-5 rounded-2xl bg-[#131314] border border-[#262628] mb-6 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#E8C27A] uppercase tracking-wider mb-2 font-condensed">
              <Users className="w-4 h-4 animate-pulse text-[#E8C27A]" />
              <span>Opponent Not Connected</span>
            </div>
            <p className="text-xs sm:text-sm text-[#A1A1AA] mb-4">
              Waiting for your assigned tournament opponent to enter the arena...
            </p>

            {/* Restored Synchronized 60-Second Circular Countdown */}
            <div className="flex flex-col items-center justify-center">
              <div className="relative w-32 h-32 flex items-center justify-center mb-2">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    className="stroke-[#262628]"
                    strokeWidth="5"
                    fill="none"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    className="stroke-[#E8C27A] transition-all duration-500 ease-linear"
                    strokeWidth="5"
                    strokeDasharray="264"
                    strokeDashoffset={264 - (264 * progressPercent) / 100}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <div className="absolute flex flex-col items-center justify-center">
                  <span className="font-mono text-2xl font-bold tracking-tight text-[#FAF7F2]">
                    {formattedCountdown}
                  </span>
                  <span className="text-[10px] text-[#A1A1AA] uppercase tracking-widest font-condensed">
                    Remaining
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-[#A1A1AA] flex items-center gap-1.5 mt-2">
                <ShieldAlert className="w-3.5 h-3.5 text-[#E8C27A]" />
                <span>Walkover victory awarded if opponent fails to connect.</span>
              </div>
            </div>
          </div>
        ) : (
          /* Casual Room Invite Section */
          <div className="p-5 rounded-xl bg-[#131314] border border-[#262628] mb-6 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-[#E8C27A] uppercase font-condensed tracking-wider mb-2">
              <Users className="w-4 h-4" />
              Waiting for Opponent to Join
            </div>
            <p className="text-xs text-[#A1A1AA] mb-4">
              Share the Room ID with your opponent. They will be prompted for the password you set.
            </p>
            <button
              type="button"
              onClick={copyRoomInvite}
              className="inline-flex items-center gap-2 py-2 px-4 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/40 text-[#E8C27A] hover:bg-[#202023] transition-colors text-xs font-medium cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Room Link Copied!' : 'Copy Room Link'}
            </button>
          </div>
        )}

        {/* Pulsing indicator */}
        <div className="flex items-center justify-center gap-2 text-xs text-[#71717A] mb-8 font-mono">
          <Loader2 className="w-4 h-4 animate-spin text-[#E8C27A]" />
          <span>Synchronizing with tournament server...</span>
        </div>

        {/* Leave Room Action */}
        <button
          type="button"
          onClick={onCancel}
          className="flex items-center justify-center gap-2 py-3 px-6 rounded-xl bg-[#1C1C1E] border border-[#262628] hover:border-rose-500/50 text-[#A1A1AA] hover:text-rose-400 text-xs font-condensed uppercase tracking-wider transition-colors w-full cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Leave Waiting Room
        </button>
      </div>
    </div>
  );
};

export default WaitingScreen;
