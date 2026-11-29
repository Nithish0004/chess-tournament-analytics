import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Lock,
  Eye,
  EyeOff,
  Clock,
  Zap,
  Flame,
  Hourglass,
  Sliders,
  Copy,
  Check,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Share2,
} from 'lucide-react';
import { createCasualRoomApi } from '../../api';
import { soundManager } from '../../utils/chessSound';

const TIME_PRESETS = [
  { id: 'bullet_1_0', label: '1 min', sublabel: 'Bullet • +0s', initial: 60, inc: 0, icon: Zap },
  { id: 'blitz_3_2', label: '3 min', sublabel: 'Blitz • +2s', initial: 180, inc: 2, icon: Flame },
  { id: 'blitz_5_3', label: '5 min', sublabel: 'Blitz • +3s', initial: 300, inc: 3, icon: Flame },
  { id: 'rapid_10_5', label: '10 min', sublabel: 'Rapid • +5s', initial: 600, inc: 5, icon: Clock, isDefault: true },
  { id: 'rapid_15_10', label: '15 min', sublabel: 'Rapid • +10s', initial: 900, inc: 10, icon: Clock },
  { id: 'classical_30_0', label: '30 min', sublabel: 'Classical • +0s', initial: 1800, inc: 0, icon: Hourglass },
  { id: 'custom', label: 'Custom', sublabel: 'User Configured', initial: 600, inc: 5, icon: Sliders },
];

/**
 * Create Private Casual Room Modal
 * Allows time control selection, custom validation, mandatory password entry,
 * and post-creation invite link sharing.
 */
