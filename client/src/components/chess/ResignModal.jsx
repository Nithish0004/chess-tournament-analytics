import React from 'react';
import { Flag, AlertTriangle } from 'lucide-react';

/**
 * Resignation Confirmation Dialog Modal
 *
 * @param {object} props
 * @param {() => void} props.onConfirm - Callback to confirm resignation
 * @param {() => void} props.onCancel - Callback to cancel
 */
export const ResignModal = ({ onConfirm, onCancel }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
      <div className="p-6 rounded-2xl max-w-sm w-full border border-rose-500/40 bg-[#161617] text-center shadow-2xl relative">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-rose-500/10 blur-2xl pointer-events-none" />

        <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center bg-rose-950/40 border border-rose-500/40 mb-3 text-rose-400">
          <Flag className="w-6 h-6 text-rose-400" />
        </div>

        <h3 className="font-condensed text-2xl font-bold text-rose-400 tracking-wider uppercase mb-1">
          Resign Match?
        </h3>
        <p className="text-xs text-[#A1A1AA] mb-6">
          Are you sure you want to resign? Victory will immediately be awarded to your opponent.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 px-4 rounded-xl bg-[#1C1C1E] border border-[#262628] hover:border-[#E8C27A] text-[#FAF7F2] font-condensed tracking-wider uppercase text-xs transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-condensed tracking-wider uppercase text-xs transition-colors shadow-lg cursor-pointer"
          >
            <AlertTriangle className="w-4 h-4" />
            Yes, Resign
          </button>
        </div>
      </div>
    </div>
  );
};

export default ResignModal;
