import {Fragment, useMemo} from 'react';
import {formatTanggalIndo} from '../lib/dateFormat';
import type {
  RaporCatatanItem,
  RaporCetakDataResponse,
  RaporCetakNilaiItem,
  RaporEkskulItem,
  RaporKelasResponse,
  RaporProfilLulusanItem,
  RaporProgramItem,
  SiswaIdentitas,
} from '../types';

export interface RaporPrintSections {
  cover: boolean;
  identitas: boolean;
  rapor: boolean;
}

interface DimensiMetaItem {
  kode: number;
  nama: string;
}

interface Props {
  students: SiswaIdentitas[];
  raporData: RaporKelasResponse;
  cetakData: RaporCetakDataResponse;
  dimensiMeta: DimensiMetaItem[];
  sections: RaporPrintSections;
}

function inferFase(kelas: string): string {
  const k = kelas.trim().toUpperCase();
  if (/^[789]/.test(k) || /^(VII|VIII|IX)\b/.test(k)) return 'D';
  if (/^[1-6]/.test(k)) return Number(k[0]) <= 2 ? 'A' : Number(k[0]) <= 4 ? 'B' : 'C';
  if (/^1[0-2]/.test(k) || /^(X|XI|XII)\b/.test(k)) return k.startsWith('10') || k === 'X' ? 'E' : 'F';
  return 'D';
}

function formatTtl(tempat?: string, tanggal?: string): string {
  const t = (tempat || '').trim();
  const d = formatTanggalIndo(tanggal);
  if (t && d) return `${t}, ${d}`;
  return t || d || '-';
}

