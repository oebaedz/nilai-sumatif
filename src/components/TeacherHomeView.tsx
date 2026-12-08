import {CheckCircle2, ChevronRight, Clock, Inbox, Lock, User} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {apiFetchCached, getApiCache} from '../lib/api';
import {getExamShortCode} from '../lib/examLabel';
import type {PengaturanData, SessionUser, TeachingAssignmentCard} from '../types';

interface Props {
  user: SessionUser;
  pengaturan: PengaturanData;
  onSelectAssignment: (kelas: string, mapelId: string) => void;
  onOpenLegerKelas: (kelas: string) => void;
  onOpenDashboard?: () => void;
  onOpenAdmin?: () => void;
}

function AssignmentCardButton({
  card,
  examCode,
  showTeacherName,
  onClick,
}: {
  card: TeachingAssignmentCard;
  examCode: string;
  showTeacherName: boolean;
  onClick: () => void;
}) {
  const pct = card.total_siswa > 0 ? Math.round((card.terisi / card.total_siswa) * 100) : 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-3 sm:p-5 transition-colors flex flex-col justify-between gap-2.5 sm:gap-3 cursor-pointer group min-w-0"
    >
      <div className="flex items-start justify-between gap-1.5 sm:gap-2.5">
        <div className="min-w-0">
          <div className="text-[10px] sm:text-xs text-slate-500 leading-snug">
            <span>Kelas {card.kelas}</span>
            <span className="mx-1 sm:mx-1.5" aria-hidden="true">·</span>
            <span>KKM {card.kkm}</span>
            {card.hanya_sas && (
              <>
                <span className="mx-1 sm:mx-1.5" aria-hidden="true">·</span>
                <span>Hanya {examCode}</span>
              </>
            )}
          </div>
          <h3 className="mt-0.5 font-display text-[13px] sm:text-lg font-bold text-slate-900 group-hover:text-teal-800 truncate">
            {card.mapel_nama}
          </h3>
          {showTeacherName && card.guru_nama && (
            <div className="mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
              {card.guru_nama}
            </div>
          )}
        </div>
        <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 text-slate-400 group-hover:text-teal-700 shrink-0 mt-0.5" />
      </div>

      <div>
        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all ${card.lengkap ? 'bg-emerald-600' : 'bg-teal-700'}`}
            style={{width: `${pct}%`}}
          />
        </div>
        <div className="mt-1.5 sm:mt-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2 text-[10px] sm:text-xs">
          <span className="font-mono tabular-nums text-slate-600 truncate">
            {card.hanya_sas
              ? `${examCode}: ${card.sas_terisi}/${card.total_siswa}`
              : `RT/RPH ${card.rt_rph_terisi}/${card.total_siswa} · ${examCode} ${card.sas_terisi}/${card.total_siswa}`}
          </span>
          {card.lengkap ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
              <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              Lengkap
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 shrink-0">
              <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              Belum
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export function TeacherHomeView({
  user,
  pengaturan,
  onSelectAssignment,
  onOpenLegerKelas,
  onOpenDashboard,
  onOpenAdmin,
}: Props) {
  const [cards, setCards] = useState<TeachingAssignmentCard[]>(
    () =>
      getApiCache<{pengaturan: PengaturanData; cards: TeachingAssignmentCard[]}>(
        '/api/guru/assignments'
      )?.cards ?? []
  );
  const [loading, setLoading] = useState(() => !getApiCache('/api/guru/assignments'));
  const [error, setError] = useState('');
  const [filterStatus, setFilterStatus] = useState<'semua' | 'belum' | 'lengkap'>('semua');

  useEffect(() => {
    let active = true;
    const cached = getApiCache<{pengaturan: PengaturanData; cards: TeachingAssignmentCard[]}>(
      '/api/guru/assignments'
    );
    if (cached) {
      setCards(cached.cards);
      setLoading(false);
    } else {
      setLoading(true);
    }
    apiFetchCached<{pengaturan: PengaturanData; cards: TeachingAssignmentCard[]}>(
      '/api/guru/assignments',
      {
        onRevalidated: (fresh) => {
          if (active) setCards(fresh.cards);
        },
      }
    )
      .then((res) => {
        if (!active) return;
        setCards(res.cards);
      })
      .catch((err) => {
        if (!active || cached) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat daftar kelas dan mapel.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredCards = useMemo(() => {
    if (filterStatus === 'belum') return cards.filter((c) => !c.lengkap);
    if (filterStatus === 'lengkap') return cards.filter((c) => c.lengkap);
    return cards;
  }, [cards, filterStatus]);

  const ownCards = useMemo(() => filteredCards.filter((c) => c.is_own_subject), [filteredCards]);
  const otherClassCards = useMemo(
    () => filteredCards.filter((c) => !c.is_own_subject),
    [filteredCards]
  );

  const isAdminOrPanitia = user.role === 'admin' || user.role === 'panitia';
  const examCode = getExamShortCode(pengaturan.judul_sumatif);

  // Admin & Panitia: group assignment cards by Guru
  const adminGroupedByGuru = useMemo(() => {
    if (!isAdminOrPanitia) return [];
    const groups = new Map<string, {guruNama: string; items: TeachingAssignmentCard[]}>();
    for (const c of filteredCards) {
      const label = c.guru_nama || 'Belum ada pengampu';
      const existing = groups.get(label);
      if (existing) {
        existing.items.push(c);
      } else {
        groups.set(label, {guruNama: label, items: [c]});
      }
    }
    return Array.from(groups.values()).sort((a, b) => {
      const aUnassigned =
        a.guruNama.startsWith('Belum ada') || a.guruNama.startsWith('Admin (Hanya');
      const bUnassigned =
        b.guruNama.startsWith('Belum ada') || b.guruNama.startsWith('Admin (Hanya');
      if (aUnassigned !== bUnassigned) return aUnassigned ? 1 : -1;
      return a.guruNama.localeCompare(b.guruNama);
    });
  }, [filteredCards, isAdminOrPanitia]);

  const totalLengkap = cards.filter((c) => c.lengkap).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Status Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">
            {pengaturan.judul_sumatif} ·{' '}
            {user.role === 'admin'
              ? 'Mode Admin'
              : user.role === 'panitia'
                ? 'Mode Panitia (Hanya Baca)'
                : 'Guru Pengampu'}
          </div>
          <h1 className="mt-0.5 font-display text-base sm:text-2xl font-bold text-slate-900">
            Input Nilai Siswa
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-600">
            <span>
              {totalLengkap} dari {cards.length} tugas lengkap
            </span>
            <span aria-hidden="true">·</span>
            {pengaturan.input_dibuka ? (
              <span className="text-teal-700 font-semibold">Periode Input Dibuka</span>
            ) : (
              <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                {user.kelas_wali
                  ? `Input Ditutup (Wali ${user.kelas_wali} dapat edit)`
                  : 'Input Ditutup (Mode Lihat)'}
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            RT = Rata-rata Tugas · RPH = Rata-rata Penilaian Harian
          </div>
        </div>

        {user.kelas_wali && (
          <button
            type="button"
            onClick={() => onOpenLegerKelas(user.kelas_wali!)}
            className="min-h-[40px] sm:min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 text-teal-800 bg-teal-50 hover:bg-teal-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Leger Wali Kelas {user.kelas_wali}
          </button>
        )}
      </div>

      {/* Filter Bar */}
      {!loading && cards.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
            {(
              [
                {id: 'semua', label: `Semua (${cards.length})`},
                {id: 'belum', label: `Belum (${cards.length - totalLengkap})`},
                {id: 'lengkap', label: `Lengkap (${totalLengkap})`},
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`min-h-[36px] sm:min-h-[38px] px-3 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  filterStatus === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 mb-3">
            <Inbox className="w-5 h-5" />
          </div>
          {cards.length === 0 ? (
            <>
              <p className="font-display font-bold text-sm sm:text-base text-slate-900">
                {isAdminOrPanitia
                  ? 'Belum ada kelas atau mata pelajaran terdaftar'
                  : user.kelas_wali
                    ? `Belum ada tugas input nilai di Kelas ${user.kelas_wali}`
                    : 'Anda belum memiliki tugas input nilai'}
              </p>
              <p className="mt-1.5 max-w-md text-xs sm:text-sm text-slate-500 leading-relaxed">
                {isAdminOrPanitia
                  ? 'Tambahkan daftar kelas, mata pelajaran, dan pemetaan guru di menu Admin agar daftar input muncul di sini.'
                  : user.kelas_wali
                    ? `Anda belum dipetakan mengampu mapel tertentu, dan daftar mapel atau siswa Kelas ${user.kelas_wali} belum tersedia. Hubungi Admin untuk melengkapi data.`
                    : 'Akun Anda belum dipetakan ke kelas dan mata pelajaran mana pun. Hubungi Admin kurikulum untuk menambahkan pemetaan tugas mengajar Anda.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {user.kelas_wali && (
                  <button
                    type="button"
                    onClick={() => onOpenLegerKelas(user.kelas_wali!)}
                    className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
                  >
                    Buka Leger Kelas {user.kelas_wali}
                  </button>
                )}
                {isAdminOrPanitia && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
                  >
                    Kelola Pemetaan di Admin
                  </button>
                )}
                {onOpenDashboard && (
                  <button
                    type="button"
                    onClick={onOpenDashboard}
                    className="min-h-[40px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Kembali ke Dasbor
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="font-display font-semibold text-sm sm:text-base text-slate-900">
                Tidak ada item pada filter ini
              </p>
              <p className="mt-1 text-xs sm:text-sm text-slate-500">
                Coba ubah filter status di atas untuk melihat daftar tugas lainnya.
              </p>
              <button
                type="button"
                onClick={() => setFilterStatus('semua')}
                className="mt-3.5 min-h-[38px] px-4 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Tampilkan Semua ({cards.length})
              </button>
            </>
          )}
        </div>
      ) : isAdminOrPanitia ? (
        /* Admin & Panitia: Grouped per Guru */
        <div className="space-y-5">
          {adminGroupedByGuru.map((group) => {
            const groupDone = group.items.filter((i) => i.lengkap).length;
            return (
              <section key={group.guruNama} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <User className="w-4 h-4 text-teal-700 shrink-0" />
                    <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                      {group.guruNama}
                    </h2>
                  </div>
                  <span className="text-[11px] sm:text-xs font-mono text-slate-500 tabular-nums shrink-0">
                    {groupDone}/{group.items.length} lengkap
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
                  {group.items.map((card) => (
                    <AssignmentCardButton
                      key={`${card.kelas}|${card.mapel_id}`}
                      card={card}
                      examCode={examCode}
                      showTeacherName={false}
                      onClick={() => onSelectAssignment(card.kelas, card.mapel_id)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : user.kelas_wali && otherClassCards.length > 0 ? (
        /* Wali Kelas: Separate Mapel Sendiri vs Mapel Guru Lain */
        <div className="space-y-5">
          {ownCards.length > 0 ? (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  Mapel Anda ({ownCards.length})
                </h2>
                <span className="text-[11px] sm:text-xs text-teal-700 font-medium">
                  {pengaturan.input_dibuka ? 'Dapat diisi sekarang' : 'Input ditutup'}
                </span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
                {ownCards.map((card) => (
                  <AssignmentCardButton
                    key={`${card.kelas}|${card.mapel_id}`}
                    card={card}
                    examCode={examCode}
                    showTeacherName={false}
                    onClick={() => onSelectAssignment(card.kelas, card.mapel_id)}
                  />
                ))}
              </div>
            </section>
          ) : filterStatus === 'semua' ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  Mapel Anda (0)
                </h2>
              </div>
              <div className="bg-slate-100/80 border border-dashed border-slate-300 rounded-xl p-3.5 text-xs text-slate-600">
                Anda belum memiliki mata pelajaran yang diampu langsung. Sebagai Wali Kelas{' '}
                {user.kelas_wali}, Anda tetap dapat memantau
                {!pengaturan.input_dibuka ? ' dan melengkapi RT/RPH' : ''} mapel guru lain di bawah.
              </div>
            </section>
          ) : null}

          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Mapel Guru Lain — Kelas {user.kelas_wali} ({otherClassCards.length})
              </h2>
              <span className="text-[11px] sm:text-xs text-slate-500">
                {pengaturan.input_dibuka
                  ? 'Mode lihat (dapat diedit setelah Admin menutup input)'
                  : 'Input ditutup — Wali kelas dapat melengkapi RT & RPH'}
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
              {otherClassCards.map((card) => (
                <AssignmentCardButton
                  key={`${card.kelas}|${card.mapel_id}`}
                  card={card}
                  examCode={examCode}
                  showTeacherName={true}
                  onClick={() => onSelectAssignment(card.kelas, card.mapel_id)}
                />
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* Regular Teacher: Own Assigned Mapels */
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
          {filteredCards.map((card) => (
            <AssignmentCardButton
              key={`${card.kelas}|${card.mapel_id}`}
              card={card}
              examCode={examCode}
              showTeacherName={false}
              onClick={() => onSelectAssignment(card.kelas, card.mapel_id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
