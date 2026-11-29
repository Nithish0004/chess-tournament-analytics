import React from 'react';
import { Handshake, Check, X } from 'lucide-react';

/**
 * Incoming Draw Offer Dialog Modal
 *
 * @param {object} props
 * @param {string} [props.proposerName='Your opponent'] - Name of player offering draw
 * @param {() => void} props.onAccept - Callback on acceptance
 * @param {() => void} props.onDecline - Callback on decline
 */
export const DrawOfferModal = ({
  proposerName = 'Your opponent',
  onAccept,
  onDecline,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
      <div className="p-6 rounded-2xl max-w-sm w-full border border-[#E8C27A]/30 bg-[#161617] text-center shadow-2xl relative">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-[#E8C27A]/10 blur-2xl pointer-events-none" />

        <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center bg-[#1C1C1E] border border-[#E8C27A]/40 mb-3 text-[#E8C27A]">
          <Handshake className="w-6 h-6 text-[#E8C27A]" />
        </div>

        <h3 className="font-condensed text-2xl font-bold text-[#E8C27A] tracking-wider uppercase mb-1">
          Draw Offered
        </h3>
        <p className="text-xs text-[#A1A1AA] mb-6">
          <strong className="text-[#FAF7F2]">{proposerName}</strong> has offered a draw by mutual agreement. Do you accept?
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onDecline}
            className="flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-[#1C1C1E] border border-[#262628] hover:border-[#EF4444] text-[#A1A1AA] hover:text-[#EF4444] font-condensed tracking-wider uppercase text-xs transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            Decline
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="btn-gold flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl font-condensed tracking-wider uppercase text-xs transition-all cursor-pointer shadow-lg"
          >
            <Check className="w-4 h-4" />
            Accept Draw
          </button>
        </div>
      </div>
    </div>
  );
};

export default DrawOfferModal;