export const CreateRoomModal = ({ isOpen, onClose, onRoomCreated }) => {
  const navigate = useNavigate();

  const [selectedPreset, setSelectedPreset] = useState('rapid_10_5');
  const [customMinutes, setCustomMinutes] = useState(10);
  const [customIncrement, setCustomIncrement] = useState(5);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Success Step (Step 2)
  const [createdRoom, setCreatedRoom] = useState(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!isOpen) return null;

  const currentPreset = TIME_PRESETS.find((p) => p.id === selectedPreset);

  const getEffectiveTimeControl = () => {
    if (selectedPreset === 'custom') {
      const mins = Math.max(1, Math.min(120, Number(customMinutes) || 10));
      const inc = Math.max(0, Math.min(60, Number(customIncrement) || 0));
      return {
        initialSeconds: mins * 60,
        incrementSeconds: inc,
        label: `${mins} min + ${inc}s (Custom)`,
      };
    }
    return {
      initialSeconds: currentPreset.initial,
      incrementSeconds: currentPreset.inc,
      label: `${currentPreset.label} • ${currentPreset.sublabel}`,
    };
  };

  const timeControl = getEffectiveTimeControl();

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    setError(null);

    const cleanPassword = password.trim();
    if (!cleanPassword) {
      setError('A room password is required to protect your private match.');
      return;
    }

    if (cleanPassword.length < 4) {
      setError('Password must be at least 4 characters long.');
      return;
    }

    if (cleanPassword.length > 64) {
      setError('Password cannot exceed 64 characters.');
      return;
    }

    setIsLoading(true);
    soundManager.playClick();

    try {
      const payload = {
        password: cleanPassword,
        initialTimeSeconds: timeControl.initialSeconds,
        incrementSeconds: timeControl.incrementSeconds,
      };

      const response = await createCasualRoomApi(payload);
      if (response.success && response.room) {
        setCreatedRoom(response.room);
        if (onRoomCreated) onRoomCreated(response.room);
      } else {
        setError('Failed to create match room. Please try again.');
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.userMessage || 'Error creating private room.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const copyRoomId = () => {
    if (!createdRoom) return;
    soundManager.playClick();
    navigator.clipboard.writeText(createdRoom.roomId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const copyInviteLink = () => {
    if (!createdRoom) return;
    soundManager.playClick();
    // In accordance with security requirements, invite links NEVER contain the password
    const inviteUrl = `${window.location.origin}/play/${encodeURIComponent(createdRoom.roomId)}`;
    navigator.clipboard.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleEnterWaitingRoom = () => {
    if (!createdRoom) return;
    soundManager.playClick();
    onClose();
    navigate(`/play/${encodeURIComponent(createdRoom.roomId)}`);
  };

  const handleClose = () => {
    setCreatedRoom(null);
    setPassword('');
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-[#141824] border border-[#262628] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden relative">
        {/* Header Accent Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-20 bg-[#E8C27A]/10 blur-2xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-[#262628] relative">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/30 flex items-center justify-center text-[#E8C27A]">
              <Lock className="w-5 h-5 text-[#E8C27A]" />
            </div>
            <div>
              <h3 className="font-condensed text-xl font-bold text-[#FAF7F2] tracking-wider uppercase">
                {createdRoom ? 'Private Room Ready' : 'Create Private Match'}
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                {createdRoom ? 'Share credentials with your opponent' : 'Casual unrated gameplay with private password'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-[#71717A] hover:text-[#FAF7F2] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        {!createdRoom ? (
          <form onSubmit={handleCreateRoom} className="p-6 space-y-6">
            {/* Time Control Presets */}
            <div>
              <label className="block text-xs font-condensed uppercase tracking-wider text-[#A1A1AA] font-bold mb-2">
                Select Time Control
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {TIME_PRESETS.map((preset) => {
                  const Icon = preset.icon;
                  const isSelected = selectedPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedPreset(preset.id)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                        isSelected
                          ? 'bg-[#1C1C1E] border-[#E8C27A] shadow-[0_0_15px_rgba(232,194,122,0.15)] ring-1 ring-[#E8C27A]'
                          : 'bg-[#131314] border-[#262628] hover:border-[#3F3F46]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={`font-condensed font-bold text-sm ${isSelected ? 'text-[#E8C27A]' : 'text-[#FAF7F2]'}`}>
                          {preset.label}
                        </span>
                        <Icon className={`w-4 h-4 ${isSelected ? 'text-[#E8C27A]' : 'text-[#71717A]'}`} />
                      </div>
                      <span className="text-[10px] text-[#71717A] font-mono leading-tight">
                        {preset.sublabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Inputs */}
            {selectedPreset === 'custom' && (
              <div className="p-4 rounded-xl bg-[#131314] border border-[#262628] space-y-3">
                <span className="text-xs font-condensed uppercase tracking-wider text-[#E8C27A] font-bold">
                  Custom Parameters
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#A1A1AA] mb-1">Initial Minutes (1-120)</label>
                    <input
                      type="number"
                      min="1"
                      max="120"
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(e.target.value)}
                      className="w-full py-2 px-3 rounded-lg bg-[#1C1C1E] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm text-[#FAF7F2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#A1A1AA] mb-1">Increment Seconds (0-60)</label>
                    <input
                      type="number"
                      min="0"
                      max="60"
                      value={customIncrement}
                      onChange={(e) => setCustomIncrement(e.target.value)}
                      className="w-full py-2 px-3 rounded-lg bg-[#1C1C1E] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm text-[#FAF7F2]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Selected Time Control Preview Badge */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#1C1C1E] border border-[#262628]">
              <span className="text-xs text-[#A1A1AA] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#E8C27A]" /> Clock Format:
              </span>
              <span className="text-xs font-mono font-bold text-[#E8C27A]">
                {timeControl.label}
              </span>
            </div>

            {/* Password Input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-condensed uppercase tracking-wider text-[#A1A1AA] font-bold">
                  Room Password <span className="text-rose-400">*</span>
                </label>
                <span className="text-[10px] text-[#71717A]">4-64 characters</span>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter a secret password for your friend..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full py-3 px-4 pr-11 rounded-xl bg-[#131314] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm text-[#FAF7F2] placeholder-[#71717A] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3.5 text-[#71717A] hover:text-[#FAF7F2] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[#71717A] mt-1.5 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Passwords are securely hashed with bcrypt. Never shared over links.
              </p>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={isLoading}
                className="py-2.5 px-5 rounded-xl border border-[#262628] text-xs font-condensed tracking-wider uppercase text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="btn-gold py-2.5 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Creating...
                  </>
                ) : (
                  <>
                    Create Room <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Step 2: Room Created Success State */
          <div className="p-6 space-y-6 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-950/40 border border-emerald-500/40 mx-auto flex items-center justify-center text-emerald-400">
              <Check className="w-8 h-8" />
            </div>

            <div>
              <h4 className="font-condensed text-2xl font-bold text-[#FAF7F2] uppercase tracking-wider mb-1">
                Room Created Successfully!
              </h4>
              <p className="text-xs text-[#A1A1AA]">
                You are assigned to play <strong className="text-[#FAF7F2]">White</strong>. Share the Room ID and Password with your opponent.
              </p>
            </div>

            {/* Credentials Card */}
            <div className="p-5 rounded-2xl bg-[#131314] border border-[#262628] space-y-4 text-left">
              <div>
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-[#71717A] block mb-1">
                  Room Identifier
                </span>
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#1C1C1E] border border-[#262628]">
                  <span className="font-mono font-bold text-base text-[#E8C27A] tracking-wider">
                    {createdRoom.roomId}
                  </span>
                  <button
                    type="button"
                    onClick={copyRoomId}
                    className="flex items-center gap-1.5 text-xs text-[#E8C27A] hover:text-[#FAF7F2] font-condensed uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId ? 'Copied' : 'Copy ID'}
                  </button>
                </div>
              </div>

              <div>
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-[#71717A] block mb-1">
                  Direct Match Link (No Password Embedded)
                </span>
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#1C1C1E] border border-[#262628]">
                  <span className="font-mono text-xs text-[#A1A1AA] truncate max-w-[240px]">
                    {`${window.location.origin}/play/${createdRoom.roomId}`}
                  </span>
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="flex items-center gap-1.5 text-xs text-[#E8C27A] hover:text-[#FAF7F2] font-condensed uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied' : 'Copy Link'}
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#1C1C1E]/60 border border-[#262628] text-[11px] text-[#A1A1AA] space-y-1">
                <p>• <strong>Password:</strong> Communicated by you separately (never stored in links or local storage).</p>
                <p>• <strong>Time Control:</strong> {timeControl.label}</p>
                <p>• <strong>Unrated Match:</strong> Does not affect official ratings or tournament standings.</p>
              </div>
            </div>

            {/* Enter Waiting Room Action */}
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="py-3 px-5 rounded-xl border border-[#262628] text-xs font-condensed tracking-wider uppercase text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] transition-all cursor-pointer"
              >
                Back to Lobby
              </button>
              <button
                type="button"
                onClick={handleEnterWaitingRoom}
                className="btn-gold flex-1 py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                Enter Waiting Room <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CreateRoomModal;
