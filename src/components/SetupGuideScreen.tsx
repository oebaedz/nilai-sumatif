import {Check, Copy, Database, RefreshCw, ShieldCheck} from 'lucide-react';
import {useState} from 'react';
import {apiFetch} from '../lib/api';
import type {PengaturanData, SessionUser, SystemStatus} from '../types';

interface Props {
  status: SystemStatus & {schema_sql?: string};
  onRetry: () => void;
  onBootstrapped: (token: string, user: SessionUser, pengaturan: PengaturanData) => void;
}

export function SetupGuideScreen({status, onRetry, onBootstrapped}: Props) {
  const [copied, setCopied] = useState(false);
  const [nama, setNama] = useState('');
  const [nomorWa, setNomorWa] = useState('');
  const [pin, setPin] = useState('');
  const [seedDefaults, setSeedDefaults] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleCopySql = async () => {
    if (!status.schema_sql) return;
    await navigator.clipboard.writeText(status.schema_sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(pin.trim())) {
      setError('PIN awal admin harus 4 digit angka.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: SessionUser;
        pengaturan: PengaturanData;
      }>('/api/system/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          nama: nama.trim(),
          nomor_wa: nomorWa.trim(),
          pin: pin.trim(),
          seed_defaults: seedDefaults,
        }),
      });
      onBootstrapped(res.token, res.user, res.pengaturan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun admin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <div className="text-xs font-medium text-teal-700">
          SMP Darul Lughah Wal Karomah · Penyiapan Awal
        </div>
        <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900">
          Aplikasi Nilai Sumatif
        </h1>

        {!status.supabase_configured ? (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
              <Database className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-semibold">Environment Supabase belum diatur</p>
                <p className="mt-1 text-amber-800 leading-relaxed">
                  Tambahkan variabel berikut pada panel <strong>Secrets / Environment</strong> lalu muat ulang status:
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900 text-slate-100 p-4 font-mono text-xs sm:text-sm space-y-1.5 overflow-x-auto">
              <div>SUPABASE_URL=https://xxxx.supabase.co</div>
              <div>SUPABASE_SERVICE_ROLE_KEY=eyJ... <span className="text-slate-400"># Gunakan service_role / sb_secret_...</span></div>
              <div>SESSION_SECRET=isi-string-acak-panjang-minimal-32-karakter</div>
              <div className="text-slate-400"># Opsional: nama Edge Function WAHA di Supabase (default: waha)</div>
              <div>SUPABASE_WAHA_FUNCTION=waha</div>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Periksa Ulang Koneksi</span>
            </button>
          </div>
        ) : !status.schema_ready ? (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">
                {status.error_message?.includes('SUPABASE_SERVICE_ROLE_KEY')
                  ? 'Periksa Kunci API Supabase (Service Role)'
                  : 'Langkah 1: Jalankan Skema SQL di Supabase'}
              </p>
              <p className="mt-1 leading-relaxed">
                {status.error_message?.includes('SUPABASE_SERVICE_ROLE_KEY')
                  ? 'Kunci yang dimasukkan ke SUPABASE_SERVICE_ROLE_KEY terdeteksi sebagai kunci publik (anon / sb_publishable). Silakan ganti di menu Secrets / Environment dengan kunci service_role (atau sb_secret_...) dari Supabase Settings → API.'
                  : 'Koneksi Supabase terdeteksi, namun tabel database belum tersedia. Salin skema SQL di bawah ini, lalu tempel dan jalankan di Supabase SQL Editor.'}
              </p>
              {status.error_message && (
                <p className="mt-2 text-xs text-red-700 font-mono bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                  {status.error_message}
                </p>
              )}
            </div>

            {status.schema_sql && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600">supabase/schema.sql</span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Tersalin' : 'Salin SQL'}</span>
                  </button>
                </div>
                <pre className="max-h-60 overflow-auto rounded-xl bg-slate-900 text-slate-100 p-4 font-mono text-xs leading-relaxed">
                  {status.schema_sql}
                </pre>
              </div>
            )}

            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Cek Ulang Skema Database</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleBootstrap} className="mt-6 space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-sm">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-teal-700" />
              <div>
                <p className="font-semibold">Buat Akun Admin Pertama</p>
                <p className="mt-1 text-teal-800">
                  Database siap digunakan. Daftarkan akun operator/admin pertama untuk mulai mengelola kelas, mapel, siswa, dan guru.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Nama Lengkap Admin
              </label>
              <input
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Contoh: Ust. Ahmad Kurikulum"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-teal-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nomor WhatsApp (Opsional)
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={nomorWa}
                  onChange={(e) => setNomorWa(e.target.value)}
                  placeholder="081234567890"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  PIN Admin (4 Digit Angka)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  maxLength={4}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-teal-700 pin-mask"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={seedDefaults}
                onChange={(e) => setSeedDefaults(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-teal-700"
              />
              <span className="text-sm text-slate-700">
                Muat otomatis daftar awal kelas (<strong>7A–9B</strong>) dan 12 mata pelajaran termasuk <strong>P2AT</strong> (bisa diubah kapan saja).
              </span>
            </label>

            {error && (
              <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Aktifkan & Masuk sebagai Admin'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
