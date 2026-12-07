import {CheckCircle2, FileSpreadsheet, Upload} from 'lucide-react';
import {useMemo, useState} from 'react';
import {apiFetch} from '../lib/api';
import {getExamShortCode} from '../lib/examLabel';
import type {PengaturanData} from '../types';
import {useToast} from './ToastProvider';

type ImportKind = 'siswa_sas' | 'guru' | 'pemetaan' | 'mapel';

interface Props {
  pengaturan?: PengaturanData;
  readOnly?: boolean;
  onImported: () => void;
}

function parseTsvLines(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim().length > 0)
    .map((line) => line.split('\t').map((cell) => cell.trim()));
}

export function AdminImportPanel({pengaturan, readOnly, onImported}: Props) {
  const toast = useToast();
  const examCode = getExamShortCode(pengaturan?.judul_sumatif);
  const [kind, setKind] = useState<ImportKind>('siswa_sas');
  const [rawText, setRawText] = useState('');
  const [autoCreateKelas, setAutoCreateKelas] = useState(true);
  const [overwritePin, setOverwritePin] = useState(false);
  const [replaceMappings, setReplaceMappings] = useState(false);
  const [updateExistingMapel, setUpdateExistingMapel] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorList, setErrorList] = useState<string[]>([]);

  const parsed = useMemo(() => {
    const grid = parseTsvLines(rawText);
    if (grid.length < 2) {
      return {headers: [] as string[], rows: [] as string[][]};
    }
    return {
      headers: grid[0],
      rows: grid.slice(1),
    };
  }, [rawText]);

  const handleLoadSample = () => {
    setResultMsg('');
    setErrorList([]);
    if (kind === 'siswa_sas') {
      setRawText(
        [
          'Kelas\tNama Siswa\tPAI\tMatematika\tB. Indonesia\tP2AT',
          '7A\tAhmad Fauzi\t84\t78\t82\t88',
          '7A\tSiti Aminah\t90\t72\t85\t91',
          '7B\tMuhammad Rizky\t76\t80\t79\t84',
        ].join('\n')
      );
    } else if (kind === 'guru') {
      setRawText(
        [
          'Nama\tNomor WA\tPIN Awal\tPeran\tKelas Wali',
          'Ust. Budi Santoso\t081234567890\t1234\tguru\t7A',
          'Ustd. Siti Rahma\t081298765432\t4321\tguru\t7B',
        ].join('\n')
      );
    } else if (kind === 'pemetaan') {
      setRawText(
        [
          'Guru\tKelas\tMapel',
          'Ust. Budi Santoso\t7A\tMatematika',
          'Ust. Budi Santoso\t7B\tMatematika',
          'Ustd. Siti Rahma\t7A\tB. Indonesia',
        ].join('\n')
      );
    } else {
      setRawText(
        [
          `Nama Mapel\tKKM\tHanya ${examCode}\tUrutan`,
          'PAI\t75\tTidak\t1',
          'Matematika\t72\tTidak\t2',
          'B. Indonesia\t75\tTidak\t3',
          'P2AT\t75\tYa\t4',
        ].join('\n')
      );
    }
  };

  const handleConfirmImport = async () => {
    if (parsed.rows.length === 0) return;
    setSubmitting(true);
    setResultMsg('');
    setErrorList([]);

    try {
      if (kind === 'siswa_sas') {
        const headers = parsed.headers;
        const mapelCols = headers.slice(2);
        const payloadRows = parsed.rows.map((cells) => {
          const scores: Record<string, string> = {};
          mapelCols.forEach((mName, i) => {
            scores[mName] = cells[i + 2] ?? '';
          });
          return {
            kelas: cells[0] || '',
            nama: cells[1] || '',
            scores,
          };
        });
        const res = await apiFetch<{
          inserted_students: number;
          updated_students: number;
          updated_sas: number;
          errors: string[];
        }>('/api/admin/import/siswa-sas', {
          method: 'POST',
          body: JSON.stringify({rows: payloadRows, auto_create_kelas: autoCreateKelas}),
        });
        const msg = `Selesai: ${res.inserted_students} siswa baru, ${res.updated_students} siswa diperbarui, ${res.updated_sas} nilai ${examCode} tersimpan (RT/RPH tetap aman).`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'guru') {
        const payloadRows = parsed.rows.map((cells) => ({
          nama: cells[0] || '',
          nomor_wa: cells[1] || '',
          pin_awal: cells[2] || '',
          role: cells[3] || 'guru',
          kelas_wali: cells[4] || '',
        }));
        const res = await apiFetch<{created: number; updated: number; errors: string[]}>(
          '/api/admin/import/guru',
          {
            method: 'POST',
            body: JSON.stringify({rows: payloadRows, overwrite_pin: overwritePin}),
          }
        );
        const msg = `Selesai: ${res.created} akun dibuat, ${res.updated} akun diperbarui.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else if (kind === 'pemetaan') {
        const payloadRows = parsed.rows.map((cells) => ({
          guru_nama: cells[0] || '',
          kelas: cells[1] || '',
          mapel_nama: cells[2] || '',
        }));
        const res = await apiFetch<{inserted: number; errors: string[]}>(
          '/api/admin/import/pemetaan',
          {
            method: 'POST',
            body: JSON.stringify({rows: payloadRows, replace_existing: replaceMappings}),
          }
        );
        const msg = `Selesai: ${res.inserted} pemetaan guru-kelas-mapel tersimpan.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      } else {
        const payloadRows = parsed.rows.map((cells) => ({
          nama: cells[0] || '',
          kkm: cells[1] || '',
          hanya_sas: cells[2] || '',
          urutan: cells[3] || '',
        }));
        const res = await apiFetch<{
          created: number;
          updated: number;
          skipped: number;
          errors: string[];
        }>('/api/admin/import/mapel', {
          method: 'POST',
          body: JSON.stringify({rows: payloadRows, update_existing: updateExistingMapel}),
        });
        const msg = `Selesai: ${res.created} mapel baru, ${res.updated} mapel diperbarui, ${res.skipped} dilewati.`;
        setResultMsg(msg);
        setErrorList(res.errors);
        toast.success(msg);
      }
      onImported();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengimpor data.';
      setErrorList([msg]);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
              Impor Data via Tempel TSV (Salin dari Excel)
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
              Pilih jenis data, salin tabel dari Excel (beserta baris judul kolom), lalu tempel di bawah.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 self-start cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Isi Contoh Format</span>
          </button>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
          {(
            [
              {id: 'siswa_sas', label: `1. Siswa & ${examCode}`},
              {id: 'guru', label: '2. Daftar Guru'},
              {id: 'pemetaan', label: '3. Pemetaan Guru'},
              {id: 'mapel', label: '4. Daftar Mapel'},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setKind(t.id);
                setRawText('');
                setResultMsg('');
                setErrorList([]);
              }}
              className={`min-h-[36px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                kind === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="text-[11px] sm:text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
          {kind === 'siswa_sas' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Kelas [Tab] Nama Siswa [Tab] Mapel 1 [Tab] Mapel 2 ...</code>
              <span className="block mt-1 text-slate-500">
                Cocok untuk impor awal nama siswa maupun impor harian nilai {examCode} (2–3 mapel per hari) tanpa menghapus RT/RPH guru.
              </span>
            </span>
          )}
          {kind === 'guru' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Nama [Tab] Nomor WA [Tab] PIN Awal [Tab] Peran (guru/panitia/admin) [Tab] Kelas Wali</code>
            </span>
          )}
          {kind === 'pemetaan' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Guru [Tab] Kelas [Tab] Mapel</code>
            </span>
          )}
          {kind === 'mapel' && (
            <span>
              <strong>Format Kolom:</strong>{' '}
              <code className="font-mono">Nama Mapel [Tab] KKM (0-100) [Tab] Hanya {examCode} (Ya/Tidak) [Tab] Urutan</code>
              <span className="block mt-1 text-slate-500">
                Kolom KKM (default 75), Hanya {examCode} (default Tidak), dan Urutan bersifat opsional.
              </span>
            </span>
          )}
        </div>

        <textarea
          rows={5}
          disabled={readOnly}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            readOnly
              ? 'Mode Panitia (Hanya Baca) — impor TSV hanya tersedia untuk Admin.'
              : 'Tempel (Ctrl+V) data salinan dari Excel di sini...'
          }
          className="w-full rounded-xl border border-slate-300 p-3 font-mono text-[11px] sm:text-xs bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100 disabled:text-slate-500"
        />

        <div className="flex flex-wrap items-center gap-3 text-[11px] sm:text-xs text-slate-700">
          {kind === 'siswa_sas' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateKelas}
                onChange={(e) => setAutoCreateKelas(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Buat kelas otomatis jika kelas di TSV belum terdaftar</span>
            </label>
          )}
          {kind === 'guru' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={overwritePin}
                onChange={(e) => setOverwritePin(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Timpa PIN lama jika nama guru sudah ada</span>
            </label>
          )}
          {kind === 'pemetaan' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceMappings}
                onChange={(e) => setReplaceMappings(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Hapus seluruh pemetaan lama sebelum menyimpan pemetaan baru</span>
            </label>
          )}
          {kind === 'mapel' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={updateExistingMapel}
                onChange={(e) => setUpdateExistingMapel(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
              <span>Perbarui KKM, mode, dan urutan jika nama mapel sudah ada</span>
            </label>
          )}
        </div>
      </div>

      {parsed.headers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                Pratinjau Data ({parsed.rows.length} baris terdeteksi)
              </h3>
              <p className="text-[11px] text-slate-500">
                Menampilkan maksimal 20 baris pertama sebelum disimpan.
              </p>
            </div>
            <button
              type="button"
              disabled={readOnly || submitting || parsed.rows.length === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-2 min-h-[40px] sm:min-h-[44px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{submitting ? 'Mengimpor...' : 'Konfirmasi Impor'}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px] sm:text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2 px-3 w-10">#</th>
                  {parsed.headers.map((h, i) => (
                    <th key={i} className="py-2 px-3 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsed.rows.slice(0, 20).map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono text-slate-400 tabular-nums">{rIdx + 1}</td>
                    {parsed.headers.map((_, cIdx) => (
                      <td key={cIdx} className="py-2 px-3 whitespace-nowrap text-slate-800">
                        {row[cIdx] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {resultMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-700 shrink-0 mt-0.5" />
          <span>{resultMsg}</span>
        </div>
      )}

      {errorList.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] sm:text-xs text-amber-900 space-y-1">
          <div className="font-semibold">Catatan / Baris Bermasalah:</div>
          {errorList.map((e, i) => (
            <div key={i}>• {e}</div>
          ))}
        </div>
      )}
    </div>
  );
}
