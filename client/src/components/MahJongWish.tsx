import { NormalRank, RANK_NAMES } from '@tichu/shared';
import { usePhoneLayout } from '../layout.js';

type Props = {
  onWish: (rank: NormalRank | null) => void;
};

const RANKS: NormalRank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export default function MahJongWish({ onWish }: Props) {
  // A sideways phone is too short for four rows of ranks: two rows of seven.
  const { landscape } = usePhoneLayout();
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className={`bg-gray-800 ring-1 ring-cream/10 rounded-2xl shadow-2xl w-full ${landscape ? 'p-4 max-w-lg' : 'p-6 max-w-sm'}`}>
        <h3 className={`text-4xl font-bold text-center text-yellow-400 ${landscape ? 'mb-1' : 'mb-4'}`}>
          Mah Jong Wish
        </h3>
        <p className={`text-gray-300 text-3xl text-center ${landscape ? 'mb-3' : 'mb-4'}`}>
          Name a card rank that opponents must play when they can.
        </p>
        <div className={`grid ${landscape ? 'grid-cols-7' : 'grid-cols-4'} gap-2`}>
          {RANKS.map(rank => (
            <button
              key={rank}
              onClick={() => onWish(rank)}
              className="py-2 px-3 btn btn-pass card-rank text-2xl"
            >
              {RANK_NAMES[rank]}
            </button>
          ))}
        </div>
        <button
          onClick={() => onWish(null)}
          className="w-full mt-3 py-2 btn btn-quiet"
        >
          No Wish
        </button>
      </div>
    </div>
  );
}
