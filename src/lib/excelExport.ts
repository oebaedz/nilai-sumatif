import {getExamShortCode} from './examLabel';
import type {LegerResponse, RemidiItem} from '../types';

export async function exportLegerToExcel(leger: LegerResponse, remidiItems: RemidiItem[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const examCode = getExamShortCode(leger.pengaturan?.judul_sumatif);

  // Sheet 1: Leger Nilai Akhir
  const legerHeaders = [
    'No',
    'Kelas',
    'Nama Siswa',
    ...leger.mapel_list.map((m) => m.nama),
    'Mapel Terisi',
  ];
  const legerRows = leger.students.map((st, idx) => {
    const mapelVals = leger.mapel_list.map((m) => {
      const c = st.nilai_by_mapel[m.id];
      return c && c.nilai_akhir !== null ? c.nilai_akhir : '';
    });
    return [idx + 1, st.kelas, st.nama, ...mapelVals, `${st.terisi_mapel}/${st.total_mapel}`];
  });
  const wsLeger = XLSX.utils.aoa_to_sheet([legerHeaders, ...legerRows]);
  XLSX.utils.book_append_sheet(wb, wsLeger, `Leger ${leger.kelas}`.slice(0, 31));

  // Sheet 2: Rincian Ujian / RT / RPH
  const detailHeaders = [
    'No',
    'Kelas',
    'Nama Siswa',
    'Mata Pelajaran',
    examCode,
    'RT',
    'RPH',
    'Nilai Akhir',
    'KKM',
    'Keterangan',
  ];
  const detailRows: Array<Array<string | number>> = [];
  let rowCounter = 1;
  for (const st of leger.students) {
    for (const m of leger.mapel_list) {
      const c = st.nilai_by_mapel[m.id];
      const ket = !c || c.nilai_akhir === null ? 'Belum Lengkap' : c.remidi ? 'Remidi' : 'Tuntas';
      detailRows.push([
        rowCounter++,
        st.kelas,
        st.nama,
        m.nama,
        c?.sas ?? '',
        m.hanya_sas ? '-' : (c?.rt ?? ''),
        m.hanya_sas ? '-' : (c?.rph ?? ''),
        c?.nilai_akhir ?? '',
        m.kkm,
        ket,
      ]);
    }
  }
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Rincian Nilai');

  // Sheet 3: Daftar Remidi
  const remidiHeaders = ['No', 'Kelas', 'Nama Siswa', 'Mata Pelajaran', 'Nilai Akhir', 'KKM'];
  const classRemidi = remidiItems.filter((r) => r.kelas === leger.kelas);
  const remidiRows = classRemidi.map((r, i) => [
    i + 1,
    r.kelas,
    r.siswa_nama,
    r.mapel_nama,
    r.nilai_akhir,
    r.kkm,
  ]);
  const wsRemidi = XLSX.utils.aoa_to_sheet([remidiHeaders, ...remidiRows]);
  XLSX.utils.book_append_sheet(wb, wsRemidi, 'Daftar Remidi');

  const filename = `Leger_Nilai_${leger.kelas.replace(/\s+/g, '_')}.xlsx`;
  XLSX.writeFile(wb, filename);
}
