import React from 'react';
import { Loader2, MessageSquare } from 'lucide-react';

interface LoadingScreenProps {
  message: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ message }) => {
  return (
    <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center p-8 text-white">
      <div className="flex flex-col items-center max-w-xs text-center">
        <div className="w-16 h-16 bg-[#007BFF] rounded-2xl flex items-center justify-center mb-6 shadow-xl">
          <MessageSquare className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-xl font-bold mb-2 tracking-tight">{message}</h2>
        <div className="flex items-center gap-2 text-slate-400 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-[#007BFF]" />
          <span>Connecting to ChezaDM...</span>
        </div>
      </div>
    </div>
  );
};
