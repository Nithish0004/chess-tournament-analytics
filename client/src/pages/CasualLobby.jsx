import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Gamepad2,
  Lock,
  Plus,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  Clock,
  Swords,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  History,
  AlertCircle,
  Loader2,
  Trash2,
  RefreshCw,
  ExternalLink,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getMyRoomsApi, getMyCasualMatchesApi, joinCasualRoomApi, cancelCasualRoomApi } from '../api';
import { CreateRoomModal } from '../components/chess/CreateRoomModal';
import { MatchReplayModal } from '../components/chess/MatchReplayModal';
import { soundManager } from '../utils/chessSound';

/**
 * Casual Chess Lobby Page
 *
 * Route: /play
 * Hub for creating private rooms, entering existing rooms with password,
 * viewing active rooms, and replaying personal casual match history.
 */
export const CasualLobby = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  // Modal States
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [replayMatchId, setReplayMatchId] = useState(null);

  // Join Room Form State
  const [joinRoomId, setJoinRoomId] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [showJoinPassword, setShowJoinPassword] = useState(false);
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState(null);

  // Active Rooms & Match History
  const [rooms, setRooms] = useState([]);
  const [matches, setMatches] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [cancellingRoomId, setCancellingRoomId] = useState(null);

  const fetchLobbyData = useCallback(async () => {
    try {
      setLoadingData(true);
      const [roomsRes, matchesRes] = await Promise.all([
        getMyRoomsApi().catch(() => ({ rooms: [] })),
        getMyCasualMatchesApi().catch(() => ({ matches: [] })),
      ]);

      if (roomsRes.rooms) setRooms(roomsRes.rooms);
      if (matchesRes.matches) setMatches(matchesRes.matches);
    } catch (err) {
      console.error('[LOBBY_FETCH_ERROR]', err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    fetchLobbyData();
  }, [fetchLobbyData]);

  // Handle Join Room
  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    setJoinError(null);

    const cleanRoomId = joinRoomId.trim();
    const cleanPassword = joinPassword.trim();

    if (!cleanRoomId) {
      setJoinError('Please enter a valid Room ID (e.g. CR-XXXX-XXXX)');
      return;
    }

    if (!cleanPassword) {
      setJoinError('Please enter the secret room password');
      return;
    }

    setJoinLoading(true);
    soundManager.playClick();

    try {
      const res = await joinCasualRoomApi(cleanRoomId, cleanPassword);
      if (res.success) {
        showToast(res.message || 'Entered private room successfully', 'success');
        navigate(`/play/${encodeURIComponent(cleanRoomId)}`);
      } else {
        setJoinError('Unable to join match room.');
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.userMessage || 'Failed to join match room.';
      setJoinError(msg);
    } finally {
      setJoinLoading(false);
    }
  };

  // Handle Cancel Waiting Room
  const handleCancelRoom = async (roomId) => {
    if (!window.confirm(`Are you sure you want to cancel room #${roomId}?`)) return;

    setCancellingRoomId(roomId);
    soundManager.playClick();

    try {
      const res = await cancelCasualRoomApi(roomId);
      if (res.success) {
        showToast(`Room #${roomId} cancelled`, 'info');
        fetchLobbyData();
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.userMessage || 'Failed to cancel room.';
      showToast(msg, 'error');
    } finally {
      setCancellingRoomId(null);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'WAITING':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-condensed uppercase tracking-wider bg-amber-950/60 text-amber-400 border border-amber-500/40">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            Waiting
          </span>
        );
      case 'READY':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-condensed uppercase tracking-wider bg-blue-950/60 text-blue-400 border border-blue-500/40">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
            Ready
          </span>
        );
      case 'IN_PROGRESS':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-condensed uppercase tracking-wider bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            Live Game
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-condensed uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700">
            Completed
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-condensed uppercase tracking-wider bg-rose-950/40 text-rose-400 border border-rose-500/30">
            Cancelled
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-800">
            {status}
          </span>
        );
    }
  };

  const getResultBadge = (result) => {
    if (result === 'win') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-condensed font-bold uppercase tracking-wider bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
          Victory
        </span>
      );
    }
    if (result === 'loss') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-condensed font-bold uppercase tracking-wider bg-rose-950/60 text-rose-400 border border-rose-500/40">
          Defeat
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-condensed font-bold uppercase tracking-wider bg-amber-950/60 text-amber-400 border border-amber-500/40">
        Draw
      </span>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8 max-w-7xl mx-auto w-full animate-fade-in">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#262628]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2 py-0.5 rounded bg-[#E8C27A]/15 text-[#E8C27A] border border-[#E8C27A]/30 text-[10px] font-condensed uppercase tracking-wider font-bold">
              Multiplayer Arena
            </span>
            <span className="text-zinc-600">•</span>
            <span className="text-xs text-[#A1A1AA] font-mono">Unrated Casual Matches</span>
          </div>
          <h1 className="font-condensed text-3xl sm:text-4xl font-extrabold text-[#FAF7F2] tracking-wider uppercase">
            Play Casual Chess
          </h1>
          <p className="text-xs sm:text-sm text-[#A1A1AA] mt-1">
            Challenge your friends in private, password-protected real-time chess rooms.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={fetchLobbyData}
            title="Refresh lobby data"
            className="p-3 rounded-xl border border-[#262628] bg-[#161617] text-[#A1A1AA] hover:text-[#FAF7F2] hover:bg-[#1C1C1E] transition-all cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin text-[#E8C27A]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="btn-gold py-3 px-6 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-lg flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Create Private Room
          </button>
        </div>
      </div>

      {/* Top Action Cards: Create Room & Join Room */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card 1: Create Room Banner */}
        <div className="p-6 sm:p-7 rounded-2xl bg-[#141824] border border-[#262628] shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 right-0 w-64 h-32 bg-[#E8C27A]/5 blur-3xl pointer-events-none" />

          <div>
            <div className="w-12 h-12 rounded-xl bg-[#1C1C1E] border border-[#E8C27A]/30 flex items-center justify-center text-[#E8C27A] mb-4">
              <Gamepad2 className="w-6 h-6 text-[#E8C27A]" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-950/40 border border-emerald-500/30 text-emerald-400 text-[10px] font-condensed font-bold uppercase tracking-wider mb-2">
              <ShieldCheck className="w-3 h-3" /> Private & Password Protected
            </div>

            <h2 className="font-condensed text-2xl font-bold text-[#FAF7F2] tracking-wider uppercase mb-2">
              Host a Private Match
            </h2>
            <p className="text-xs text-[#A1A1AA] leading-relaxed mb-6">
              Create a custom room with your preferred clock format (Bullet, Blitz, Rapid, or Classical). You are automatically seated as White. Share the Room ID and secret password with a friend to begin.
            </p>
          </div>

          <div className="pt-4 border-t border-[#262628] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-[#71717A] font-mono">
              <Clock className="w-3.5 h-3.5 text-[#E8C27A]" /> Rapid 10+5 Default
            </div>
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="btn-gold py-2.5 px-5 rounded-xl font-condensed tracking-wider uppercase text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
            >
              Configure Room <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Card 2: Join Room Form */}
        <div className="p-6 sm:p-7 rounded-2xl bg-[#141824] border border-[#262628] shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 right-0 w-64 h-32 bg-blue-500/5 blur-3xl pointer-events-none" />

          <div>
            <div className="w-12 h-12 rounded-xl bg-[#1C1C1E] border border-blue-500/30 flex items-center justify-center text-blue-400 mb-4">
              <KeyRound className="w-6 h-6 text-blue-400" />
            </div>

            <h2 className="font-condensed text-2xl font-bold text-[#FAF7F2] tracking-wider uppercase mb-1">
              Join Private Room
            </h2>
            <p className="text-xs text-[#A1A1AA] mb-4">
              Enter the Room ID and secret password provided by the match creator.
            </p>

            <form onSubmit={handleJoinSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-condensed uppercase tracking-wider text-[#A1A1AA] font-bold mb-1">
                  Room Identifier
                </label>
                <input
                  type="text"
                  placeholder="e.g. CR-A1B2-C3D4"
                  value={joinRoomId}
                  onChange={(e) => setJoinRoomId(e.target.value.toUpperCase())}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#131314] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm font-mono text-[#FAF7F2] placeholder-[#71717A]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-condensed uppercase tracking-wider text-[#A1A1AA] font-bold mb-1">
                  Room Password
                </label>
                <div className="relative">
                  <input
                    type={showJoinPassword ? 'text' : 'password'}
                    placeholder="Enter password..."
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    className="w-full py-2.5 px-3 pr-10 rounded-xl bg-[#131314] border border-[#262628] focus:border-[#E8C27A] focus:outline-hidden text-sm text-[#FAF7F2] placeholder-[#71717A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowJoinPassword(!showJoinPassword)}
                    className="absolute right-3 top-3 text-[#71717A] hover:text-[#FAF7F2] cursor-pointer"
                  >
                    {showJoinPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {joinError && (
                <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                  <span>{joinError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={joinLoading}
                className="w-full py-2.5 px-4 rounded-xl border border-[#262628] bg-[#1C1C1E] hover:bg-[#262628] text-[#FAF7F2] font-condensed tracking-wider uppercase text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-2"
              >
                {joinLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#E8C27A]" /> Verifying Credentials...
                  </>
                ) : (
                  <>
                    Join Match Room <ArrowRight className="w-4 h-4 text-[#E8C27A]" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Section 2: My Active Rooms */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Swords className="w-5 h-5 text-[#E8C27A]" />
            <h3 className="font-condensed text-xl font-bold text-[#FAF7F2] tracking-wider uppercase">
              My Active Rooms
            </h3>
            <span className="text-xs font-mono text-[#71717A]">
              ({rooms.filter((r) => r.status === 'WAITING' || r.status === 'READY' || r.status === 'IN_PROGRESS').length})
            </span>
          </div>
        </div>

        {loadingData ? (
          <div className="p-8 text-center rounded-2xl bg-[#141824] border border-[#262628]">
            <Loader2 className="w-6 h-6 animate-spin text-[#E8C27A] mx-auto mb-2" />
            <p className="text-xs text-[#71717A] font-mono">Loading your active rooms...</p>
          </div>
        ) : rooms.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-[#141824] border border-[#262628] space-y-2">
            <Gamepad2 className="w-8 h-8 text-[#71717A] mx-auto mb-1 opacity-50" />
            <p className="text-sm font-semibold text-[#FAF7F2]">No active rooms</p>
            <p className="text-xs text-[#71717A] max-w-sm mx-auto">
              You do not have any active waiting or in-progress casual rooms. Create one above to play with a friend.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => {
              const isActive = room.status === 'WAITING' || room.status === 'READY' || room.status === 'IN_PROGRESS';
              return (
                <div
                  key={room.roomId}
                  className="p-5 rounded-xl bg-[#141824] border border-[#262628] hover:border-[#3F3F46] transition-all flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sm text-[#E8C27A]">
                        #{room.roomId}
                      </span>
                      {getStatusBadge(room.status)}
                    </div>

                    <div className="text-xs space-y-1.5">
                      <div className="flex items-center justify-between text-[#A1A1AA]">
                        <span>Opponent:</span>
                        <span className="font-semibold text-[#FAF7F2]">
                          {room.opponentName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#A1A1AA]">
                        <span>Time Control:</span>
                        <span className="font-mono text-[#E8C27A] font-bold">
                          {room.timeControl.name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#71717A] text-[11px]">
                        <span>Your Role:</span>
                        <span className="capitalize">
                          {room.isCreator ? 'Host (White)' : room.myColor ? `Seated (${room.myColor})` : 'Participant'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#262628] flex items-center justify-between gap-2">
                    {room.canCancel && (
                      <button
                        type="button"
                        onClick={() => handleCancelRoom(room.roomId)}
                        disabled={cancellingRoomId === room.roomId}
                        className="py-2 px-3 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-950/30 text-xs font-condensed uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        {cancellingRoomId === room.roomId ? 'Cancelling...' : 'Cancel'}
                      </button>
                    )}

                    {isActive ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/play/${encodeURIComponent(room.roomId)}`)}
                        className="btn-gold py-2 px-4 rounded-lg font-condensed tracking-wider uppercase text-xs font-bold transition-all ml-auto flex items-center gap-1.5 cursor-pointer"
                      >
                        Enter Room <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#71717A] italic ml-auto font-mono">
                        Concluded
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: Recent Casual Matches */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[#E8C27A]" />
            <h3 className="font-condensed text-xl font-bold text-[#FAF7F2] tracking-wider uppercase">
              Recent Casual Matches
            </h3>
            <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700 font-condensed uppercase">
              Unrated History
            </span>
          </div>
        </div>

        {loadingData ? (
          <div className="p-8 text-center rounded-2xl bg-[#141824] border border-[#262628]">
            <Loader2 className="w-6 h-6 animate-spin text-[#E8C27A] mx-auto mb-2" />
            <p className="text-xs text-[#71717A] font-mono">Loading casual match history...</p>
          </div>
        ) : matches.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-[#141824] border border-[#262628] space-y-2">
            <Trophy className="w-8 h-8 text-[#71717A] mx-auto mb-1 opacity-50" />
            <p className="text-sm font-semibold text-[#FAF7F2]">No casual matches played yet</p>
            <p className="text-xs text-[#71717A] max-w-sm mx-auto">
              Completed casual matches will appear here with full move replay and PGN export capabilities.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#141824] border border-[#262628] overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#262628] bg-[#161617] text-[10px] font-condensed font-bold uppercase tracking-wider text-[#71717A]">
                    <th className="py-3 px-4">Room & Date</th>
                    <th className="py-3 px-4">Opponent</th>
                    <th className="py-3 px-4">Your Color</th>
                    <th className="py-3 px-4">Time Control</th>
                    <th className="py-3 px-4">Result</th>
                    <th className="py-3 px-4">End Reason</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262628]">
                  {matches.map((match) => (
                    <tr key={match.matchId} className="hover:bg-[#1C1C1E]/60 transition-colors">
                      <td className="py-3.5 px-4 font-mono">
                        <span className="text-[#E8C27A] font-bold block">#{match.roomId}</span>
                        <span className="text-[10px] text-[#71717A]">
                          {match.endedAt ? new Date(match.endedAt).toLocaleDateString() : 'Recent'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#FAF7F2]">
                        {match.opponentName}
                        <span className="text-[10px] text-[#71717A] font-mono ml-1.5">
                          ({match.opponentRating || 1500})
                        </span>
                      </td>
                      <td className="py-3.5 px-4 capitalize text-[#A1A1AA] flex items-center gap-1.5 mt-1">
                        <span
                          className={`w-2.5 h-2.5 rounded-full border ${
                            match.userColor === 'white' ? 'bg-white border-white' : 'bg-zinc-900 border-zinc-600'
                          }`}
                        />
                        {match.userColor}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#A1A1AA]">
                        {match.timeControl.name}
                      </td>
                      <td className="py-3.5 px-4">
                        {getResultBadge(match.result)}
                      </td>
                      <td className="py-3.5 px-4 text-[#71717A] capitalize">
                        {match.endReason?.replace(/_/g, ' ')?.toLowerCase() || 'Completed'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setReplayMatchId(match.matchId)}
                          className="py-1.5 px-3 rounded-lg border border-[#262628] bg-[#1C1C1E] hover:bg-[#262628] text-[#E8C27A] font-condensed uppercase tracking-wider text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                        >
                          View Replay <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <CreateRoomModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onRoomCreated={() => fetchLobbyData()}
      />

      <MatchReplayModal
        isOpen={Boolean(replayMatchId)}
        matchId={replayMatchId}
        onClose={() => setReplayMatchId(null)}
      />
    </div>
  );
};

export default CasualLobby;
