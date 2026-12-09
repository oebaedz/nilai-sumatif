import {
  Award,
  BookOpenCheck,
  Building2,
  Check,
  EyeOff,
  FileText,
  ImagePlus,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import {formatTanggalIndo, toDateInputValue} from '../lib/dateFormat';
import {getExamShortCode} from '../lib/examLabel';
import type {
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  ProfilePublic,
  SiswaIdentitas,
  UserRole,
} from '../types';
import {AdminImportPanel} from './AdminImportPanel';
import {AdminWahaPanel} from './AdminWahaPanel';
import {useToast} from './ToastProvider';

interface Props {
  pengaturan: PengaturanData;
  currentUserId?: string;
  readOnly?: boolean;
  onPengaturanChanged: (next: PengaturanData) => void;
}

type AdminSubTab = 'siswa' | 'kelas_mapel' | 'akun' | 'pemetaan' | 'waha' | 'profil';

async function resizeImageToPngDataUrl(file: File, maxDim = 192): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas browser tidak tersedia.');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AdminHubView({
  pengaturan,
  currentUserId,
  readOnly = false,
  onPengaturanChanged,
}: Props) {
  const toast = useToast();
  const [tab, setTab] = useState<AdminSubTab>('siswa');
  const [siswaMode, setSiswaMode] = useState<'manual' | 'impor_nilai' | 'impor_identitas'>('manual');
  const [kelasMapelMode, setKelasMapelMode] = useState<'manual' | 'impor'>('manual');
  const [akunMode, setAkunMode] = useState<'manual' | 'impor'>('manual');
  const [pemetaanMode, setPemetaanMode] = useState<'manual' | 'impor'>('manual');
  const [kelasList, setKelasList] = useState<KelasItem[]>(
    () => getApiCache<{kelas: KelasItem[]}>('/api/admin/kelas')?.kelas ?? []
  );
  const [mapelList, setMapelList] = useState<MapelItem[]>(
    () => getApiCache<{mapel: MapelItem[]}>('/api/admin/mapel')?.mapel ?? []
  );
  const [profiles, setProfiles] = useState<ProfilePublic[]>(
    () => getApiCache<{profiles: ProfilePublic[]}>('/api/admin/profiles')?.profiles ?? []
  );
  const [mappings, setMappings] = useState<GuruMapelMapping[]>(
    () => getApiCache<{mappings: GuruMapelMapping[]}>('/api/admin/mappings')?.mappings ?? []
  );
  const [siswaList, setSiswaList] = useState<SiswaIdentitas[]>(
    () =>
      getApiCache<{siswa: SiswaIdentitas[]}>('/api/admin/siswa-identitas?include_inactive=true')
        ?.siswa ?? []
  );
  const [identitasMigrationRequired, setIdentitasMigrationRequired] = useState(false);

  // School, App Branding & Rapor A4 Settings state
  const [namaApp, setNamaApp] = useState(pengaturan.nama_app || 'Nilai Sumatif');
  const [namaSekolah, setNamaSekolah] = useState(pengaturan.nama_sekolah);
  const [judulSumatif, setJudulSumatif] = useState(pengaturan.judul_sumatif);
  const [logoUrl, setLogoUrl] = useState(pengaturan.logo_url || '');
  const [npsn, setNpsn] = useState(pengaturan.npsn || '');
  const [alamatSekolah, setAlamatSekolah] = useState(pengaturan.alamat_sekolah || '');
  const [semester, setSemester] = useState(pengaturan.semester || 'Ganjil');
  const [tahunAjaran, setTahunAjaran] = useState(pengaturan.tahun_ajaran || '2026/2027');
  const [kotaTtd, setKotaTtd] = useState(pengaturan.kota_ttd || 'Kraksaan');
  const [tanggalRapor, setTanggalRapor] = useState(
    pengaturan.tanggal_rapor || '26 Desember 2026'
  );
  const [namaKepsek, setNamaKepsek] = useState(
    pengaturan.nama_kepsek || 'SUCI MULYANA, S.Pd., M.M.'
  );
  const [nipKepsek, setNipKepsek] = useState(pengaturan.nip_kepsek || '');
  const [savingProfil, setSavingProfil] = useState(false);

  // Siswa Tab state
  const [siswaFilterKelas, setSiswaFilterKelas] = useState('');
  const [siswaSearch, setSiswaSearch] = useState('');
  const [showArchivedSiswa, setShowArchivedSiswa] = useState(false);
  const [newSiswaNama, setNewSiswaNama] = useState('');
  const [newSiswaNisn, setNewSiswaNisn] = useState('');
  const [newSiswaKelas, setNewSiswaKelas] = useState('');
  const [editingSiswaId, setEditingSiswaId] = useState<string | null>(null);
  const [editSiswaNama, setEditSiswaNama] = useState('');
  const [editSiswaKelas, setEditSiswaKelas] = useState('');
  const [confirmDeleteSiswaId, setConfirmDeleteSiswaId] = useState<string | null>(null);
  const [identitasModalSiswa, setIdentitasModalSiswa] = useState<SiswaIdentitas | null>(null);
  const [identitasForm, setIdentitasForm] = useState({
    nis: '',
    nisn: '',
    jenis_kelamin: '',
    tempat_lahir: '',
    tanggal_lahir: '',
    agama: 'Islam',
    status_keluarga: '',
    anak_ke: '',
    alamat: '',
    sekolah_asal: '',
    diterima_kelas: '',
    diterima_tanggal: '',
    nama_ayah: '',
    nama_ibu: '',
    pekerjaan_ayah: '',
    pekerjaan_ibu: '',
  });
  const [savingIdentitas, setSavingIdentitas] = useState(false);

  // Dynamic Kelas Form & Edit
  const [newKelasNama, setNewKelasNama] = useState('');
  const [newKelasUrutan, setNewKelasUrutan] = useState('1');
  const [editingKelasId, setEditingKelasId] = useState<string | null>(null);
  const [editKelasNama, setEditKelasNama] = useState('');
  const [editKelasUrutan, setEditKelasUrutan] = useState('1');
  const [confirmDeleteKelasId, setConfirmDeleteKelasId] = useState<string | null>(null);

  // Dynamic Mapel Form & Edit
  const [newMapelNama, setNewMapelNama] = useState('');
  const [newMapelKkm, setNewMapelKkm] = useState('75');
  const [newMapelHanyaSas, setNewMapelHanyaSas] = useState(false);
  const [editingMapelId, setEditingMapelId] = useState<string | null>(null);
  const [editMapelNama, setEditMapelNama] = useState('');
  const [editMapelUrutan, setEditMapelUrutan] = useState('1');
  const [editMapelKkm, setEditMapelKkm] = useState('75');
  const [editMapelHanyaSas, setEditMapelHanyaSas] = useState(false);
  const [confirmDeleteMapelId, setConfirmDeleteMapelId] = useState<string | null>(null);

  // New Profile Form & Edit
  const [newGuruNama, setNewGuruNama] = useState('');
  const [newGuruWa, setNewGuruWa] = useState('');
  const [newGuruPin, setNewGuruPin] = useState('');
  const [newGuruRole, setNewGuruRole] = useState<UserRole>('guru');
  const [newGuruWali, setNewGuruWali] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editProfileNama, setEditProfileNama] = useState('');
  const [editProfileRole, setEditProfileRole] = useState<UserRole>('guru');
  const [editProfileWali, setEditProfileWali] = useState('');
  const [editProfileWa, setEditProfileWa] = useState('');

  // Reset PIN & Delete confirmation inline state
  const [resetPinTarget, setResetPinTarget] = useState<string | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);

  // New Mapping Form, Edit & Filter
  const [mapGuruId, setMapGuruId] = useState('');
  const [mapKelas, setMapKelas] = useState('');
  const [mapMapelId, setMapMapelId] = useState('');
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [editMapGuruId, setEditMapGuruId] = useState('');
  const [editMapKelas, setEditMapKelas] = useState('');
  const [editMapMapelId, setEditMapMapelId] = useState('');
  const [confirmDeleteMapId, setConfirmDeleteMapId] = useState<string | null>(null);
  const [mappingSearch, setMappingSearch] = useState('');
  const [mappingFilterKelas, setMappingFilterKelas] = useState('');

  const examCode = getExamShortCode(pengaturan.judul_sumatif);

  useEffect(() => {
    setNamaApp(pengaturan.nama_app || 'Nilai Sumatif');
    setNamaSekolah(pengaturan.nama_sekolah);
    setJudulSumatif(pengaturan.judul_sumatif);
    setLogoUrl(pengaturan.logo_url || '');
    setNpsn(pengaturan.npsn || '');
    setAlamatSekolah(pengaturan.alamat_sekolah || '');
    setSemester(pengaturan.semester || 'Ganjil');
    setTahunAjaran(pengaturan.tahun_ajaran || '2026/2027');
    setKotaTtd(pengaturan.kota_ttd || 'Kraksaan');
    setTanggalRapor(pengaturan.tanggal_rapor || '26 Desember 2026');
    setNamaKepsek(pengaturan.nama_kepsek || 'SUCI MULYANA, S.Pd., M.M.');
    setNipKepsek(pengaturan.nip_kepsek || '');
  }, [pengaturan]);

  const loadAll = useCallback(
    async (force = true) => {
      try {
        const [kRes, mRes, pRes, mapRes, sRes] = await Promise.all([
          apiFetchCached<{kelas: KelasItem[]}>('/api/admin/kelas', {
            force,
            onRevalidated: (fresh) => setKelasList(fresh.kelas),
          }),
          apiFetchCached<{mapel: MapelItem[]}>('/api/admin/mapel', {
            force,
            onRevalidated: (fresh) => setMapelList(fresh.mapel),
          }),
          apiFetchCached<{profiles: ProfilePublic[]}>('/api/admin/profiles', {
            force,
            onRevalidated: (fresh) => setProfiles(fresh.profiles),
          }),
          apiFetchCached<{mappings: GuruMapelMapping[]}>('/api/admin/mappings', {
            force,
            onRevalidated: (fresh) => setMappings(fresh.mappings),
          }),
          apiFetchCached<{siswa: SiswaIdentitas[]; migration_required?: boolean}>(
            '/api/admin/siswa-identitas?include_inactive=true',
            {
              force,
              onRevalidated: (fresh) => {
                setSiswaList(fresh.siswa);
                setIdentitasMigrationRequired(Boolean(fresh.migration_required));
              },
            }
          ),
        ]);
        setKelasList(kRes.kelas);
        setMapelList(mRes.mapel);
        setProfiles(pRes.profiles);
        setMappings(mapRes.mappings);
        setSiswaList(sRes.siswa);
        setIdentitasMigrationRequired(Boolean(sRes.migration_required));
        const firstActiveKelas = kRes.kelas.find((k) => k.aktif);
        const firstActiveMapel =
          mRes.mapel.find((m) => m.aktif && !m.hanya_sas) || mRes.mapel.find((m) => m.aktif);
        if (firstActiveKelas) {
          const namaKelas = firstActiveKelas.nama;
          setMapKelas((prev) => prev || namaKelas);
          setNewSiswaKelas((prev) => prev || namaKelas);
        }
        if (firstActiveMapel) {
          const mapelIdVal = firstActiveMapel.id;
          setMapMapelId((prev) => prev || mapelIdVal);
        }
        if (pRes.profiles.length > 0) {
          const firstProfileId = pRes.profiles[0].id;
          setMapGuruId((prev) => prev || firstProfileId);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat data admin.');
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const activeKelasList = useMemo(() => kelasList.filter((k) => k.aktif), [kelasList]);
  const archivedKelasList = useMemo(() => kelasList.filter((k) => !k.aktif), [kelasList]);
  const activeMapelList = useMemo(() => mapelList.filter((m) => m.aktif), [mapelList]);
  const archivedMapelList = useMemo(() => mapelList.filter((m) => !m.aktif), [mapelList]);

  const activeSiswaCount = useMemo(
    () => siswaList.filter((s) => s.aktif).length,
    [siswaList]
  );
  const archivedSiswaCount = useMemo(
    () => siswaList.filter((s) => !s.aktif).length,
    [siswaList]
  );

  const filteredSiswa = useMemo(() => {
    const q = siswaSearch.trim().toLowerCase();
    return siswaList.filter((s) => {
      if (!showArchivedSiswa && !s.aktif) return false;
      if (siswaFilterKelas && s.kelas !== siswaFilterKelas) return false;
      if (q && !s.nama.toLowerCase().includes(q) && !s.nisn.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [siswaList, showArchivedSiswa, siswaFilterKelas, siswaSearch]);

  const filteredMappings = useMemo(() => {
    const q = mappingSearch.trim().toLowerCase();
    return mappings.filter((m) => {
      if (mappingFilterKelas && m.kelas !== mappingFilterKelas) return false;
      if (
        q &&
        !m.guru_nama.toLowerCase().includes(q) &&
        !m.mapel_nama.toLowerCase().includes(q) &&
        !m.kelas.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mappings, mappingSearch, mappingFilterKelas]);

  const handleToggleInput = async () => {
    if (readOnly) return;
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({input_dibuka: !pengaturan.input_dibuka}),
      });
      onPengaturanChanged(res.pengaturan);
      toast.success(
        res.pengaturan.input_dibuka
          ? 'Input nilai guru sekarang DIBUKA.'
          : 'Input nilai guru sekarang DITUTUP. Wali kelas dapat mengedit nilai kelasnya.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status input.');
    }
  };

  const handleToggleMenuRapor = async () => {
    if (readOnly) return;
    const nextValue = !Boolean(pengaturan.menu_rapor_aktif);
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({menu_rapor_aktif: nextValue}),
      });
      onPengaturanChanged(res.pengaturan);
      toast.success(
        res.pengaturan.menu_rapor_aktif
          ? 'Menu Data Rapor sekarang DIAKTIFKAN.'
          : 'Menu Data Rapor sekarang DINONAKTIFKAN (fokus input nilai).'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status menu rapor.');
    }
  };

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Pilih file gambar PNG, JPG, atau WebP.');
      return;
    }
    try {
      const dataUrl = await resizeImageToPngDataUrl(file, 192);
      setLogoUrl(dataUrl);
      toast.info('Logo siap. Klik Simpan Profil untuk menerapkan ke aplikasi & tab.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses gambar logo.');
    }
  };

  const handleSaveProfil = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!namaApp.trim() || !namaSekolah.trim() || !judulSumatif.trim()) {
      toast.error('Nama aplikasi, nama sekolah, dan judul sumatif wajib diisi.');
      return;
    }
    setSavingProfil(true);
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({
          nama_app: namaApp.trim(),
          nama_sekolah: namaSekolah.trim(),
          judul_sumatif: judulSumatif.trim(),
          logo_url: logoUrl.trim(),
          npsn: npsn.trim(),
          alamat_sekolah: alamatSekolah.trim(),
          semester: semester.trim(),
          tahun_ajaran: tahunAjaran.trim(),
          kota_ttd: kotaTtd.trim(),
          tanggal_rapor: tanggalRapor.trim(),
          nama_kepsek: namaKepsek.trim(),
          nip_kepsek: nipKepsek.trim(),
        }),
      });
      onPengaturanChanged(res.pengaturan);
      toast.success('Profil sekolah & pengaturan rapor berhasil disimpan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan profil sekolah.');
    } finally {
      setSavingProfil(false);
    }
  };

  const openIdentitasModal = (s: SiswaIdentitas) => {
    setIdentitasModalSiswa(s);
    setIdentitasForm({
      nis: s.nis || '',
      nisn: s.nisn || '',
      jenis_kelamin: s.jenis_kelamin || '',
      tempat_lahir: s.tempat_lahir || '',
      tanggal_lahir: s.tanggal_lahir || '',
      agama: s.agama || 'Islam',
      status_keluarga: s.status_keluarga || '',
      anak_ke: s.anak_ke || '',
      alamat: s.alamat || '',
      sekolah_asal: s.sekolah_asal || '',
      diterima_kelas: s.diterima_kelas || '',
      diterima_tanggal: s.diterima_tanggal || '',
      nama_ayah: s.nama_ayah || '',
      nama_ibu: s.nama_ibu || '',
      pekerjaan_ayah: s.pekerjaan_ayah || '',
      pekerjaan_ibu: s.pekerjaan_ibu || '',
    });
  };

  const handleSaveIdentitasSiswa = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !identitasModalSiswa) return;
    setSavingIdentitas(true);
    try {
      await apiFetch(`/api/admin/siswa/${identitasModalSiswa.id}/identitas`, {
        method: 'PATCH',
        body: JSON.stringify(identitasForm),
      });
      setIdentitasModalSiswa(null);
      await loadAll();
      toast.success(`Identitas rapor ${identitasModalSiswa.nama} berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan identitas siswa.');
    } finally {
      setSavingIdentitas(false);
    }
  };

  // Siswa CRUD handlers
  const handleAddSiswa = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !newSiswaNama.trim() || !newSiswaKelas.trim()) return;
    try {
      await apiFetch('/api/admin/siswa', {
        method: 'POST',
        body: JSON.stringify({
          nama: newSiswaNama.trim(),
          kelas: newSiswaKelas.trim(),
          nisn: newSiswaNisn.trim() || undefined,
        }),
      });
      setNewSiswaNama('');
      setNewSiswaNisn('');
      await loadAll();
      toast.success('Siswa baru berhasil ditambahkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah siswa.');
    }
  };

  const handleSaveEditSiswa = async (id: string) => {
    if (readOnly || !editSiswaNama.trim() || !editSiswaKelas.trim()) return;
    try {
      await apiFetch(`/api/admin/siswa/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({nama: editSiswaNama.trim(), kelas: editSiswaKelas.trim()}),
      });
      setEditingSiswaId(null);
      await loadAll();
      toast.success('Data siswa berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui siswa.');
    }
  };

  const handleDeleteSiswa = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/siswa/${id}`, {method: 'DELETE'});
      setConfirmDeleteSiswaId(null);
      await loadAll();
      toast.info(`Siswa "${nama}" dihapus/diarsipkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus siswa.');
    }
  };

  const handleRestoreSiswa = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/siswa/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({aktif: true}),
      });
      await loadAll();
      toast.success(`Siswa "${nama}" berhasil dipulihkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulihkan siswa.');
    }
  };

  // Kelas CRUD handlers
  const handleSeedDefaults = async () => {
    if (readOnly) return;
    try {
      await apiFetch('/api/admin/seed-defaults', {method: 'POST'});
      await loadAll();
      toast.success('Kelas 7A–9B dan 12 mata pelajaran default berhasil dimuat.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat data default.');
    }
  };

  const handleAddKelas = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !newKelasNama.trim()) return;
    try {
      await apiFetch('/api/admin/kelas', {
        method: 'POST',
        body: JSON.stringify({nama: newKelasNama.trim(), urutan: Number(newKelasUrutan) || 10}),
      });
      setNewKelasNama('');
      await loadAll();
      toast.success('Kelas berhasil ditambahkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah kelas.');
    }
  };

  const handleSaveEditKelas = async (id: string) => {
    if (readOnly || !editKelasNama.trim()) return;
    try {
      await apiFetch(`/api/admin/kelas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nama: editKelasNama.trim(),
          urutan: Number(editKelasUrutan) || 1,
        }),
      });
      setEditingKelasId(null);
      await loadAll();
      toast.success('Data kelas berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah kelas.');
    }
  };

  const handleDeleteKelas = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/kelas/${id}`, {method: 'DELETE'});
      setConfirmDeleteKelasId(null);
      await loadAll();
      toast.info(`Kelas "${nama}" dihapus/diarsipkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus kelas.');
    }
  };

  const handleRestoreKelas = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/kelas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({aktif: true}),
      });
      await loadAll();
      toast.success(`Kelas "${nama}" berhasil dipulihkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulihkan kelas.');
    }
  };

  // Mapel CRUD handlers
  const handleAddMapel = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !newMapelNama.trim()) return;
    try {
      await apiFetch('/api/admin/mapel', {
        method: 'POST',
        body: JSON.stringify({
          nama: newMapelNama.trim(),
          kkm: Number(newMapelKkm) || 75,
          hanya_sas: newMapelHanyaSas,
          urutan: activeMapelList.length + 1,
        }),
      });
      setNewMapelNama('');
      setNewMapelHanyaSas(false);
      await loadAll();
      toast.success('Mata pelajaran berhasil disimpan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah mapel.');
    }
  };

  const handleSaveEditMapel = async (id: string) => {
    if (readOnly || !editMapelNama.trim()) return;
    const kkmNum = Number(editMapelKkm);
    if (!Number.isInteger(kkmNum) || kkmNum < 0 || kkmNum > 100) {
      toast.error('KKM harus angka 0 sampai 100.');
      return;
    }
    try {
      await apiFetch(`/api/admin/mapel/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nama: editMapelNama.trim(),
          urutan: Number(editMapelUrutan) || 1,
          kkm: kkmNum,
          hanya_sas: editMapelHanyaSas,
        }),
      });
      setEditingMapelId(null);
      await loadAll();
      toast.success('Mata pelajaran berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui mapel.');
    }
  };

  const handleUpdateKkm = async (mapelId: string, nextKkm: number) => {
    if (readOnly || !Number.isInteger(nextKkm) || nextKkm < 0 || nextKkm > 100) return;
    try {
      await apiFetch(`/api/admin/mapel/${mapelId}`, {
        method: 'PATCH',
        body: JSON.stringify({kkm: nextKkm}),
      });
      await loadAll();
      toast.success('KKM berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah KKM.');
    }
  };

  const handleToggleHanyaSas = async (m: MapelItem) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/mapel/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({hanya_sas: !m.hanya_sas}),
      });
      await loadAll();
      toast.success(`Aturan ${m.nama} diperbarui.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah aturan mapel.');
    }
  };

  const handleDeleteMapel = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/mapel/${id}`, {method: 'DELETE'});
      setConfirmDeleteMapelId(null);
      await loadAll();
      toast.info(`Mapel "${nama}" dihapus/diarsipkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus mapel.');
    }
  };

  const handleRestoreMapel = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/mapel/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({aktif: true}),
      });
      await loadAll();
      toast.success(`Mapel "${nama}" berhasil dipulihkan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulihkan mapel.');
    }
  };

  // Profile CRUD handlers
  const handleCreateProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    try {
      await apiFetch('/api/admin/profiles', {
        method: 'POST',
        body: JSON.stringify({
          nama: newGuruNama.trim(),
          nomor_wa: newGuruWa.trim(),
          pin: newGuruPin.trim(),
          role: newGuruRole,
          kelas_wali: newGuruWali || null,
        }),
      });
      setNewGuruNama('');
      setNewGuruWa('');
      setNewGuruPin('');
      setNewGuruWali('');
      await loadAll();
      toast.success('Akun pengguna berhasil dibuat.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat akun.');
    }
  };

  const handleSaveEditProfile = async (id: string) => {
    if (readOnly || !editProfileNama.trim()) return;
    try {
      await apiFetch(`/api/admin/profiles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nama: editProfileNama.trim(),
          role: editProfileRole,
          kelas_wali: editProfileWali || null,
          nomor_wa: editProfileWa.trim(),
        }),
      });
      setEditingProfileId(null);
      await loadAll();
      toast.success('Data akun berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    }
  };

  const handleUnlockProfile = async (id: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/profiles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({unlock: true}),
      });
      await loadAll();
      toast.success('Kunci akun berhasil dibuka.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuka kunci.');
    }
  };

  const handleResetPin = async (id: string) => {
    if (readOnly) return;
    if (!/^\d{4}$/.test(resetPinValue)) {
      toast.error('PIN baru harus 4 digit angka.');
      return;
    }
    try {
      await apiFetch(`/api/admin/profiles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({reset_pin: resetPinValue}),
      });
      setResetPinTarget(null);
      setResetPinValue('');
      await loadAll();
      toast.success('PIN berhasil direset dan akun aktif kembali.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mereset PIN.');
    }
  };

  const handleToggleActiveProfile = async (p: ProfilePublic) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/profiles/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({aktif: !p.aktif}),
      });
      await loadAll();
      toast.success(`Akun ${p.nama} ${p.aktif ? 'dinonaktifkan' : 'diaktifkan'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    }
  };

  const handleDeleteProfile = async (id: string, nama: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/profiles/${id}`, {method: 'DELETE'});
      setConfirmDeleteProfileId(null);
      await loadAll();
      toast.success(`Akun ${nama} berhasil dihapus.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    }
  };

  // Mapping CRUD handlers
  const handleAddMapping = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !mapGuruId || !mapKelas || !mapMapelId) return;
    try {
      await apiFetch('/api/admin/mappings', {
        method: 'POST',
        body: JSON.stringify({guru_id: mapGuruId, kelas: mapKelas, mapel_id: mapMapelId}),
      });
      await loadAll();
      toast.success('Pemetaan guru berhasil ditambahkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah pemetaan.');
    }
  };

  const handleSaveEditMapping = async (id: string) => {
    if (readOnly || !editMapGuruId || !editMapKelas || !editMapMapelId) return;
    try {
      await apiFetch(`/api/admin/mappings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          guru_id: editMapGuruId,
          kelas: editMapKelas,
          mapel_id: editMapMapelId,
        }),
      });
      setEditingMapId(null);
      await loadAll();
      toast.success('Pemetaan guru berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah pemetaan.');
    }
  };

  const handleDeleteMapping = async (id: string) => {
    if (readOnly) return;
    try {
      await apiFetch(`/api/admin/mappings/${id}`, {method: 'DELETE'});
      setConfirmDeleteMapId(null);
      await loadAll();
      toast.info('Pemetaan dihapus.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus pemetaan.');
    }
  };

  const roleDisplay = (role: UserRole) =>
    role === 'admin' ? 'Admin' : role === 'panitia' ? 'Panitia' : 'Guru';

  const derivedExamPreview = getExamShortCode(judulSumatif);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Control Banner: Buka/Tutup Input & Saklar Menu Rapor */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="text-[11px] sm:text-xs font-medium text-teal-700">
            {readOnly ? 'Mode Panitia (Hanya Baca)' : 'Panel Pengelola Kurikulum'}
          </div>
          <h1 className="mt-0.5 font-display text-base sm:text-2xl font-bold text-slate-900">
            Administrasi {pengaturan.nama_app || 'Nilai Sumatif'}
          </h1>
          <p className="mt-1 text-[11px] sm:text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              {pengaturan.input_dibuka
                ? 'Input Guru: DIBUKA (guru isi RT & RPH)'
                : 'Input Guru: DITUTUP (mode wali kelas)'}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              {pengaturan.menu_rapor_aktif
                ? 'Menu Rapor: AKTIF'
                : 'Menu Rapor: NONAKTIF (fokus input nilai)'}
            </span>
          </p>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleMenuRapor}
              className={`inline-flex items-center justify-center gap-2 min-h-[42px] sm:min-h-[46px] px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                pengaturan.menu_rapor_aktif
                  ? 'border-teal-700 bg-teal-50 text-teal-900 hover:bg-teal-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {pengaturan.menu_rapor_aktif ? (
                <>
                  <EyeOff className="w-4 h-4" />
                  <span>Nonaktifkan Menu Rapor</span>
                </>
              ) : (
                <>
                  <Award className="w-4 h-4 text-teal-700" />
                  <span>Aktifkan Menu Rapor</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleInput}
              className={`inline-flex items-center justify-center gap-2 min-h-[42px] sm:min-h-[46px] px-4 sm:px-5 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                pengaturan.input_dibuka
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {pengaturan.input_dibuka ? (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Tutup Input Nilai</span>
                </>
              ) : (
                <>
                  <LockOpen className="w-4 h-4" />
                  <span>Buka Input Nilai</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {readOnly && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] sm:text-xs text-amber-900">
          Anda masuk sebagai <strong>Panitia (Hanya Baca)</strong>. Seluruh data dapat dipantau, namun penambahan, penyuntingan, impor, dan pengiriman WA hanya dapat dilakukan oleh Admin.
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
        {(
          [
            {id: 'siswa', label: `Data Siswa (${activeSiswaCount})`},
            {id: 'kelas_mapel', label: 'Kelas & Mapel'},
            {id: 'akun', label: 'Akun Guru'},
            {id: 'pemetaan', label: 'Pemetaan Guru'},
            {id: 'waha', label: 'WhatsApp WAHA'},
            {id: 'profil', label: 'Profil Sekolah'},
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'siswa' && (
        <div className="space-y-4">
          {!readOnly && (
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              {(
                [
                  {id: 'manual', label: 'Input Manual'},
                  {id: 'impor_nilai', label: `Impor Siswa & ${examCode}`},
                  {id: 'impor_identitas', label: 'Impor Identitas Rapor'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSiswaMode(m.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    siswaMode === m.id
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {!readOnly && siswaMode === 'impor_nilai' ? (
            <AdminImportPanel
              pengaturan={pengaturan}
              readOnly={readOnly}
              fixedKind="siswa_sas"
              existingSiswa={siswaList}
              onImported={() => void loadAll()}
            />
          ) : !readOnly && siswaMode === 'impor_identitas' ? (
            <AdminImportPanel
              pengaturan={pengaturan}
              readOnly={readOnly}
              fixedKind="identitas_siswa"
              existingSiswa={siswaList}
              onImported={() => void loadAll()}
            />
          ) : (
            <>
              {!readOnly && (
                <form
                  onSubmit={handleAddSiswa}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-2.5"
                >
                  <input
                    type="text"
                    required
                    value={newSiswaNama}
                    onChange={(e) => setNewSiswaNama(e.target.value)}
                    placeholder="Nama lengkap siswa baru..."
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                  />
                  <input
                    type="text"
                    value={newSiswaNisn}
                    onChange={(e) => setNewSiswaNisn(e.target.value.replace(/\s+/g, ''))}
                    placeholder="NISN (opsional)"
                    className="sm:w-40 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-mono"
                  />
                  <select
                    required
                    value={newSiswaKelas}
                    onChange={(e) => setNewSiswaKelas(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                  >
                    {activeKelasList.map((k) => (
                      <option key={k.id} value={k.nama}>
                        Kelas {k.nama}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Siswa</span>
                  </button>
                </form>
              )}

              {identitasMigrationRequired && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[11px] sm:text-xs text-amber-900">
                  Kolom identitas rapor di tabel <code className="font-mono">smf_siswa</code> belum aktif di database. Jalankan pembaruan <code className="font-mono">supabase/migrations/20261208_rapor_fase1_fase3.sql</code> di Supabase SQL Editor agar tombol Identitas dan Impor Identitas Rapor dapat menyimpan data.
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={siswaSearch}
                      onChange={(e) => setSiswaSearch(e.target.value)}
                      placeholder="Cari nama atau NISN siswa..."
                      className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                    />
                  </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={siswaFilterKelas}
                  onChange={(e) => setSiswaFilterKelas(e.target.value)}
                  aria-label="Filter kelas siswa"
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-medium"
                >
                  <option value="">
                    Semua Kelas ({showArchivedSiswa ? siswaList.length : activeSiswaCount})
                  </option>
                  {(showArchivedSiswa ? kelasList : activeKelasList).map((k) => (
                    <option key={k.id} value={k.nama}>
                      Kelas {k.nama}
                    </option>
                  ))}
                </select>
                {(archivedSiswaCount > 0 || showArchivedSiswa) && (
                  <button
                    type="button"
                    onClick={() => setShowArchivedSiswa((v) => !v)}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      showArchivedSiswa
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {showArchivedSiswa
                      ? `Sembunyikan Arsip (${archivedSiswaCount})`
                      : `Tampilkan Arsip (${archivedSiswaCount})`}
                  </button>
                )}
                <span className="text-[11px] sm:text-xs font-mono text-slate-500 tabular-nums">
                  {filteredSiswa.length} siswa
                </span>
              </div>
            </div>

            {filteredSiswa.length === 0 ? (
              <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                Belum ada data siswa yang cocok.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredSiswa.map((s, idx) => {
                  const isEditing = editingSiswaId === s.id;
                  const isArchived = !s.aktif;
                  const hasIdentity = Boolean(s.nis || s.nisn || s.nama_ayah || s.nama_ibu);
                  return (
                    <div
                      key={s.id}
                      className={`px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm ${
                        isArchived ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editSiswaNama}
                            onChange={(e) => setEditSiswaNama(e.target.value)}
                            className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                          />
                          <select
                            value={editSiswaKelas}
                            onChange={(e) => setEditSiswaKelas(e.target.value)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                          >
                            {activeKelasList.map((k) => (
                              <option key={k.id} value={k.nama}>
                                {k.nama}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleSaveEditSiswa(s.id)}
                            className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Simpan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSiswaId(null)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums w-6">
                              {idx + 1}.
                            </span>
                            <span
                              className={`font-semibold truncate ${
                                isArchived ? 'text-slate-500 line-through' : 'text-slate-900'
                              }`}
                            >
                              {s.nama}
                            </span>
                            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {s.kelas}
                            </span>
                            {(s.nis || s.nisn) && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                                {s.nisn ? `NISN ${s.nisn}` : `NIS ${s.nis}`}
                              </span>
                            )}
                            {isArchived && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                Arsip
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {!isArchived && (
                              <button
                                type="button"
                                onClick={() => openIdentitasModal(s)}
                                className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                                  hasIdentity
                                    ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>{readOnly ? 'Lihat Identitas' : 'Identitas'}</span>
                              </button>
                            )}
                            {!readOnly && (
                              <>
                                {isArchived ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRestoreSiswa(s.id, s.nama)}
                                    className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Pulihkan</span>
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmDeleteSiswaId(null);
                                        setEditingSiswaId(s.id);
                                        setEditSiswaNama(s.nama);
                                        setEditSiswaKelas(s.kelas);
                                      }}
                                      className="min-h-[34px] min-w-[34px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                      aria-label={`Edit siswa ${s.nama}`}
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    {confirmDeleteSiswaId === s.id ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteSiswa(s.id, s.nama)}
                                          className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                                        >
                                          Ya, Hapus
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteSiswaId(null)}
                                          className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                                        >
                                          Batal
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSiswaId(s.id)}
                                        className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                        aria-label={`Hapus siswa ${s.nama}`}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      )}

      {tab === 'waha' && <AdminWahaPanel pengaturan={pengaturan} readOnly={readOnly} />}

      {tab === 'profil' && (
        <form
          onSubmit={handleSaveProfil}
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 max-w-3xl"
        >
          <div className="flex items-start gap-2.5">
            <Building2 className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                Profil Sekolah, Nama Aplikasi & Logo Tab
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Perubahan langsung tampil pada bilah aplikasi, nama kolom nilai ujian, halaman login, dan ikon tab browser.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                Nama Aplikasi
              </label>
              <input
                type="text"
                required
                disabled={readOnly}
                value={namaApp}
                onChange={(e) => setNamaApp(e.target.value)}
                placeholder="Mis. Nilai Sumatif"
                className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                Nama Sekolah
              </label>
              <input
                type="text"
                required
                disabled={readOnly}
                value={namaSekolah}
                onChange={(e) => setNamaSekolah(e.target.value)}
                placeholder="SMP Darul Lughah Wal Karomah"
                className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700">
                  Judul Periode / Jenis Ujian
                </label>
                <span className="text-[11px] font-mono text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5">
                  Kolom Nilai: <strong>{derivedExamPreview}</strong>
                </span>
              </div>
              <input
                type="text"
                required
                disabled={readOnly}
                value={judulSumatif}
                onChange={(e) => setJudulSumatif(e.target.value)}
                placeholder="Asesmen Sumatif Akhir Semester 2026/2027"
                className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
              />
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500">Pilih cepat:</span>
                  {[
                    'Asesmen Sumatif Akhir Semester',
                    'Asesmen Sumatif Akhir Tahun',
                    'Asesmen Sumatif Tengah Semester',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setJudulSumatif(preset)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
                    >
                      {getExamShortCode(preset)} — {preset}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Pratinjau logo"
                      className="w-10 h-10 object-contain"
                    />
                  ) : (
                    <BookOpenCheck className="w-6 h-6 text-teal-700" />
                  )}
                </div>
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-900">
                    Logo Aplikasi & Favicon Tab
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Unggah logo sekolah (PNG/JPG/WebP) atau masukkan tautan gambar.
                  </div>
                </div>
              </div>

              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-teal-700" />
                    <span>Unggah Logo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadLogo(e)}
                      className="hidden"
                    />
                  </label>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl('')}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs text-slate-600 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Default</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {!readOnly && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Atau tempel URL logo (opsional)
                </label>
                <input
                  type="text"
                  value={logoUrl.startsWith('data:image/') ? '' : logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder={
                    logoUrl.startsWith('data:image/')
                      ? 'Logo gambar terunggah siap disimpan (klik Reset untuk ganti URL)'
                      : 'https://contoh.sch.id/logo.png'
                  }
                  disabled={logoUrl.startsWith('data:image/')}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-3.5">
            <div>
              <h3 className="font-display text-xs sm:text-base font-bold text-slate-900">
                Pengaturan Cetak Rapor (A4)
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Digunakan untuk kop halaman nilai serta kolom tanda tangan Kepala Sekolah dan Wali Kelas.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Semester
                </label>
                <select
                  disabled={readOnly}
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Tahun Ajaran
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={tahunAjaran}
                  onChange={(e) => setTahunAjaran(e.target.value)}
                  placeholder="2026/2027"
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Kota Tanda Tangan
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={kotaTtd}
                  onChange={(e) => setKotaTtd(e.target.value)}
                  placeholder="Kraksaan"
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Rapor
                </label>
                <input
                  type="date"
                  disabled={readOnly}
                  value={toDateInputValue(tanggalRapor)}
                  onChange={(e) => setTanggalRapor(e.target.value)}
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
                {tanggalRapor && (
                  <p className="mt-1 text-[10px] text-slate-500">
                    Tampilan rapor: {formatTanggalIndo(tanggalRapor)}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Nama Kepala Sekolah
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={namaKepsek}
                  onChange={(e) => setNamaKepsek(e.target.value)}
                  placeholder="SUCI MULYANA, S.Pd., M.M."
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  NIP Kepala Sekolah (opsional)
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={nipKepsek}
                  onChange={(e) => setNipKepsek(e.target.value)}
                  placeholder="-"
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  NPSN (opsional)
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={npsn}
                  onChange={(e) => setNpsn(e.target.value)}
                  placeholder="205xxxxx"
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-700 mb-1">
                  Alamat Sekolah (opsional)
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={alamatSekolah}
                  onChange={(e) => setAlamatSekolah(e.target.value)}
                  placeholder="Kraksaan, Probolinggo"
                  className="w-full min-h-[40px] sm:min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:bg-slate-100"
                />
              </div>
            </div>
          </div>

          {!readOnly && (
            <button
              type="submit"
              disabled={savingProfil}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingProfil ? 'Menyimpan...' : 'Simpan Profil Sekolah'}</span>
            </button>
          )}
        </form>
      )}

      {tab === 'kelas_mapel' && (
        <div className="space-y-4">
          {!readOnly && (
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              {(
                [
                  {id: 'manual', label: 'Kelola Manual'},
                  {id: 'impor', label: 'Impor Daftar Mapel (TSV)'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setKelasMapelMode(m.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    kelasMapelMode === m.id
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {!readOnly && kelasMapelMode === 'impor' ? (
            <AdminImportPanel
              pengaturan={pengaturan}
              readOnly={readOnly}
              fixedKind="mapel"
              onImported={() => void loadAll()}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
              {/* Dynamic Kelas */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Daftar Kelas Dinamis
              </h2>
              {!readOnly && (activeKelasList.length === 0 || activeMapelList.length === 0) && (
                <button
                  type="button"
                  onClick={handleSeedDefaults}
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  Muat Default 7A–9B
                </button>
              )}
            </div>

            {!readOnly && (
              <form onSubmit={handleAddKelas} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={newKelasNama}
                  onChange={(e) => setNewKelasNama(e.target.value)}
                  placeholder="Nama kelas (mis. 7C)"
                  className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="number"
                  value={newKelasUrutan}
                  onChange={(e) => setNewKelasUrutan(e.target.value)}
                  placeholder="Urut"
                  className="w-14 min-h-[40px] px-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-center font-mono"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {activeKelasList.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">Belum ada kelas aktif.</div>
              ) : (
                activeKelasList.map((k) => {
                  const isEditing = editingKelasId === k.id;
                  return (
                    <div
                      key={k.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={editKelasNama}
                            onChange={(e) => setEditKelasNama(e.target.value)}
                            className="flex-1 min-w-[90px] min-h-[34px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                          />
                          <input
                            type="number"
                            value={editKelasUrutan}
                            onChange={(e) => setEditKelasUrutan(e.target.value)}
                            className="w-14 min-h-[34px] px-2 rounded-lg border border-slate-300 text-xs font-mono text-center"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveEditKelas(k.id)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingKelasId(null)}
                            className="min-h-[34px] px-2 text-xs text-slate-500 cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <>
                          <div>
                            <span className="font-semibold text-slate-900">{k.nama}</span>
                            <span className="ml-2 text-[11px] text-slate-400 font-mono">
                              urutan #{k.urutan}
                            </span>
                          </div>
                          {!readOnly && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteKelasId(null);
                                  setEditingKelasId(k.id);
                                  setEditKelasNama(k.nama);
                                  setEditKelasUrutan(String(k.urutan));
                                }}
                                className="min-h-[34px] min-w-[34px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                aria-label={`Edit kelas ${k.nama}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {confirmDeleteKelasId === k.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteKelas(k.id, k.nama)}
                                    className="min-h-[32px] px-2 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer"
                                  >
                                    Ya, Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKelasId(null)}
                                    className="min-h-[32px] px-2 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKelasId(k.id)}
                                  className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                  aria-label={`Hapus kelas ${k.nama}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {archivedKelasList.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
                <div className="text-[11px] font-semibold text-amber-900">
                  Arsip Kelas ({archivedKelasList.length})
                </div>
                <div className="space-y-1.5">
                  {archivedKelasList.map((k) => (
                    <div
                      key={k.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 bg-white/80 px-2.5 py-1.5 rounded-lg border border-amber-100"
                    >
                      <span className="font-medium line-through text-slate-500">{k.nama}</span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreKelas(k.id, k.nama)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:text-teal-900 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Pulihkan</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Mapel & KKM */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
              Mata Pelajaran & KKM Dinamis
            </h2>

            {!readOnly && (
              <form onSubmit={handleAddMapel} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={newMapelNama}
                  onChange={(e) => setNewMapelNama(e.target.value)}
                  placeholder="Nama mata pelajaran"
                  className="sm:col-span-5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newMapelKkm}
                  onChange={(e) => setNewMapelKkm(e.target.value)}
                  placeholder="KKM"
                  className="sm:col-span-2 min-h-[40px] px-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-center font-mono"
                />
                <label className="sm:col-span-3 flex items-center gap-2 px-3 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newMapelHanyaSas}
                    onChange={(e) => setNewMapelHanyaSas(e.target.checked)}
                    className="accent-teal-700"
                  />
                  <span>Hanya {examCode}</span>
                </label>
                <button
                  type="submit"
                  className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  Tambah
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {activeMapelList.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">Belum ada mapel aktif.</div>
              ) : (
                activeMapelList.map((m) => {
                  const isEditing = editingMapelId === m.id;
                  return (
                    <div
                      key={m.id}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm"
                    >
                      {isEditing ? (
                        <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={editMapelNama}
                            onChange={(e) => setEditMapelNama(e.target.value)}
                            className="sm:col-span-4 min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                          />
                          <input
                            type="number"
                            value={editMapelUrutan}
                            onChange={(e) => setEditMapelUrutan(e.target.value)}
                            title="Urutan"
                            className="sm:col-span-2 min-h-[36px] px-2 rounded-lg border border-slate-300 text-xs font-mono text-center"
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editMapelKkm}
                            onChange={(e) => setEditMapelKkm(e.target.value)}
                            title="KKM"
                            className="sm:col-span-2 min-h-[36px] px-2 rounded-lg border border-slate-300 text-xs font-mono text-center"
                          />
                          <label className="sm:col-span-2 flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editMapelHanyaSas}
                              onChange={(e) => setEditMapelHanyaSas(e.target.checked)}
                              className="accent-teal-700"
                            />
                            <span>Hanya {examCode}</span>
                          </label>
                          <div className="sm:col-span-2 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveEditMapel(m.id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMapelId(null)}
                              className="min-h-[34px] min-w-[30px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
                              aria-label="Batal"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">
                              {m.nama}
                              <span className="ml-2 text-[11px] font-mono text-slate-400 font-normal">
                                #{m.urutan}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => void handleToggleHanyaSas(m)}
                              className="text-[11px] text-slate-500 hover:text-teal-700 mt-0.5 disabled:hover:text-slate-500 cursor-pointer"
                            >
                              {m.hanya_sas
                                ? `Mode: Hanya ${examCode}`
                                : `Mode: ${examCode} + RT + RPH`}
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-500">KKM</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              disabled={readOnly}
                              defaultValue={m.kkm}
                              onBlur={(e) => void handleUpdateKkm(m.id, Number(e.target.value))}
                              className="w-14 min-h-[36px] px-2 rounded-lg border border-slate-300 text-center font-mono font-semibold text-xs sm:text-sm tabular-nums disabled:bg-slate-100"
                            />
                            {!readOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteMapelId(null);
                                    setEditingMapelId(m.id);
                                    setEditMapelNama(m.nama);
                                    setEditMapelUrutan(String(m.urutan));
                                    setEditMapelKkm(String(m.kkm));
                                    setEditMapelHanyaSas(m.hanya_sas);
                                  }}
                                  className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                  aria-label={`Edit mapel ${m.nama}`}
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                {confirmDeleteMapelId === m.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteMapel(m.id, m.nama)}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer"
                                    >
                                      Ya, Hapus
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMapelId(null)}
                                      className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMapelId(m.id)}
                                    className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                    aria-label={`Hapus mapel ${m.nama}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {archivedMapelList.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
                <div className="text-[11px] font-semibold text-amber-900">
                  Arsip Mata Pelajaran ({archivedMapelList.length})
                </div>
                <div className="space-y-1.5">
                  {archivedMapelList.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 bg-white/80 px-2.5 py-1.5 rounded-lg border border-amber-100"
                    >
                      <span className="font-medium line-through text-slate-500">
                        {m.nama} (KKM {m.kkm})
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreMapel(m.id, m.nama)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:text-teal-900 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Pulihkan</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
          )}
        </div>
      )}

      {tab === 'akun' && (
        <div className="space-y-4">
          {!readOnly && (
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              {(
                [
                  {id: 'manual', label: 'Kelola Manual'},
                  {id: 'impor', label: 'Impor Daftar Guru (TSV)'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAkunMode(m.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    akunMode === m.id
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {!readOnly && akunMode === 'impor' ? (
            <AdminImportPanel
              pengaturan={pengaturan}
              readOnly={readOnly}
              fixedKind="guru"
              onImported={() => void loadAll()}
            />
          ) : (
            <>
              {!readOnly && (
                <form
                  onSubmit={handleCreateProfile}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
                >
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-teal-700" />
                Tambah Akun Guru / Panitia / Admin
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <input
                  type="text"
                  required
                  value={newGuruNama}
                  onChange={(e) => setNewGuruNama(e.target.value)}
                  placeholder="Nama lengkap"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="tel"
                  value={newGuruWa}
                  onChange={(e) => setNewGuruWa(e.target.value)}
                  placeholder="No. WA (08...)"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-mono"
                />
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={newGuruPin}
                  onChange={(e) => setNewGuruPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="PIN 4 digit"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-mono"
                />
                <select
                  value={newGuruRole}
                  onChange={(e) => setNewGuruRole(e.target.value as UserRole)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                >
                  <option value="guru">Peran: Guru</option>
                  <option value="panitia">Peran: Panitia (Hanya Baca)</option>
                  <option value="admin">Peran: Admin</option>
                </select>
                <select
                  value={newGuruWali}
                  onChange={(e) => setNewGuruWali(e.target.value)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                >
                  <option value="">Bukan Wali Kelas</option>
                  {activeKelasList.map((k) => (
                    <option key={k.id} value={k.nama}>
                      Wali Kelas {k.nama}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
              >
                Simpan Akun Baru
              </button>
            </form>
          )}

          {/* Profiles List */}
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
            {profiles.map((p) => {
              const isEditing = editingProfileId === p.id;
              return (
                <div key={p.id} className="p-3.5 sm:p-4 space-y-2.5">
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={editProfileNama}
                        onChange={(e) => setEditProfileNama(e.target.value)}
                        placeholder="Nama"
                        className="sm:col-span-4 min-h-[38px] px-3 rounded-lg border border-teal-600 text-xs sm:text-sm"
                      />
                      <select
                        value={editProfileRole}
                        onChange={(e) => setEditProfileRole(e.target.value as UserRole)}
                        className="sm:col-span-2 min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                      >
                        <option value="guru">Guru</option>
                        <option value="panitia">Panitia</option>
                        <option value="admin">Admin</option>
                      </select>
                      <select
                        value={editProfileWali}
                        onChange={(e) => setEditProfileWali(e.target.value)}
                        className="sm:col-span-2 min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                      >
                        <option value="">Bukan Wali</option>
                        {activeKelasList.map((k) => (
                          <option key={k.id} value={k.nama}>
                            Wali {k.nama}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        value={editProfileWa}
                        onChange={(e) => setEditProfileWa(e.target.value)}
                        placeholder="No. WA"
                        className="sm:col-span-2 min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                      />
                      <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveEditProfile(p.id)}
                          className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProfileId(null)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="font-semibold text-xs sm:text-sm text-slate-900">
                          {p.nama}
                          {!p.aktif && (
                            <span className="ml-2 text-xs text-slate-400">(Nonaktif)</span>
                          )}
                        </div>
                        <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>{roleDisplay(p.role)}</span>
                          {p.kelas_wali && (
                            <>
                              <span>·</span>
                              <span>Wali {p.kelas_wali}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="font-mono">{p.nomor_wa || 'Tanpa WA'}</span>
                          {p.terkunci && (
                            <>
                              <span>·</span>
                              <span className="text-red-700 font-semibold">
                                Terkunci (salah PIN {p.gagal_login}x)
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {!readOnly && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {p.terkunci && (
                            <button
                              type="button"
                              onClick={() => void handleUnlockProfile(p.id)}
                              className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Buka Kunci</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditingProfileId(p.id);
                              setEditProfileNama(p.nama);
                              setEditProfileRole(p.role);
                              setEditProfileWali(p.kelas_wali || '');
                              setEditProfileWa(p.nomor_wa || '');
                            }}
                            className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          {resetPinTarget === p.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                maxLength={4}
                                value={resetPinValue}
                                onChange={(e) =>
                                  setResetPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))
                                }
                                placeholder="PIN baru"
                                className="w-20 min-h-[36px] px-2 rounded-lg border border-slate-300 font-mono text-xs text-center"
                              />
                              <button
                                type="button"
                                onClick={() => void handleResetPin(p.id)}
                                className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPinTarget(null);
                                  setResetPinValue('');
                                }}
                                className="min-h-[36px] px-2 text-xs text-slate-500 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setResetPinTarget(p.id);
                                setResetPinValue('');
                              }}
                              className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Reset PIN</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleToggleActiveProfile(p)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            {p.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>

                          {p.id !== currentUserId &&
                            (confirmDeleteProfileId === p.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteProfile(p.id, p.nama)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                                >
                                  Ya, Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProfileId(null)}
                                  className="min-h-[36px] px-2 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProfileId(p.id)}
                                className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 text-slate-400 hover:text-red-700 hover:border-red-200 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                aria-label={`Hapus akun ${p.nama}`}
                                title={`Hapus akun ${p.nama}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
            </>
          )}
        </div>
      )}

      {tab === 'pemetaan' && (
        <div className="space-y-4">
          {!readOnly && (
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              {(
                [
                  {id: 'manual', label: 'Kelola Manual'},
                  {id: 'impor', label: 'Impor Pemetaan (TSV)'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPemetaanMode(m.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    pemetaanMode === m.id
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {!readOnly && pemetaanMode === 'impor' ? (
            <AdminImportPanel
              pengaturan={pengaturan}
              readOnly={readOnly}
              fixedKind="pemetaan"
              onImported={() => void loadAll()}
            />
          ) : (
            <>
              {!readOnly && (
                <form
                  onSubmit={handleAddMapping}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-4 gap-2.5"
                >
              <select
                value={mapGuruId}
                onChange={(e) => setMapGuruId(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
              >
                {profiles
                  .filter((p) => p.aktif && p.role !== 'panitia')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama}
                    </option>
                  ))}
              </select>
              <select
                value={mapKelas}
                onChange={(e) => setMapKelas(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
              >
                {activeKelasList.map((k) => (
                  <option key={k.id} value={k.nama}>
                    Kelas {k.nama}
                  </option>
                ))}
              </select>
              <select
                value={mapMapelId}
                onChange={(e) => setMapMapelId(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
              >
                {activeMapelList
                  .filter((m) => !m.hanya_sas)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nama}
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
              >
                Tambah Pemetaan
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={mappingSearch}
                  onChange={(e) => setMappingSearch(e.target.value)}
                  placeholder="Cari nama guru atau mapel..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>
              <div className="flex items-center gap-2.5">
                <select
                  value={mappingFilterKelas}
                  onChange={(e) => setMappingFilterKelas(e.target.value)}
                  aria-label="Filter kelas pemetaan"
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-medium"
                >
                  <option value="">Semua Kelas ({mappings.length})</option>
                  {activeKelasList.map((k) => (
                    <option key={k.id} value={k.nama}>
                      Kelas {k.nama}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] sm:text-xs font-mono text-slate-500 tabular-nums">
                  {filteredMappings.length} pemetaan
                </span>
              </div>
            </div>

            {filteredMappings.length === 0 ? (
              <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                {mappings.length === 0
                  ? 'Belum ada pemetaan guru, kelas, dan mapel.'
                  : 'Tidak ada pemetaan yang cocok dengan filter.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredMappings.map((m) => {
                  const isEditing = editingMapId === m.id;
                  return (
                    <div
                      key={m.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      {isEditing ? (
                        <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <select
                            value={editMapGuruId}
                            onChange={(e) => setEditMapGuruId(e.target.value)}
                            className="sm:col-span-4 min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm bg-white"
                          >
                            {profiles
                              .filter((p) => p.aktif && p.role !== 'panitia')
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nama}
                                </option>
                              ))}
                          </select>
                          <select
                            value={editMapKelas}
                            onChange={(e) => setEditMapKelas(e.target.value)}
                            className="sm:col-span-3 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                          >
                            {activeKelasList.map((k) => (
                              <option key={k.id} value={k.nama}>
                                Kelas {k.nama}
                              </option>
                            ))}
                          </select>
                          <select
                            value={editMapMapelId}
                            onChange={(e) => setEditMapMapelId(e.target.value)}
                            className="sm:col-span-3 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                          >
                            {activeMapelList
                              .filter((mp) => !mp.hanya_sas)
                              .map((mp) => (
                                <option key={mp.id} value={mp.id}>
                                  {mp.nama}
                                </option>
                              ))}
                          </select>
                          <div className="sm:col-span-2 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveEditMapping(m.id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMapId(null)}
                              className="min-h-[34px] px-2 text-xs text-slate-500 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <span className="font-semibold text-slate-900">{m.guru_nama}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-700">Kelas {m.kelas}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-teal-800 font-medium">{m.mapel_nama}</span>
                          </div>
                          {!readOnly && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteMapId(null);
                                  setEditingMapId(m.id);
                                  setEditMapGuruId(m.guru_id);
                                  setEditMapKelas(m.kelas);
                                  setEditMapMapelId(m.mapel_id);
                                }}
                                className="min-h-[34px] min-w-[34px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                aria-label="Edit pemetaan"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {confirmDeleteMapId === m.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMapping(m.id)}
                                    className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer"
                                  >
                                    Ya, Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMapId(null)}
                                    className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMapId(m.id)}
                                  className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                  aria-label="Hapus pemetaan"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      )}

      {/* Modal Identitas Rapor Siswa (Halaman 1) */}
      {identitasModalSiswa && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setIdentitasModalSiswa(null)}
        >
          <form
            onSubmit={handleSaveIdentitasSiswa}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-4 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-teal-700">
                  Identitas Rapor Halaman 1 · Kelas {identitasModalSiswa.kelas}
                </div>
                <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                  {identitasModalSiswa.nama}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIdentitasModalSiswa(null)}
                aria-label="Tutup modal identitas siswa"
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
              {(
                [
                  {key: 'nis', label: 'NIS', placeholder: '26001', type: 'text'},
                  {key: 'nisn', label: 'NISN', placeholder: '0123456789', type: 'text'},
                  {key: 'jenis_kelamin', label: 'Jenis Kelamin', placeholder: 'Laki-laki / Perempuan', type: 'text'},
                  {key: 'tempat_lahir', label: 'Tempat Lahir', placeholder: 'Probolinggo', type: 'text'},
                  {key: 'tanggal_lahir', label: 'Tanggal Lahir', placeholder: '', type: 'date'},
                  {key: 'agama', label: 'Agama', placeholder: 'Islam', type: 'text'},
                  {key: 'status_keluarga', label: 'Status Dalam Keluarga', placeholder: 'Anak Kandung', type: 'text'},
                  {key: 'anak_ke', label: 'Anak Ke', placeholder: '1', type: 'text'},
                  {key: 'sekolah_asal', label: 'Sekolah Asal', placeholder: 'SDN / MI ...', type: 'text'},
                  {key: 'diterima_kelas', label: 'Diterima Di Kelas', placeholder: 'VII A', type: 'text'},
                  {key: 'diterima_tanggal', label: 'Diterima Pada Tanggal', placeholder: '', type: 'date'},
                  {key: 'nama_ayah', label: 'Nama Ayah', placeholder: 'Nama ayah', type: 'text'},
                  {key: 'nama_ibu', label: 'Nama Ibu', placeholder: 'Nama ibu', type: 'text'},
                  {key: 'pekerjaan_ayah', label: 'Pekerjaan Ayah', placeholder: 'Wiraswasta', type: 'text'},
                  {key: 'pekerjaan_ibu', label: 'Pekerjaan Ibu', placeholder: 'Ibu Rumah Tangga', type: 'text'},
                ] as const
              ).map((field) => {
                const isDate = field.type === 'date';
                const rawVal = identitasForm[field.key];
                return (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {field.label}
                    </label>
                    <input
                      type={field.type}
                      disabled={readOnly}
                      value={isDate ? toDateInputValue(rawVal) : rawVal}
                      onChange={(e) =>
                        setIdentitasForm((prev) => ({...prev, [field.key]: e.target.value}))
                      }
                      placeholder={field.placeholder}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100"
                    />
                    {isDate && rawVal && (
                      <p className="mt-1 text-[10px] text-slate-500">
                        Tampilan rapor: {formatTanggalIndo(rawVal)}
                      </p>
                    )}
                  </div>
                );
              })}
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Alamat Peserta Didik
                </label>
                <input
                  type="text"
                  disabled={readOnly}
                  value={identitasForm.alamat}
                  onChange={(e) => setIdentitasForm((prev) => ({...prev, alamat: e.target.value}))}
                  placeholder="Alamat lengkap siswa..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIdentitasModalSiswa(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
              {!readOnly && (
                <button
                  type="submit"
                  disabled={savingIdentitas}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingIdentitas ? 'Menyimpan...' : 'Simpan Identitas'}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
