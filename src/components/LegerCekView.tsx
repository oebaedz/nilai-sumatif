import {CheckSquare, Table2} from 'lucide-react';
import type {PengaturanData, SessionUser} from '../types';
import {CompletenessView} from './CompletenessView';
import {LegerRemidiView} from './LegerRemidiView';

export type LegerCekSubTab = 'leger' | 'kelengkapan';

interface Props {
  user: SessionUser;
  pengaturan: PengaturanData;
  activeSubTab: LegerCekSubTab;
  canSeeKelengkapan: boolean;
  initialKelas?: string;
  onChangeSubTab: (subTab: LegerCekSubTab) => void;
  onOpenLegerKelas: (kelas: string) => void;
}

export function LegerCekView({
  user,
  pengaturan,
  activeSubTab,
  canSeeKelengkapan,
  initialKelas,
  onChangeSubTab,
  onOpenLegerKelas,
}: Props) {
  const effectiveSubTab: LegerCekSubTab = canSeeKelengkapan ? activeSubTab : 'leger';

  return (
    <div className="space-y-4 sm:space-y-5">
      {canSeeKelengkapan && (
        <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
          {(
            [
              {id: 'leger', label: 'Leger & Remidi', icon: Table2},
              {id: 'kelengkapan', label: 'Kelengkapan Nilai', icon: CheckSquare},
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = effectiveSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeSubTab(t.id)}
                className={`min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-teal-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-500'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {effectiveSubTab === 'kelengkapan' && canSeeKelengkapan ? (
        <CompletenessView
          user={user}
          pengaturan={pengaturan}
          onOpenLegerKelas={onOpenLegerKelas}
        />
      ) : (
        <LegerRemidiView user={user} pengaturan={pengaturan} initialKelas={initialKelas} />
      )}
    </div>
  );
}
