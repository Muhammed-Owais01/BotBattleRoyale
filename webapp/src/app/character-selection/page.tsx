'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { toast } from 'react-hot-toast';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { User, Shield, Info, Check } from 'lucide-react';

interface Character {
  name: string;
  baseSprite: string;
  variantDetails: {
    sprite: string;
    isTaken: boolean;
    takenBy: string | null;
    color: string;
  }[];
}

export default function CharacterSelectionPage() {
  const { user, token, refresh } = useAuth();
  const router = useRouter();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selectedBase, setSelectedBase] = useState<Character | null>(null);
  const [selectedSprite, setSelectedSprite] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [competitionStarted, setCompetitionStarted] = useState(false);

  useEffect(() => {
    if (!user && !loading) {
      router.push('/login');
      return;
    }
  }, [user, loading, router]);

  const fetchCharacters = async () => {
    try {
      const res = await fetch('/api/characters', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setCharacters(data.characters);
        
        // If user already has a sprite, find it
        if (user?.selected_sprite) {
           setSelectedSprite(user.selected_sprite);
           // Find the base character for this sprite
           const baseChar = data.characters.find((c: Character) => 
             c.variantDetails.some(v => v.sprite === user.selected_sprite)
           );
           if (baseChar) setSelectedBase(baseChar);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCompetitionStatus = async () => {
    const res = await fetch('/api/competition/status');
    if (res.ok) {
      const data = await res.json();
      setCompetitionStarted(data.active);
    }
  };

  useEffect(() => {
    if (token) {
      fetchCharacters();
      fetchCompetitionStatus();
      
      // Poll for updates
      const interval = setInterval(() => {
        fetchCharacters();
      }, 3000);
      return () => clearInterval(interval);
    }
  }, [token]);

  const handleSelectBase = (char: Character) => {
    setSelectedBase(char);
    // Auto-select the first sprite of this base character too if not already selected
    if (!selectedSprite || !char.variantDetails.some(v => v.sprite === selectedSprite)) {
        setSelectedSprite(char.variantDetails[0].sprite);
    }
  };

  const handleSelectSprite = (sprite: string) => {
    setSelectedSprite(sprite);
  };

  const handleConfirm = async () => {
    if (!selectedSprite) return;
    
    try {
      const res = await fetch('/api/characters/select', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ sprite: selectedSprite })
      });
      
      const data = await res.json();
      if (res.ok) {
        toast.success('Character successfully selected!');
        await refresh();
      } else {
        toast.error(data.error || 'Selection failed');
      }
    } catch (err) {
      toast.error('Network error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100vh-64px)] bg-mc-black">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-mc-gold"></div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-64px)] bg-mc-black overflow-hidden font-mono">
      {/* Sidebar Character List */}
      <div className="w-24 md:w-64 bg-mc-stone mc-block-border-inset flex flex-col pt-4 overflow-y-auto z-10">
        <div className="px-4 mb-4 hidden md:block">
            <h2 className="font-pixel text-[10px] text-mc-gold mc-gold-shadow uppercase tracking-tighter">Characters</h2>
            <div className="h-0.5 bg-mc-gold mt-2 opacity-30 shadow-mc-glow" />
        </div>
        
        <div className={`space-y-2 p-2 ${selectedBase ? 'blur-sm grayscale opacity-50' : ''} transition-all duration-300`}>
          {characters.map((char) => (
            <div 
              key={char.name}
              onClick={() => handleSelectBase(char)}
              className={`
                group relative flex items-center gap-3 p-2 cursor-pointer mc-block-border
                ${selectedBase?.name === char.name ? 'border-mc-gold bg-mc-cobble' : 'bg-mc-black hover:bg-mc-cobble-light'}
                transition-all duration-150
              `}
            >
              <div className="w-10 h-10 relative flex-shrink-0 bg-mc-stone p-1">
                <Image 
                  src={`/sprites/bot-faces/${char.baseSprite}`} 
                  alt={char.name}
                  width={32}
                  height={32}
                  className="pixelated w-full h-full object-contain"
                />
              </div>
              <span className="hidden md:block text-xs uppercase text-mc-textPrimary truncate">{char.name.replace(/_/g, ' ')}</span>
              {char.variantDetails.every(v => v.isTaken) && (
                <div className="absolute -top-1 -right-1 bg-mc-redstone w-4 h-4 flex items-center justify-center border border-white">
                  <span className="text-[8px] font-bold">X</span>
                </div>
              )}
            </div>
          ))}
        </div>
        
        {/* Focused view when character is selected */}
        {selectedBase && (
          <div className="absolute inset-y-0 left-0 w-24 md:w-64 bg-mc-stone p-2 z-20 flex flex-col gap-2 shadow-2xl transition-all animate-slide-up bg-opacity-95">
             <button 
               onClick={() => setSelectedBase(null)}
               className="text-[10px] text-mc-gold hover:text-white mb-2 font-pixel text-left"
             >
               &lt; BACK TO LIST
             </button>
             
             <div className="p-2 mc-block-border bg-mc-cobble flex items-center gap-2 mb-2">
                <Image 
                  src={`/sprites/bot-faces/${selectedBase.baseSprite}`} 
                  alt="Selected Base"
                  width={32}
                  height={32}
                  className="pixelated"
                />
                <span className="text-xs font-pixel truncate">{selectedBase.name.replace(/_/g, ' ')}</span>
             </div>
             
             <div className="space-y-2 overflow-y-auto">
                <p className="text-[9px] text-mc-gold uppercase font-pixel mb-1 px-1">Colors</p>
                {selectedBase.variantDetails.map((variant) => (
                  <div 
                    key={variant.sprite}
                    onClick={() => !variant.isTaken && handleSelectSprite(variant.sprite)}
                    className={`
                      relative flex items-center gap-3 p-2 cursor-pointer mc-block-border
                      ${selectedSprite === variant.sprite ? 'border-mc-gold bg-mc-cobble-light shadow-mc-glow' : 'bg-mc-black'}
                      ${variant.isTaken ? 'opacity-40 cursor-not-allowed grayscale' : 'hover:scale-105 active:scale-95'}
                      transition-all
                    `}
                  >
                    <div className="w-10 h-10 relative flex-shrink-0">
                      <Image 
                        src={`/sprites/bot-faces/${variant.sprite}`} 
                        alt={variant.sprite}
                        width={32}
                        height={32}
                        className="pixelated w-full h-full object-contain"
                      />
                    </div>
                    <span className="hidden md:block text-[10px] uppercase text-mc-textPrimary truncate">
                        {variant.color}
                    </span>
                    {variant.isTaken && (
                       <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-20">
                          <span className="text-[8px] bg-mc-redstone px-1 text-white uppercase font-bold">TAKEN</span>
                       </div>
                    )}
                  </div>
                ))}
             </div>
          </div>
        )}
      </div>

      {/* Main Preview Area */}
      <div className="flex-1 relative flex flex-col items-center justify-center p-8 bg-mc-black bg-[radial-gradient(circle_at_center,#222_0%,#000_100%)]">
        <div className="absolute top-8 right-8 flex gap-4">
             <div className="bg-mc-cobble mc-block-border px-4 py-2 flex items-center gap-2">
                <User className="w-4 h-4 text-mc-gold" />
                <span className="text-xs text-mc-textPrimary">{user?.username}</span>
             </div>
        </div>

        {selectedSprite ? (
          <div className="flex flex-col items-center animate-slide-up w-full max-w-2xl">
            <div className="relative mb-8 group">
              {/* Character Background Glow */}
              <div className="absolute inset-0 bg-mc-gold/20 blur-3xl group-hover:bg-mc-gold/30 transition-all rounded-full" />
              
              <div className="relative w-64 h-64 md:w-96 md:h-96 mc-block-border bg-mc-cobble p-12 transition-transform duration-500 hover:scale-105">
                <Image 
                  src={`/sprites/bots/${selectedSprite}`}
                  alt="Full Sprite Preview"
                  layout="fill"
                  className="pixelated object-contain p-8 drop-shadow-[0_0_15px_rgba(255,215,0,0.5)]"
                />
              </div>
            </div>

            <div className="text-center mb-8">
              <h1 className="font-pixel text-2xl md:text-3xl text-mc-gold mc-gold-shadow mb-2 uppercase break-words">
                {selectedBase?.name.replace(/_/g, ' ')}
              </h1>
              <p className="text-mc-textMuted uppercase text-sm tracking-widest bg-mc-black/50 px-4 py-1 rounded inline-block">
                VARIANT: {selectedBase?.variantDetails.find(v => v.sprite === selectedSprite)?.color}
              </p>
            </div>

            {/* Check if user already owns this sprite */}
            {user?.selected_sprite === selectedSprite ? (
              <div className="flex items-center gap-3 px-8 py-4 bg-mc-grass border-b-4 border-r-4 border-mc-stone text-mc-black font-pixel text-sm">
                <Check className="w-5 h-5" />
                YOUR ACTIVE CHARACTER
              </div>
            ) : (
                <div className="flex flex-col items-center gap-4">
                   {selectedBase?.variantDetails.find(v => v.sprite === selectedSprite)?.isTaken ? (
                       <div className="flex flex-col items-center">
                          <div className="bg-mc-redstone px-8 py-4 border-b-4 border-r-4 border-mc-black text-white font-pixel text-sm flex items-center gap-3">
                            <Shield className="w-5 h-5" />
                            ALREADY CLAIMED
                          </div>
                          <p className="mt-2 text-xs text-mc-textMuted">Taken by {selectedBase.variantDetails.find(v => v.sprite === selectedSprite)?.takenBy}</p>
                       </div>
                   ) : (
                       <button 
                        onClick={handleConfirm}
                        className="mc-btn mc-btn-gold text-lg px-12 py-6 hover:scale-105 transition-transform"
                       >
                         CONFIRM SELECTION
                       </button>
                   )}
                </div>
            )}
            
            <div className="mt-12 flex items-start gap-4 max-w-md bg-opacity-30 p-4 border border-mc-gold/20">
               <Info className="w-5 h-5 text-mc-gold flex-shrink-0" />
               <p className="text-[10px] leading-relaxed text-mc-textMuted uppercase">
                 EACH CHARACTER IS UNIQUE IN THE ARENA. ONCE CLAIMED, NO OTHER BOT CAN USE THIS IDENTITY. CHOOSE WISELY, COMMANDER.
               </p>
            </div>
          </div>
        ) : (
          <div className="text-center animate-pulse">
            <p className="font-pixel text-mc-gold opacity-50 text-xl uppercase italic">Select a character</p>
            <p className="text-mc-textMuted mt-4 uppercase text-xs tracking-tighter">&lt;&lt; Use the terminal on the left</p>
          </div>
        )}
      </div>

      {/* Decorative Corners */}
      <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-mc-gold opacity-30 pointer-events-none" />
      <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-mc-gold opacity-30 pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-mc-gold opacity-30 pointer-events-none" />
      <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-mc-gold opacity-30 pointer-events-none" />
    </div>
  );
}