export function RaporPrintSheets({
  students,
  raporData,
  cetakData,
  dimensiMeta,
  sections,
}: Props) {
  const {pengaturan, kelas} = raporData;
  const kotaTtd = (pengaturan.kota_ttd || 'Kraksaan').trim();
  const tanggalRapor = formatTanggalIndo(pengaturan.tanggal_rapor) || pengaturan.tanggal_rapor || '-';
  const namaKepsek = (pengaturan.nama_kepsek || '').trim() || '........................................';
  const nipKepsek = (pengaturan.nip_kepsek || '').trim() || '-';
  const namaWali = (cetakData.wali_kelas?.nama || '').trim() || '........................................';
  const nipWali = (cetakData.wali_kelas?.nip || '').trim() || '-';
  const fase = inferFase(kelas);

  const academicMapels = useMemo(() => {
    if (!cetakData.excluded_konversi_mapel_id) return cetakData.mapel_list;
    return cetakData.mapel_list.filter((m) => m.id !== cetakData.excluded_konversi_mapel_id);
  }, [cetakData.mapel_list, cetakData.excluded_konversi_mapel_id]);

  const nilaiMap = useMemo(() => {
    const map = new Map<string, RaporCetakNilaiItem>();
    for (const n of cetakData.nilai) {
      map.set(`${n.siswa_id}|${n.mapel_id}`, n);
    }
    return map;
  }, [cetakData.nilai]);

  const capaianMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cetakData.capaian_mapel) {
      map.set(`${c.siswa_id}|${c.mapel_id}`, (c.deskripsi_capaian || '').trim());
    }
    return map;
  }, [cetakData.capaian_mapel]);

  const profilMap = useMemo(() => {
    const map = new Map<string, Map<number, RaporProfilLulusanItem>>();
    for (const p of raporData.profil_lulusan) {
      let inner = map.get(p.siswa_id);
      if (!inner) {
        inner = new Map<number, RaporProfilLulusanItem>();
        map.set(p.siswa_id, inner);
      }
      inner.set(p.dimensi_kode, p);
    }
    return map;
  }, [raporData.profil_lulusan]);

  const programMap = useMemo(() => {
    const map = new Map<string, {utama?: RaporProgramItem; kanvas?: RaporProgramItem}>();
    for (const p of raporData.program_unggulan) {
      const curr = map.get(p.siswa_id) || {};
      if (p.kategori === 'utama') curr.utama = p;
      if (p.kategori === 'kanvas') curr.kanvas = p;
      map.set(p.siswa_id, curr);
    }
    return map;
  }, [raporData.program_unggulan]);

  const ekskulMap = useMemo(() => {
    const map = new Map<string, RaporEkskulItem[]>();
    for (const e of raporData.ekskul) {
      const list = map.get(e.siswa_id) || [];
      list.push(e);
      map.set(e.siswa_id, list);
    }
    for (const [k, list] of map.entries()) {
      map.set(
        k,
        [...list].sort((a, b) => a.urutan - b.urutan)
      );
    }
    return map;
  }, [raporData.ekskul]);

  const catatanMap = useMemo(() => {
    const map = new Map<string, RaporCatatanItem>();
    for (const c of raporData.catatan) {
      map.set(c.siswa_id, c);
    }
    return map;
  }, [raporData.catatan]);

  return (
    <div className="space-y-6 print:space-y-0">
      {students.map((s) => {
        const sProfil = profilMap.get(s.id);
        const sProg = programMap.get(s.id);
        const sEkskul = ekskulMap.get(s.id) || [];
        const sCatatan = catatanMap.get(s.id);
        const konversiInfo = raporData.program_konversi_source?.by_siswa[s.id];

        const utamaPredikat =
          (sProg?.utama?.predikat || '').trim() || (konversiInfo?.predikat || '').trim();
        const usedKonversi =
          !((sProg?.utama?.predikat || '').trim()) && Boolean((konversiInfo?.predikat || '').trim());
        const utamaKeterangan =
          (sProg?.utama?.keterangan || '').trim() ||
          (usedKonversi && raporData.program_konversi_source?.mapel_nama
            ? `Konversi nilai ${raporData.program_konversi_source.mapel_nama}`
            : '');

        const nisNisnLabel =
          [(s.nis || '').trim(), (s.nisn || '').trim()].filter(Boolean).join(' / ') || '-';
        const tglDiterima = formatTanggalIndo(s.diterima_tanggal) || tanggalRapor;

        return (
          <Fragment key={s.id}>
            {sections.cover && (
              <section className="rapor-sheet-page rapor-sheet-cover bg-white border border-slate-300 shadow-xs mx-auto w-full max-w-[210mm] min-h-[272mm] px-10 py-14 flex flex-col justify-between text-center text-slate-900">
                <div className="space-y-4">
                  <div className="flex justify-center">
                    {pengaturan.logo_url ? (
                      <img
                        src={pengaturan.logo_url}
                        alt={pengaturan.nama_sekolah}
                        className="w-24 h-24 object-contain"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-full border-2 border-slate-800 flex items-center justify-center font-display font-bold text-lg tracking-wider">
                        SMP
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-2">
                    <div className="font-display text-2xl font-bold tracking-wide uppercase">
                      Laporan Hasil Belajar
                    </div>
                    <div className="text-base font-semibold tracking-wide uppercase">
                      Sekolah Menengah Pertama (SMP)
                    </div>
                    <div className="font-display text-lg font-bold tracking-wide uppercase pt-1">
                      {pengaturan.nama_sekolah}
                    </div>
                  </div>
                </div>

                <div className="w-full max-w-md mx-auto space-y-6 my-12">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Nama Peserta Didik
                    </div>
                    <div className="border-2 border-slate-900 rounded-md px-5 py-3.5 font-display text-lg font-bold uppercase tracking-wide">
                      {s.nama}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                      NIS / NISN
                    </div>
                    <div className="border border-slate-900 rounded-md px-5 py-2.5 font-mono text-sm font-semibold tracking-wider">
                      {nisNisnLabel}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-display text-sm font-bold uppercase tracking-wide">
                    {pengaturan.nama_sekolah}
                  </div>
                  {pengaturan.npsn && (
                    <div className="text-xs font-mono">NPSN: {pengaturan.npsn}</div>
                  )}
                  <div className="text-xs text-slate-700">
                    {pengaturan.alamat_sekolah || kotaTtd}
                  </div>
                  <div className="text-xs font-semibold uppercase tracking-wider pt-2">
                    Tahun Ajaran {pengaturan.tahun_ajaran || '2026/2027'}
                  </div>
                </div>
              </section>
            )}

            {sections.identitas && (
              <section className="rapor-sheet-page bg-white border border-slate-300 shadow-xs mx-auto w-full max-w-[210mm] min-h-[272mm] px-8 py-9 text-slate-900 text-[12px] leading-snug flex flex-col justify-between">
                <div>
                  <div className="text-center border-b-2 border-slate-900 pb-3 mb-5">
                    <div className="font-display text-base font-bold uppercase tracking-wide">
                      Identitas Peserta Didik
                    </div>
                    <div className="text-xs font-semibold text-slate-700 mt-0.5">
                      {pengaturan.nama_sekolah}
                      {pengaturan.npsn ? ` · NPSN ${pengaturan.npsn}` : ''}
                    </div>
                  </div>

                  <table className="w-full border-collapse text-[12px]">
                    <tbody>
                      {[
                        ['1.', 'Nama Lengkap Peserta Didik', s.nama],
                        ['2.', 'Nomor Induk / NISN', nisNisnLabel],
                        ['3.', 'Tempat, Tanggal Lahir', formatTtl(s.tempat_lahir, s.tanggal_lahir)],
                        ['4.', 'Jenis Kelamin', s.jenis_kelamin || '-'],
                        ['5.', 'Agama', s.agama || 'Islam'],
                        ['6.', 'Status dalam Keluarga', s.status_keluarga || '-'],
                        ['7.', 'Anak Ke', s.anak_ke || '-'],
                        ['8.', 'Alamat Peserta Didik', s.alamat || '-'],
                        ['9.', 'Sekolah Asal', s.sekolah_asal || '-'],
                        ['10.', 'Diterima di Sekolah Ini', ''],
                        ['', 'a. Di Kelas', s.diterima_kelas || '-'],
                        ['', 'b. Pada Tanggal', formatTanggalIndo(s.diterima_tanggal) || '-'],
                        ['11.', 'Nama Orang Tua', ''],
                        ['', 'a. Ayah', s.nama_ayah || '-'],
                        ['', 'b. Ibu', s.nama_ibu || '-'],
                        ['12.', 'Pekerjaan Orang Tua', ''],
                        ['', 'a. Ayah', s.pekerjaan_ayah || '-'],
                        ['', 'b. Ibu', s.pekerjaan_ibu || '-'],
                      ].map(([no, label, val], idx) => (
                        <tr key={idx} className="align-top">
                          <td className="py-1.5 pr-2 w-7 font-medium">{no}</td>
                          <td className="py-1.5 pr-2 w-56">{label}</td>
                          <td className="py-1.5 pr-2 w-4 text-center">{val !== '' ? ':' : ''}</td>
                          <td className={`py-1.5 ${idx === 0 ? 'font-bold uppercase' : ''}`}>
                            {val}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rapor-avoid-break pt-8 flex items-end justify-between gap-8">
                  <div className="w-[30mm] h-[40mm] border border-slate-800 flex items-center justify-center text-[10px] text-slate-500 text-center px-2">
                    Pas Foto
                    <br />3 × 4 cm
                  </div>

                  <div className="w-64 text-[12px]">
                    <div>
                      {kotaTtd}, {tglDiterima}
                    </div>
                    <div>Kepala Sekolah,</div>
                    <div className="h-16" />
                    <div className="font-bold underline">{namaKepsek}</div>
                    <div className="font-mono text-[11px]">NIP. {nipKepsek}</div>
                  </div>
                </div>
              </section>
            )}

            {sections.rapor && (
              <section className="rapor-sheet-page bg-white border border-slate-300 shadow-xs mx-auto w-full max-w-[210mm] px-7 py-7 text-slate-900 text-[11px] leading-[1.35] space-y-4">
                {/* Kop Laporan Hasil Belajar */}
                <div className="flex items-center gap-3.5 border-b-2 border-slate-900 pb-2.5">
                  {pengaturan.logo_url && (
                    <img
                      src={pengaturan.logo_url}
                      alt={pengaturan.nama_sekolah}
                      className="w-12 h-12 object-contain shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-center">
                    <div className="font-display text-sm font-bold uppercase tracking-wide">
                      Laporan Hasil Belajar Peserta Didik
                    </div>
                    <div className="font-display text-xs font-bold uppercase">
                      {pengaturan.nama_sekolah}
                    </div>
                    {(pengaturan.alamat_sekolah || pengaturan.npsn) && (
                      <div className="text-[10px] text-slate-700">
                        {[
                          pengaturan.npsn ? `NPSN: ${pengaturan.npsn}` : '',
                          pengaturan.alamat_sekolah || '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                {/* Identitas Singkat Siswa */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                  <table className="w-full border-collapse">
                    <tbody>
                      <tr className="align-top">
                        <td className="py-0.5 w-32">Nama Peserta Didik</td>
                        <td className="py-0.5 w-3">:</td>
                        <td className="py-0.5 font-bold uppercase">{s.nama}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">NIS / NISN</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5 font-mono">{nisNisnLabel}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">Sekolah</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5">{pengaturan.nama_sekolah}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">Alamat</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5">{s.alamat || pengaturan.alamat_sekolah || '-'}</td>
                      </tr>
                    </tbody>
                  </table>

                  <table className="w-full border-collapse">
                    <tbody>
                      <tr className="align-top">
                        <td className="py-0.5 w-28">Kelas</td>
                        <td className="py-0.5 w-3">:</td>
                        <td className="py-0.5 font-semibold">{s.kelas}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">Fase</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5">{fase}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">Semester</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5">{pengaturan.semester || 'Ganjil'}</td>
                      </tr>
                      <tr className="align-top">
                        <td className="py-0.5">Tahun Ajaran</td>
                        <td className="py-0.5">:</td>
                        <td className="py-0.5 font-mono">{pengaturan.tahun_ajaran || '2026/2027'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* A & B. Nilai Akademik dan Capaian Kompetensi */}
                <div className="space-y-1.5">
                  <div className="font-display text-[11.5px] font-bold">
                    A &amp; B. Nilai Akademik dan Capaian Kompetensi
                  </div>
                  <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
                    <thead>
                      <tr className="bg-slate-100 font-bold text-center">
                        <th className="border border-slate-800 py-1.5 px-1.5 w-8">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-44">
                          Mata Pelajaran
                        </th>
                        <th className="border border-slate-800 py-1.5 px-1.5 w-11">KKM</th>
                        <th className="border border-slate-800 py-1.5 px-1.5 w-14">Nilai Akhir</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">
                          Capaian Kompetensi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {academicMapels.map((m, idx) => {
                        const n = nilaiMap.get(`${s.id}|${m.id}`);
                        const na = n?.nilai_akhir ?? null;
                        const capaian = capaianMap.get(`${s.id}|${m.id}`) || '';
                        const displayMapel = (m.nama_rapor || '').trim() || m.nama;
                        return (
                          <tr key={m.id} className="rapor-avoid-break align-top">
                            <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 font-medium">
                              {displayMapel}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono tabular-nums">
                              {m.kkm}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono font-bold tabular-nums">
                              {na !== null ? na : '-'}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 leading-snug">
                              {capaian || '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* C. 8 Dimensi Profil Lulusan */}
                <div className="space-y-1.5">
                  <div className="font-display text-[11.5px] font-bold">
                    C. Dimensi Profil Lulusan
                  </div>
                  <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
                    <thead>
                      <tr className="bg-slate-100 font-bold text-center">
                        <th className="border border-slate-800 py-1.5 px-1.5 w-8">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-44">
                          Dimensi
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-36">
                          Predikat
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Deskripsi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dimensiMeta.map((dim, idx) => {
                        const row = sProfil?.get(dim.kode);
                        return (
                          <tr key={dim.kode} className="rapor-avoid-break align-top">
                            <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 font-medium">
                              {dim.nama}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 font-medium">
                              {row?.predikat || '-'}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 leading-snug">
                              {row?.deskripsi || '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* D. Program Unggulan */}
                <div className="rapor-avoid-break space-y-1.5">
                  <div className="font-display text-[11.5px] font-bold">D. Program Unggulan</div>
                  <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
                    <thead>
                      <tr className="bg-slate-100 font-bold text-center">
                        <th className="border border-slate-800 py-1.5 px-1.5 w-8">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-36">
                          Program
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-32">
                          Kelas / Tingkatan
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-28">
                          Predikat
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="align-top">
                        <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono">
                          1
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 font-medium">
                          {sProg?.utama?.program || 'Kitab Kuning / Tahfizh'}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2">
                          {sProg?.utama?.kelas_program || '-'}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 font-medium">
                          {utamaPredikat || '-'}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2">
                          {utamaKeterangan || '-'}
                        </td>
                      </tr>
                      <tr className="align-top">
                        <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono">
                          2
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 font-medium">KANVAS</td>
                        <td className="border border-slate-800 py-1.5 px-2">
                          {sProg?.kanvas?.kelas_program || '-'}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 font-medium">
                          {sProg?.kanvas?.predikat || '-'}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2">
                          {sProg?.kanvas?.keterangan || '-'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* E. Ekstrakurikuler */}
                <div className="rapor-avoid-break space-y-1.5">
                  <div className="font-display text-[11.5px] font-bold">E. Ekstrakurikuler</div>
                  <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
                    <thead>
                      <tr className="bg-slate-100 font-bold text-center">
                        <th className="border border-slate-800 py-1.5 px-1.5 w-8">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-44">
                          Kegiatan Ekstrakurikuler
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-28">
                          Predikat
                        </th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sEkskul.length === 0 ? (
                        <tr>
                          <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono">
                            1
                          </td>
                          <td className="border border-slate-800 py-1.5 px-2">-</td>
                          <td className="border border-slate-800 py-1.5 px-2">-</td>
                          <td className="border border-slate-800 py-1.5 px-2">-</td>
                        </tr>
                      ) : (
                        sEkskul.map((ex, idx) => (
                          <tr key={`${ex.nama_ekskul}-${idx}`} className="align-top">
                            <td className="border border-slate-800 py-1.5 px-1.5 text-center font-mono">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2 font-medium">
                              {ex.nama_ekskul}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2">
                              {ex.predikat || '-'}
                            </td>
                            <td className="border border-slate-800 py-1.5 px-2">
                              {ex.keterangan || '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* F. Ketidakhadiran & G. Catatan Wali Kelas */}
                <div className="rapor-avoid-break grid grid-cols-12 gap-4 items-stretch">
                  <div className="col-span-5 space-y-1.5">
                    <div className="font-display text-[11.5px] font-bold">F. Ketidakhadiran</div>
                    <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
                      <tbody>
                        <tr>
                          <td className="border border-slate-800 py-1.5 px-2">Sakit</td>
                          <td className="border border-slate-800 py-1.5 px-2 text-right font-mono w-20">
                            {sCatatan?.sakit ?? 0} hari
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-slate-800 py-1.5 px-2">Izin</td>
                          <td className="border border-slate-800 py-1.5 px-2 text-right font-mono">
                            {sCatatan?.izin ?? 0} hari
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-slate-800 py-1.5 px-2">Tanpa Keterangan</td>
                          <td className="border border-slate-800 py-1.5 px-2 text-right font-mono">
                            {sCatatan?.tanpa_keterangan ?? 0} hari
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="col-span-7 space-y-1.5 flex flex-col">
                    <div className="font-display text-[11.5px] font-bold">
                      G. Catatan Wali Kelas
                    </div>
                    <div className="flex-1 border border-slate-800 p-2.5 text-[10.5px] leading-snug min-h-[76px]">
                      {(sCatatan?.catatan_wali || '').trim() || '-'}
                    </div>
                  </div>
                </div>

                {/* Blok Tanda Tangan */}
                <div className="rapor-avoid-break pt-4 space-y-5 text-[11px]">
                  <div className="grid grid-cols-2 gap-8">
                    <div className="pl-2">
                      <div>Mengetahui,</div>
                      <div>Orang Tua / Wali,</div>
                      <div className="h-14" />
                      <div>( ........................................ )</div>
                    </div>

                    <div className="pl-6">
                      <div>
                        {kotaTtd}, {tanggalRapor}
                      </div>
                      <div>Wali Kelas {s.kelas},</div>
                      <div className="h-14" />
                      <div className="font-bold underline">{namaWali}</div>
                      <div className="font-mono text-[10.5px]">NIP. {nipWali}</div>
                    </div>
                  </div>

                  <div className="flex justify-center">
                    <div className="w-64 text-left">
                      <div>Mengetahui,</div>
                      <div>Kepala Sekolah,</div>
                      <div className="h-14" />
                      <div className="font-bold underline">{namaKepsek}</div>
                      <div className="font-mono text-[10.5px]">NIP. {nipKepsek}</div>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
