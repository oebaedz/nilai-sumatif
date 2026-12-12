import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BookOpenCheck,
  Building2,
  CalendarClock,
  Check,
  Clock,
  EyeOff,
  FileText,
  GripVertical,
  ImagePlus,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import {apiFetch, apiFetchCached, getApiCache} from '../lib/api';
import {formatTanggalIndo, toDateInputValue} from '../lib/dateFormat';
import {
  getMapelDeadlineStatus,
  normalizeDateInput,
  normalizeDeadlineInput,
  suggestDeadlineFromExamDate,
} from '../lib/deadline';
import {getExamShortCode} from '../lib/examLabel';
import {
  ACCESS_GROUPS,
  DEFAULT_ROLE_ACCESS,
  PERMISSION_GROUPS,
  countActiveOverrides,
  hasPermission,
  normalizeAccountOverride,
  normalizeRoleAccessMatrix,
  resolveAccessGroup,
} from '../lib/permissions';
import type {
  AccessGroupKey,
  AccountPermissionOverride,
  GuruMapelMapping,
  KelasItem,
  MapelItem,
  PengaturanData,
  PermissionKey,
  ProfilePublic,
  RoleAccessMatrix,
  SessionUser,
  SiswaIdentitas,
  UserRole,
} from '../types';
import {AdminImportPanel} from './AdminImportPanel';
import {AdminProgramPanel} from './AdminProgramPanel';
import {AdminWahaPanel} from './AdminWahaPanel';
import {useToast} from './ToastProvider';

interface Props {
  user?: SessionUser;
  pengaturan: PengaturanData;
  currentUserId?: string;
  readOnly?: boolean;
  onPengaturanChanged: (next: PengaturanData) => void;
}

type AdminSubTab =
  | 'siswa'
  | 'kelas_mapel'
  | 'program'
  | 'akun'
  | 'pemetaan'
  | 'waha'
  | 'akses'
  | 'profil';
type AdminGroupTab = 'akademik' | 'program' | 'guru' | 'pengaturan';

function getAdminGroupForTab(subTab: AdminSubTab): AdminGroupTab {
  if (subTab === 'siswa' || subTab === 'kelas_mapel') return 'akademik';
  if (subTab === 'program') return 'program';
  if (subTab === 'akun' || subTab === 'pemetaan') return 'guru';
  return 'pengaturan';
}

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
  user,
  pengaturan,
  currentUserId,
  readOnly = false,
  onPengaturanChanged,
}: Props) {
  const toast = useToast();
  const isFullAdmin = !readOnly;
  const isBroadViewer = isFullAdmin || user?.role === 'panitia';
  const canEditIdentitas = isFullAdmin || hasPermission(user, pengaturan, 'rapor.edit_identitas');
  const canManageDeadlines = isFullAdmin || hasPermission(user, pengaturan, 'admin.kelola_deadline');
  const canBroadcastWa = isFullAdmin || hasPermission(user, pengaturan, 'wa.admin_broadcast');

  const [tab, setTab] = useState<AdminSubTab>(() =>
    !isBroadViewer ? (canManageDeadlines ? 'kelas_mapel' : 'waha') : 'siswa'
  );
  const [siswaMode, setSiswaMode] = useState<'manual' | 'impor_nilai' | 'impor_identitas'>('manual');
  const [kelasMapelMode, setKelasMapelMode] = useState<'manual' | 'jadwal' | 'impor'>(() =>
    !isBroadViewer && canManageDeadlines ? 'jadwal' : 'manual'
  );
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
  const [mapelMigrationRequired, setMapelMigrationRequired] = useState(false);
  const [deadlineMigrationRequired, setDeadlineMigrationRequired] = useState(false);
  const [profileMigrationRequired, setProfileMigrationRequired] = useState(false);
  const [overrideMigrationRequired, setOverrideMigrationRequired] = useState(false);

  // Per-mapel schedule & RT/RPH deadline drafts
  const [deadlineDrafts, setDeadlineDrafts] = useState<
    Record<string, {tanggal_ujian: string; deadline_rt_rph: string}>
  >({});
  const [savingDeadlines, setSavingDeadlines] = useState(false);

  // Role & Access Matrix state
  const [roleAccessDraft, setRoleAccessDraft] = useState<RoleAccessMatrix>(() =>
    normalizeRoleAccessMatrix(pengaturan.akses_peran)
  );
  const [savingRoleAccess, setSavingRoleAccess] = useState(false);

  // Per-Account Permission Override modal state
  const [overrideModalProfile, setOverrideModalProfile] = useState<ProfilePublic | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<AccountPermissionOverride>({});
  const [savingOverride, setSavingOverride] = useState(false);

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
  const [togglingSwitch, setTogglingSwitch] = useState<string | null>(null);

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
  const [editSiswaNisn, setEditSiswaNisn] = useState('');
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
  const [editingKelasId, setEditingKelasId] = useState<string | null>(null);
  const [editKelasNama, setEditKelasNama] = useState('');
  const [confirmDeleteKelasId, setConfirmDeleteKelasId] = useState<string | null>(null);
  const [reorderingKelas, setReorderingKelas] = useState(false);
  const [dragKelasId, setDragKelasId] = useState<string | null>(null);
  const [dragOverKelasId, setDragOverKelasId] = useState<string | null>(null);

  // Dynamic Mapel Form & Edit
  const [newMapelNama, setNewMapelNama] = useState('');
  const [newMapelNamaRapor, setNewMapelNamaRapor] = useState('');
  const [newMapelKkm, setNewMapelKkm] = useState('75');
  const [newMapelHanyaSas, setNewMapelHanyaSas] = useState(false);
  const [editingMapelId, setEditingMapelId] = useState<string | null>(null);
  const [editMapelNama, setEditMapelNama] = useState('');
  const [editMapelNamaRapor, setEditMapelNamaRapor] = useState('');
  const [editMapelKkm, setEditMapelKkm] = useState('75');
  const [editMapelHanyaSas, setEditMapelHanyaSas] = useState(false);
  const [confirmDeleteMapelId, setConfirmDeleteMapelId] = useState<string | null>(null);
  const [reorderingMapel, setReorderingMapel] = useState(false);
  const [dragMapelId, setDragMapelId] = useState<string | null>(null);
  const [dragOverMapelId, setDragOverMapelId] = useState<string | null>(null);

  // New Profile Form & Edit
  const [newGuruNama, setNewGuruNama] = useState('');
  const [newGuruNip, setNewGuruNip] = useState('');
  const [newGuruWa, setNewGuruWa] = useState('');
  const [newGuruPin, setNewGuruPin] = useState('');
  const [newGuruRole, setNewGuruRole] = useState<UserRole>('guru');
  const [newGuruWali, setNewGuruWali] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editProfileNama, setEditProfileNama] = useState('');
  const [editProfileNip, setEditProfileNip] = useState('');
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
    setRoleAccessDraft(normalizeRoleAccessMatrix(pengaturan.akses_peran));
  }, [pengaturan]);

  useEffect(() => {
    if (!isBroadViewer) {
      if (tab === 'kelas_mapel' && !canManageDeadlines) {
        setTab(canBroadcastWa ? 'waha' : 'siswa');
      } else if (tab === 'waha' && !canBroadcastWa) {
        setTab(canManageDeadlines ? 'kelas_mapel' : 'siswa');
      } else if (tab !== 'kelas_mapel' && tab !== 'waha') {
        setTab(canManageDeadlines ? 'kelas_mapel' : canBroadcastWa ? 'waha' : 'siswa');
      }
      if (!isBroadViewer && canManageDeadlines && kelasMapelMode !== 'jadwal') {
        setKelasMapelMode('jadwal');
      }
    }
  }, [isBroadViewer, canManageDeadlines, canBroadcastWa, tab, kelasMapelMode]);

  const syncDeadlineDraftsFromMapel = useCallback((items: MapelItem[]) => {
    const next: Record<string, {tanggal_ujian: string; deadline_rt_rph: string}> = {};
    for (const m of items) {
      next[m.id] = {
        tanggal_ujian: normalizeDateInput(m.tanggal_ujian),
        deadline_rt_rph: normalizeDeadlineInput(m.deadline_rt_rph),
      };
    }
    setDeadlineDrafts(next);
  }, []);

  useEffect(() => {
    if (mapelList.length > 0 && Object.keys(deadlineDrafts).length === 0) {
      syncDeadlineDraftsFromMapel(mapelList);
    }
  }, [mapelList, deadlineDrafts, syncDeadlineDraftsFromMapel]);

  const loadAll = useCallback(
    async (force = true) => {
      try {
        if (!isBroadViewer) {
          const [kRes, mRes] = await Promise.all([
            apiFetchCached<{kelas: KelasItem[]}>('/api/admin/kelas', {
              force,
              onRevalidated: (fresh) => setKelasList(fresh.kelas),
            }),
            apiFetchCached<{
              mapel: MapelItem[];
              migration_required?: boolean;
              deadline_migration_required?: boolean;
            }>('/api/admin/mapel', {
              force,
              onRevalidated: (fresh) => {
                setMapelList(fresh.mapel);
                setMapelMigrationRequired(Boolean(fresh.migration_required));
                setDeadlineMigrationRequired(Boolean(fresh.deadline_migration_required));
              },
            }),
          ]);
          setKelasList(kRes.kelas);
          setMapelList(mRes.mapel);
          setMapelMigrationRequired(Boolean(mRes.migration_required));
          setDeadlineMigrationRequired(Boolean(mRes.deadline_migration_required));
          syncDeadlineDraftsFromMapel(mRes.mapel);
          return;
        }

        const [kRes, mRes, pRes, mapRes, sRes] = await Promise.all([
          apiFetchCached<{kelas: KelasItem[]}>('/api/admin/kelas', {
            force,
            onRevalidated: (fresh) => setKelasList(fresh.kelas),
          }),
          apiFetchCached<{
            mapel: MapelItem[];
            migration_required?: boolean;
            deadline_migration_required?: boolean;
          }>('/api/admin/mapel', {
            force,
            onRevalidated: (fresh) => {
              setMapelList(fresh.mapel);
              setMapelMigrationRequired(Boolean(fresh.migration_required));
              setDeadlineMigrationRequired(Boolean(fresh.deadline_migration_required));
            },
          }),
          apiFetchCached<{
            profiles: ProfilePublic[];
            migration_required?: boolean;
            override_migration_required?: boolean;
          }>('/api/admin/profiles', {
            force,
            onRevalidated: (fresh) => {
              setProfiles(fresh.profiles);
              setProfileMigrationRequired(Boolean(fresh.migration_required));
              setOverrideMigrationRequired(Boolean(fresh.override_migration_required));
            },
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
        setMapelMigrationRequired(Boolean(mRes.migration_required));
        setDeadlineMigrationRequired(Boolean(mRes.deadline_migration_required));
        syncDeadlineDraftsFromMapel(mRes.mapel);
        setProfiles(pRes.profiles);
        setProfileMigrationRequired(Boolean(pRes.migration_required));
        setOverrideMigrationRequired(Boolean(pRes.override_migration_required));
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
        const firstActiveProfile = pRes.profiles.find((p) => p.aktif) || pRes.profiles[0];
        if (firstActiveProfile) {
          setMapGuruId((prev) => prev || firstActiveProfile.id);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat data admin.');
      }
    },
    [toast, isBroadViewer, syncDeadlineDraftsFromMapel]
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
    if (readOnly || togglingSwitch) return;
    setTogglingSwitch('input_dibuka');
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
    } finally {
      setTogglingSwitch(null);
    }
  };

  const handleToggleCpTp = async () => {
    if (readOnly || togglingSwitch) return;
    const nextValue = !(pengaturan.input_cp_tp_dibuka ?? true);
    setTogglingSwitch('input_cp_tp_dibuka');
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({input_cp_tp_dibuka: nextValue}),
      });
      onPengaturanChanged(res.pengaturan);
      toast.success(
        res.pengaturan.input_cp_tp_dibuka
          ? 'Menu CP/TP & Capaian Kompetensi sekarang DIAKTIFKAN untuk Guru & Wali Kelas.'
          : 'Menu CP/TP & Capaian Kompetensi sekarang DISEMBUNYIKAN dari Guru & Wali Kelas.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status input CP/TP.');
    } finally {
      setTogglingSwitch(null);
    }
  };

  const handleToggleMenuRapor = async () => {
    if (readOnly || togglingSwitch) return;
    const nextValue = !Boolean(pengaturan.menu_rapor_aktif);
    setTogglingSwitch('menu_rapor_aktif');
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
    } finally {
      setTogglingSwitch(null);
    }
  };

  const handleToggleTemplateMassal = async () => {
    if (readOnly || togglingSwitch) return;
    const nextValue = !Boolean(pengaturan.template_massal_aktif);
    setTogglingSwitch('template_massal_aktif');
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({template_massal_aktif: nextValue}),
      });
      onPengaturanChanged(res.pengaturan);
      toast.success(
        res.pengaturan.template_massal_aktif
          ? 'Bantuan Template / Set Default Massal sekarang DIAKTIFKAN untuk Wali Kelas & Guru.'
          : 'Bantuan Template Massal sekarang DINONAKTIFKAN agar pengisian lebih objektif per siswa.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status template massal.');
    } finally {
      setTogglingSwitch(null);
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
    if (!canEditIdentitas || !identitasModalSiswa) return;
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
        body: JSON.stringify({
          nama: editSiswaNama.trim(),
          kelas: editSiswaKelas.trim(),
          nisn: editSiswaNisn.trim(),
        }),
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
        body: JSON.stringify({nama: newKelasNama.trim(), urutan: activeKelasList.length + 1}),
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
        body: JSON.stringify({nama: editKelasNama.trim()}),
      });
      setEditingKelasId(null);
      await loadAll();
      toast.success('Data kelas berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah kelas.');
    }
  };

  const commitReorderKelas = async (nextActive: KelasItem[]) => {
    if (readOnly || nextActive.length < 2) return;
    const prevList = kelasList;
    const normalized = nextActive.map((item, idx) => ({...item, urutan: idx + 1}));
    setKelasList([...normalized, ...archivedKelasList]);
    setReorderingKelas(true);
    try {
      await apiFetch('/api/admin/kelas/reorder', {
        method: 'POST',
        body: JSON.stringify({ordered_ids: normalized.map((item) => item.id)}),
      });
    } catch (err) {
      setKelasList(prevList);
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah urutan kelas.');
    } finally {
      setReorderingKelas(false);
    }
  };

  const handleMoveKelas = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= activeKelasList.length || reorderingKelas) return;
    const next = [...activeKelasList];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void commitReorderKelas(next);
  };

  const handleDropKelas = (targetId: string) => {
    const sourceId = dragKelasId;
    setDragKelasId(null);
    setDragOverKelasId(null);
    if (!sourceId || sourceId === targetId || reorderingKelas) return;
    const fromIdx = activeKelasList.findIndex((k) => k.id === sourceId);
    const toIdx = activeKelasList.findIndex((k) => k.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...activeKelasList];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitReorderKelas(next);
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
          nama_rapor: newMapelNamaRapor.trim(),
          kkm: Number(newMapelKkm) || 75,
          hanya_sas: newMapelHanyaSas,
          urutan: activeMapelList.length + 1,
        }),
      });
      setNewMapelNama('');
      setNewMapelNamaRapor('');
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
          nama_rapor: editMapelNamaRapor.trim(),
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

  const commitReorderMapel = async (nextActive: MapelItem[]) => {
    if (readOnly || nextActive.length < 2) return;
    const prevList = mapelList;
    const normalized = nextActive.map((item, idx) => ({...item, urutan: idx + 1}));
    setMapelList([...normalized, ...archivedMapelList]);
    setReorderingMapel(true);
    try {
      await apiFetch('/api/admin/mapel/reorder', {
        method: 'POST',
        body: JSON.stringify({ordered_ids: normalized.map((item) => item.id)}),
      });
    } catch (err) {
      setMapelList(prevList);
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah urutan mata pelajaran.');
    } finally {
      setReorderingMapel(false);
    }
  };

  const handleMoveMapel = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= activeMapelList.length || reorderingMapel) return;
    const next = [...activeMapelList];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void commitReorderMapel(next);
  };

  const handleDropMapel = (targetId: string) => {
    const sourceId = dragMapelId;
    setDragMapelId(null);
    setDragOverMapelId(null);
    if (!sourceId || sourceId === targetId || reorderingMapel) return;
    const fromIdx = activeMapelList.findIndex((m) => m.id === sourceId);
    const toIdx = activeMapelList.findIndex((m) => m.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...activeMapelList];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitReorderMapel(next);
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
          nip: newGuruNip.trim(),
          nomor_wa: newGuruWa.trim(),
          pin: newGuruPin.trim(),
          role: newGuruRole,
          kelas_wali: newGuruWali || null,
        }),
      });
      setNewGuruNama('');
      setNewGuruNip('');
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
          nip: editProfileNip.trim(),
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

  // Deadline Scheduler & Role Access handlers
  const handleSaveAllDeadlines = async () => {
    if (!canManageDeadlines) return;
    setSavingDeadlines(true);
    try {
      const items = activeMapelList.map((m) => {
        const draft = deadlineDrafts[m.id] || {
          tanggal_ujian: normalizeDateInput(m.tanggal_ujian),
          deadline_rt_rph: normalizeDeadlineInput(m.deadline_rt_rph),
        };
        return {
          mapel_id: m.id,
          tanggal_ujian: normalizeDateInput(draft.tanggal_ujian) || null,
          deadline_rt_rph: m.hanya_sas
            ? null
            : normalizeDeadlineInput(draft.deadline_rt_rph) || null,
        };
      });
      const res = await apiFetch<{mapel: MapelItem[]}>('/api/admin/mapel-deadlines', {
        method: 'PUT',
        body: JSON.stringify({items}),
      });
      setMapelList(res.mapel);
      syncDeadlineDraftsFromMapel(res.mapel);
      toast.success('Jadwal ujian & batas waktu RT/RPH seluruh mapel berhasil disimpan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan jadwal & deadline mapel.');
    } finally {
      setSavingDeadlines(false);
    }
  };

  const handleApplyExamOffsetAll = (offsetDays: -1 | 0 | 1) => {
    if (!canManageDeadlines) return;
    let appliedCount = 0;
    setDeadlineDrafts((prev) => {
      const next = {...prev};
      for (const m of activeMapelList) {
        if (m.hanya_sas) continue;
        const cur = next[m.id] || {
          tanggal_ujian: normalizeDateInput(m.tanggal_ujian),
          deadline_rt_rph: normalizeDeadlineInput(m.deadline_rt_rph),
        };
        const examDate = normalizeDateInput(cur.tanggal_ujian);
        if (!examDate) continue;
        const suggested = suggestDeadlineFromExamDate(examDate, offsetDays);
        if (suggested) {
          next[m.id] = {...cur, deadline_rt_rph: suggested};
          appliedCount++;
        }
      }
      return next;
    });
    if (appliedCount > 0) {
      const label = offsetDays === -1 ? 'H-1' : offsetDays === 0 ? 'Hari H' : 'H+1';
      toast.info(
        `Preset deadline ${label} (23:59 WIB) diterapkan ke ${appliedCount} mapel. Klik Simpan Semua Jadwal untuk menyimpan.`
      );
    } else {
      toast.info('Isi Tanggal Ujian pada mapel terlebih dahulu sebelum menerapkan preset massal.');
    }
  };

  const hasDeadlineChanges = useMemo(() => {
    return activeMapelList.some((m) => {
      const draft = deadlineDrafts[m.id];
      if (!draft) return false;
      const curTgl = normalizeDateInput(m.tanggal_ujian);
      const curDl = m.hanya_sas ? '' : normalizeDeadlineInput(m.deadline_rt_rph);
      const draftTgl = normalizeDateInput(draft.tanggal_ujian);
      const draftDl = m.hanya_sas ? '' : normalizeDeadlineInput(draft.deadline_rt_rph);
      return curTgl !== draftTgl || curDl !== draftDl;
    });
  }, [activeMapelList, deadlineDrafts]);

  const savedRoleAccess = useMemo(
    () => normalizeRoleAccessMatrix(pengaturan.akses_peran),
    [pengaturan.akses_peran]
  );

  const hasRoleAccessChanges = useMemo(() => {
    for (const g of ACCESS_GROUPS) {
      for (const pGroup of PERMISSION_GROUPS) {
        for (const item of pGroup.items) {
          if (Boolean(roleAccessDraft[g.key]?.[item.key]) !== Boolean(savedRoleAccess[g.key]?.[item.key])) {
            return true;
          }
        }
      }
    }
    return false;
  }, [roleAccessDraft, savedRoleAccess]);

  const handleToggleRolePerm = (groupKey: AccessGroupKey, permKey: PermissionKey) => {
    if (readOnly) return;
    setRoleAccessDraft((prev) => ({
      ...prev,
      [groupKey]: {
        ...prev[groupKey],
        [permKey]: !prev[groupKey]?.[permKey],
      },
    }));
  };

  const handleResetRoleAccessDefault = () => {
    if (readOnly) return;
    setRoleAccessDraft(normalizeRoleAccessMatrix(DEFAULT_ROLE_ACCESS));
    toast.info('Matriks dikembalikan ke pengaturan bawaan. Klik Simpan untuk menerapkan.');
  };

  const handleSaveRoleAccess = async () => {
    if (readOnly || savingRoleAccess) return;
    setSavingRoleAccess(true);
    try {
      const res = await apiFetch<{pengaturan: PengaturanData}>('/api/admin/pengaturan', {
        method: 'PATCH',
        body: JSON.stringify({akses_peran: roleAccessDraft}),
      });
      onPengaturanChanged(res.pengaturan);
      setRoleAccessDraft(normalizeRoleAccessMatrix(res.pengaturan.akses_peran));
      toast.success('Matriks Peran & Akses berhasil disimpan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan matriks peran & akses.');
    } finally {
      setSavingRoleAccess(false);
    }
  };

  const openOverrideModal = (p: ProfilePublic) => {
    setOverrideModalProfile(p);
    setOverrideDraft(normalizeAccountOverride(p.akses_override));
  };

  const handleSetOverrideState = (permKey: PermissionKey, state: 'inherit' | 'allow' | 'deny') => {
    setOverrideDraft((prev) => {
      const next = {...prev};
      if (state === 'inherit') {
        delete next[permKey];
      } else {
        next[permKey] = state === 'allow';
      }
      return next;
    });
  };

  const handleSaveAccountOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !overrideModalProfile || savingOverride) return;
    setSavingOverride(true);
    try {
      await apiFetch(`/api/admin/profiles/${overrideModalProfile.id}`, {
        method: 'PATCH',
        body: JSON.stringify({akses_override: overrideDraft}),
      });
      setOverrideModalProfile(null);
      await loadAll();
      toast.success(`Override akses akun ${overrideModalProfile.nama} berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan override akses akun.');
    } finally {
      setSavingOverride(false);
    }
  };

  const roleDisplay = (role: UserRole) =>
    role === 'admin' ? 'Admin' : role === 'panitia' ? 'Panitia' : 'Guru';

  const derivedExamPreview = getExamShortCode(judulSumatif);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Banner: Administrasi & Ringkasan Status */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5">
        <div className="text-[11px] sm:text-xs font-medium text-teal-700">
          {readOnly ? 'Mode Panitia (Hanya Baca)' : 'Panel Pengelola Kurikulum'}
        </div>
        <h1 className="mt-0.5 font-display text-base sm:text-2xl font-bold text-slate-900">
          Administrasi {pengaturan.nama_app || 'Nilai Sumatif'}
        </h1>
        <p className="mt-1 text-[11px] sm:text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>
            Input Nilai:{' '}
            <strong className={pengaturan.input_dibuka ? 'text-teal-700' : 'text-amber-700'}>
              {pengaturan.input_dibuka ? 'DIBUKA' : 'DITUTUP (Mode Wali)'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Menu CP/TP:{' '}
            <strong
              className={
                (pengaturan.input_cp_tp_dibuka ?? true) ? 'text-teal-700' : 'text-slate-700'
              }
            >
              {(pengaturan.input_cp_tp_dibuka ?? true) ? 'AKTIF' : 'TERSEMBUNYI'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Menu Rapor:{' '}
            <strong className={pengaturan.menu_rapor_aktif ? 'text-teal-700' : 'text-slate-700'}>
              {pengaturan.menu_rapor_aktif ? 'AKTIF' : 'NONAKTIF'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Template Massal:{' '}
            <strong
              className={pengaturan.template_massal_aktif ? 'text-teal-700' : 'text-slate-700'}
            >
              {pengaturan.template_massal_aktif ? 'AKTIF' : 'NONAKTIF'}
            </strong>
          </span>
        </p>
      </div>

      {readOnly && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] sm:text-xs text-amber-900">
          {isBroadViewer
            ? `Anda masuk sebagai Panitia. Data master hanya-baca${
                canManageDeadlines || canBroadcastWa || canEditIdentitas
                  ? ', dengan akses tugas khusus yang diizinkan oleh Admin.'
                  : '.'
              }`
            : 'Anda mengakses panel khusus sesuai izin akun yang diberikan oleh Admin.'}
        </div>
      )}

      {/* Grouped Sub-Tabs (Primary Groups + Nested Sub-Tabs) */}
      {(() => {
        const activeGroup = getAdminGroupForTab(tab);
        const groups: Array<{id: AdminGroupTab; label: string; defaultTab: AdminSubTab}> = [
          ...(isBroadViewer || canManageDeadlines
            ? [
                {
                  id: 'akademik' as const,
                  label: isBroadViewer ? 'Master Akademik' : 'Jadwal & Deadline',
                  defaultTab: (isBroadViewer ? 'siswa' : 'kelas_mapel') as AdminSubTab,
                },
              ]
            : []),
          ...(isBroadViewer
            ? [{id: 'program' as const, label: 'Program Unggulan', defaultTab: 'program' as const}]
            : []),
          ...(isBroadViewer
            ? [{id: 'guru' as const, label: 'Guru & Pemetaan', defaultTab: 'akun' as const}]
            : []),
          ...(isBroadViewer || canBroadcastWa
            ? [
                {
                  id: 'pengaturan' as const,
                  label: isBroadViewer ? 'Pengaturan & WAHA' : 'WhatsApp WAHA',
                  defaultTab: (isBroadViewer ? 'profil' : 'waha') as AdminSubTab,
                },
              ]
            : []),
        ];
        const nestedByGroup: Partial<
          Record<AdminGroupTab, Array<{id: AdminSubTab; label: string}>>
        > = {
          akademik: [
            ...(isBroadViewer ? [{id: 'siswa' as const, label: `Data Siswa (${activeSiswaCount})`}] : []),
            ...(isBroadViewer || canManageDeadlines
              ? [
                  {
                    id: 'kelas_mapel' as const,
                    label: isBroadViewer ? 'Kelas, Mapel & Deadline' : 'Jadwal Ujian & Deadline',
                  },
                ]
              : []),
          ],
          guru: isBroadViewer
            ? [
                {id: 'akun', label: `Akun Guru (${profiles.length})`},
                {id: 'pemetaan', label: `Pemetaan Guru (${mappings.length})`},
              ]
            : undefined,
          pengaturan: [
            ...(isBroadViewer ? [{id: 'profil' as const, label: 'Setting & Profil Sekolah'}] : []),
            ...(isBroadViewer ? [{id: 'akses' as const, label: 'Peran & Akses'}] : []),
            ...(isBroadViewer || canBroadcastWa ? [{id: 'waha' as const, label: 'WhatsApp WAHA'}] : []),
          ],
        };
        const rawNested = nestedByGroup[activeGroup];
        const nestedTabs = rawNested && rawNested.length > 1 ? rawNested : undefined;

        return (
          <div className="flex flex-col items-start gap-2">
            {groups.length > 1 && (
              <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto">
                {groups.map((g) => {
                  const active = activeGroup === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        if (!active) setTab(g.defaultTab);
                      }}
                      className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-4 rounded-lg text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-teal-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            )}

            {nestedTabs && (
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl w-full sm:w-auto">
                {nestedTabs.map((t) => {
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      className={`min-h-[36px] px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {tab === 'siswa' && (
        <div className="space-y-4">
          {!readOnly && (
            <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl max-w-full">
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
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={siswaFilterKelas}
                  onChange={(e) => setSiswaFilterKelas(e.target.value)}
                  aria-label="Filter kelas siswa"
                  className="flex-1 sm:flex-none min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-medium"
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
                <span className="text-[11px] sm:text-xs font-mono text-slate-500 tabular-nums ml-auto sm:ml-0">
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
                      className={`px-3.5 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm ${
                        isArchived ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editSiswaNama}
                            onChange={(e) => setEditSiswaNama(e.target.value)}
                            placeholder="Nama lengkap siswa"
                            className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                          />
                          <input
                            type="text"
                            value={editSiswaNisn}
                            onChange={(e) => setEditSiswaNisn(e.target.value)}
                            placeholder="NISN (opsional)"
                            className="w-32 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm font-mono"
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
                          <div className="flex items-center justify-end gap-1 w-full sm:w-auto shrink-0">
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
                                <span>{canEditIdentitas ? 'Identitas' : 'Lihat Identitas'}</span>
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
                                        setEditSiswaNisn(s.nisn || '');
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

      {tab === 'program' && (
        <AdminProgramPanel
          pengaturan={pengaturan}
          readOnly={readOnly}
          activeKelasList={activeKelasList}
          activeMapelList={activeMapelList}
          allSiswa={siswaList}
          profiles={profiles}
          onPengaturanChanged={onPengaturanChanged}
          onDataChanged={() => void loadAll()}
        />
      )}

      {tab === 'waha' && (
        <AdminWahaPanel
          pengaturan={pengaturan}
          activeKelasList={activeKelasList}
          readOnly={readOnly}
          canBroadcast={canBroadcastWa}
          onPengaturanChanged={onPengaturanChanged}
        />
      )}

      {tab === 'akses' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                    Matriks Peran &amp; Hak Akses
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Atur izin bawaan per kelompok peran (Guru Mapel, Wali Kelas, Panitia). Akun{' '}
                    <strong>Admin</strong> selalu memiliki akses penuh. Pengecualian per akun dapat
                    diatur melalui tombol <strong>Atur Akses</strong> di tab Akun Guru.
                  </p>
                </div>
              </div>

              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetRoleAccessDefault}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Bawaan</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingRoleAccess || !hasRoleAccessChanges}
                    onClick={() => void handleSaveRoleAccess()}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingRoleAccess ? 'Menyimpan...' : 'Simpan Matriks Akses'}</span>
                  </button>
                </div>
              )}
            </div>

            {pengaturan.akses_migration_required && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] sm:text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  Kolom <code className="font-mono font-semibold">akses_peran</code> belum aktif di
                  database. Jalankan{' '}
                  <code className="font-mono font-semibold">
                    supabase/migrations/20261212_deadline_dan_akses.sql
                  </code>{' '}
                  di Supabase SQL Editor agar matriks akses dapat disimpan permanen.
                </div>
              </div>
            )}

            <div className="space-y-4">
              {PERMISSION_GROUPS.map((group) => (
                <div
                  key={group.title}
                  className="border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                    {group.title}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {group.items.map((perm) => (
                      <div
                        key={perm.key}
                        className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white"
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-slate-900">
                            {perm.label}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                            {perm.description}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0 lg:w-[340px]">
                          {ACCESS_GROUPS.map((g) => {
                            const allowed = Boolean(roleAccessDraft[g.key]?.[perm.key]);
                            return (
                              <button
                                key={g.key}
                                type="button"
                                role="switch"
                                aria-checked={allowed}
                                disabled={readOnly}
                                onClick={() => handleToggleRolePerm(g.key, perm.key)}
                                className={`min-h-[42px] px-2 py-1.5 rounded-xl border text-center transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 ${
                                  allowed
                                    ? 'border-teal-300 bg-teal-50/70 text-teal-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-500'
                                }`}
                              >
                                <span className="text-[10px] font-semibold leading-tight truncate max-w-full">
                                  {g.shortLabel}
                                </span>
                                <span
                                  className={`text-[10px] font-bold uppercase ${
                                    allowed ? 'text-teal-700' : 'text-slate-400'
                                  }`}
                                >
                                  {allowed ? 'Izinkan' : 'Nonaktif'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'profil' && (
        <div className="space-y-4 sm:space-y-5 max-w-3xl">
          {/* Saklar Kontrol Akses & Fitur */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <SlidersHorizontal className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                  Saklar Kontrol Akses & Fitur
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                  Kelola periode pengisian nilai angka, input CP/TP, visibilitas menu rapor, serta bantuan template massal.
                </p>
              </div>
            </div>

            {pengaturan.cp_tp_migration_required && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] sm:text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  Kolom <code className="font-mono font-semibold">input_cp_tp_dibuka</code> belum ada di tabel{' '}
                  <code className="font-mono">smf_pengaturan</code>. Jalankan{' '}
                  <code className="font-mono font-semibold">supabase/migrations/20261210_saklar_cp_tp.sql</code>{' '}
                  di Supabase SQL Editor agar status saklar Input CP/TP dapat disimpan.
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 1. Saklar Input Nilai */}
              <div
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  pengaturan.input_dibuka
                    ? 'border-teal-200 bg-teal-50/40'
                    : 'border-amber-200 bg-amber-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900">
                      {pengaturan.input_dibuka ? (
                        <LockOpen className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                      )}
                      <span>Input Nilai (RT & RPH)</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                      Jika ditutup, guru hanya baca dan wali kelas dapat melengkapi nilai kelasnya.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                      pengaturan.input_dibuka
                        ? 'bg-teal-700 text-white'
                        : 'bg-amber-600 text-white'
                    }`}
                  >
                    {pengaturan.input_dibuka ? 'Dibuka' : 'Ditutup'}
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={togglingSwitch !== null}
                    onClick={() => void handleToggleInput()}
                    className={`w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                      pengaturan.input_dibuka
                        ? 'bg-amber-600 text-white hover:bg-amber-700'
                        : 'bg-teal-700 text-white hover:bg-teal-800'
                    }`}
                  >
                    {pengaturan.input_dibuka ? (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        <span>Tutup Input Nilai</span>
                      </>
                    ) : (
                      <>
                        <LockOpen className="w-3.5 h-3.5" />
                        <span>Buka Input Nilai</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* 2. Saklar Menu Input CP/TP */}
              {(() => {
                const cpTpAktif = pengaturan.input_cp_tp_dibuka ?? true;
                return (
                  <div
                    className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                      cpTpAktif
                        ? 'border-teal-200 bg-teal-50/40'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900">
                          {cpTpAktif ? (
                            <BookOpenCheck className="w-4 h-4 text-teal-700 shrink-0" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <span>Menu Input CP/TP & Capaian</span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                          Menampilkan tab TP &amp; Capaian Kompetensi untuk Guru &amp; Wali Kelas (Admin selalu akses).
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                          cpTpAktif ? 'bg-teal-700 text-white' : 'bg-slate-500 text-white'
                        }`}
                      >
                        {cpTpAktif ? 'Aktif' : 'Disembunyikan'}
                      </span>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        disabled={togglingSwitch !== null}
                        onClick={() => void handleToggleCpTp()}
                        className={`w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                          cpTpAktif
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                        }`}
                      >
                        {cpTpAktif ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Sembunyikan Menu CP/TP</span>
                          </>
                        ) : (
                          <>
                            <BookOpenCheck className="w-3.5 h-3.5" />
                            <span>Aktifkan Menu CP/TP</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* 3. Saklar Menu Data Rapor */}
              <div
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  pengaturan.menu_rapor_aktif
                    ? 'border-teal-200 bg-teal-50/40'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900">
                      {pengaturan.menu_rapor_aktif ? (
                        <Award className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <span>Menu Data Rapor</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                      Menampilkan menu Rapor untuk Wali Kelas & Panitia (Admin selalu dapat mengakses).
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                      pengaturan.menu_rapor_aktif
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-500 text-white'
                    }`}
                  >
                    {pengaturan.menu_rapor_aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={togglingSwitch !== null}
                    onClick={() => void handleToggleMenuRapor()}
                    className={`w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                      pengaturan.menu_rapor_aktif
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                    }`}
                  >
                    {pengaturan.menu_rapor_aktif ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Nonaktifkan Menu Rapor</span>
                      </>
                    ) : (
                      <>
                        <Award className="w-3.5 h-3.5" />
                        <span>Aktifkan Menu Rapor</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* 4. Saklar Template Massal */}
              <div
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  pengaturan.template_massal_aktif
                    ? 'border-teal-200 bg-teal-50/40'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900">
                      <Sparkles
                        className={`w-4 h-4 shrink-0 ${
                          pengaturan.template_massal_aktif ? 'text-teal-700' : 'text-slate-500'
                        }`}
                      />
                      <span>Bantuan Template Massal</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                      Menampilkan tombol isi massal otomatis untuk capaian kompetensi, KANVAS, dan rapor wali.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                      pengaturan.template_massal_aktif
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-500 text-white'
                    }`}
                  >
                    {pengaturan.template_massal_aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={togglingSwitch !== null}
                    onClick={() => void handleToggleTemplateMassal()}
                    className={`w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                      pengaturan.template_massal_aktif
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {pengaturan.template_massal_aktif
                        ? 'Nonaktifkan Template Massal'
                        : 'Aktifkan Template Massal'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSaveProfil}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5"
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
        </div>
      )}

      {tab === 'kelas_mapel' && (
        <div className="space-y-4">
          {(isBroadViewer || canManageDeadlines) && (
            <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl max-w-full">
              {(
                [
                  ...(isBroadViewer ? [{id: 'manual' as const, label: 'Kelola Manual'}] : []),
                  ...(isBroadViewer || canManageDeadlines
                    ? [{id: 'jadwal' as const, label: 'Jadwal Ujian & Deadline RT/RPH'}]
                    : []),
                  ...(isBroadViewer && !readOnly
                    ? [{id: 'impor' as const, label: 'Impor Daftar Mapel (TSV)'}]
                    : []),
                ]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setKelasMapelMode(m.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
          ) : kelasMapelMode === 'jadwal' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CalendarClock className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm sm:text-lg font-bold text-slate-900">
                      Jadwal Ujian {examCode} &amp; Deadline Isi RT/RPH
                    </h2>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Atur batas waktu pengisian RT &amp; RPH yang berbeda per mata pelajaran (zona waktu{' '}
                      <strong>WIB</strong>). Melewati deadline, nilai RT &amp; RPH mapel tersebut
                      otomatis dikunci untuk guru meskipun periode input masih dibuka.
                    </p>
                  </div>
                </div>

                {canManageDeadlines && (
                  <button
                    type="button"
                    disabled={savingDeadlines || !hasDeadlineChanges}
                    onClick={() => void handleSaveAllDeadlines()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shrink-0 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingDeadlines ? 'Menyimpan...' : 'Simpan Semua Jadwal'}</span>
                  </button>
                )}
              </div>

              {deadlineMigrationRequired && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    Kolom <code className="font-mono font-semibold">tanggal_ujian</code> dan{' '}
                    <code className="font-mono font-semibold">deadline_rt_rph</code> belum aktif di
                    database. Jalankan{' '}
                    <code className="font-mono font-semibold">
                      supabase/migrations/20261212_deadline_dan_akses.sql
                    </code>{' '}
                    di Supabase SQL Editor agar jadwal &amp; deadline mapel dapat disimpan.
                  </div>
                </div>
              )}

              {canManageDeadlines && activeMapelList.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-700 font-medium">
                    Isi cepat deadline dari Tanggal Ujian (pukul 23:59 WIB):
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyExamOffsetAll(-1)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Semua H-1 Ujian
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyExamOffsetAll(0)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Semua Hari H Ujian
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyExamOffsetAll(1)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Semua H+1 Ujian
                    </button>
                  </div>
                </div>
              )}

              {activeMapelList.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                  Belum ada mata pelajaran aktif.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {activeMapelList.map((m, idx) => {
                    const draft = deadlineDrafts[m.id] || {
                      tanggal_ujian: normalizeDateInput(m.tanggal_ujian),
                      deadline_rt_rph: normalizeDeadlineInput(m.deadline_rt_rph),
                    };
                    const dlStatus = getMapelDeadlineStatus({
                      tanggal_ujian: draft.tanggal_ujian || undefined,
                      deadline_rt_rph: m.hanya_sas ? undefined : draft.deadline_rt_rph || undefined,
                      hanya_sas: m.hanya_sas,
                    });
                    const dlBadgeClass =
                      dlStatus.tone === 'rose'
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : dlStatus.tone === 'amber'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : dlStatus.tone === 'emerald'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600';
                    const hasScheduleBadge = Boolean(
                      dlStatus.short_badge || dlStatus.detail_text
                    );

                    return (
                      <div
                        key={m.id}
                        className="p-3.5 sm:px-4 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center bg-white text-xs sm:text-sm"
                      >
                        <div className="lg:col-span-4 min-w-0">
                          <div className="font-semibold text-slate-900">
                            <span className="font-mono text-[11px] text-slate-400 mr-1.5 tabular-nums">
                              #{idx + 1}
                            </span>
                            {m.nama}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {m.hanya_sas && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-600">
                                Hanya {examCode}
                              </span>
                            )}
                            {hasScheduleBadge ? (
                              <span
                                title={dlStatus.detail_text}
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${dlBadgeClass}`}
                              >
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>{dlStatus.detail_text || dlStatus.short_badge}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                Belum ada batas waktu khusus
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="lg:col-span-3">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Tanggal Ujian {examCode}
                          </label>
                          <input
                            type="date"
                            disabled={!canManageDeadlines}
                            value={draft.tanggal_ujian}
                            onChange={(e) =>
                              setDeadlineDrafts((prev) => ({
                                ...prev,
                                [m.id]: {...draft, tanggal_ujian: e.target.value},
                              }))
                            }
                            className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono bg-white disabled:bg-slate-100"
                          />
                        </div>

                        <div className="lg:col-span-3">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Deadline Isi RT &amp; RPH (WIB)
                          </label>
                          {m.hanya_sas ? (
                            <div className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-400 flex items-center">
                              Tidak perlu RT/RPH
                            </div>
                          ) : (
                            <input
                              type="datetime-local"
                              disabled={!canManageDeadlines}
                              value={draft.deadline_rt_rph}
                              onChange={(e) =>
                                setDeadlineDrafts((prev) => ({
                                  ...prev,
                                  [m.id]: {...draft, deadline_rt_rph: e.target.value},
                                }))
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono bg-white disabled:bg-slate-100"
                            />
                          )}
                        </div>

                        <div className="lg:col-span-2 flex flex-wrap items-center lg:justify-end gap-1 pt-1 lg:pt-4">
                          {canManageDeadlines && !m.hanya_sas && draft.tanggal_ujian && (
                            <>
                              {([-1, 0, 1] as const).map((offset) => (
                                <button
                                  key={offset}
                                  type="button"
                                  onClick={() => {
                                    const suggested = suggestDeadlineFromExamDate(
                                      draft.tanggal_ujian,
                                      offset
                                    );
                                    if (suggested) {
                                      setDeadlineDrafts((prev) => ({
                                        ...prev,
                                        [m.id]: {...draft, deadline_rt_rph: suggested},
                                      }));
                                    }
                                  }}
                                  className="min-h-[30px] px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-[10px] font-semibold text-slate-700 cursor-pointer"
                                >
                                  {offset === -1 ? 'H-1' : offset === 0 ? 'Hari H' : 'H+1'}
                                </button>
                              ))}
                            </>
                          )}
                          {canManageDeadlines && (draft.tanggal_ujian || draft.deadline_rt_rph) && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeadlineDrafts((prev) => ({
                                  ...prev,
                                  [m.id]: {tanggal_ujian: '', deadline_rt_rph: ''},
                                }))
                              }
                              title="Kosongkan jadwal & deadline mapel ini"
                              className="min-h-[30px] px-2 rounded-md border border-slate-200 text-[10px] text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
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
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <button
                  type="submit"
                  className="shrink-0 min-h-[40px] px-3.5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {activeKelasList.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">Belum ada kelas aktif.</div>
              ) : (
                activeKelasList.map((k, idx) => {
                  const isEditing = editingKelasId === k.id;
                  const canDrag = !readOnly && !isEditing && activeKelasList.length > 1 && !reorderingKelas;
                  const isDragTarget = dragOverKelasId === k.id && dragKelasId !== k.id;
                  return (
                    <div
                      key={k.id}
                      draggable={canDrag}
                      onDragStart={() => setDragKelasId(k.id)}
                      onDragOver={(e) => {
                        if (!canDrag || !dragKelasId) return;
                        e.preventDefault();
                        if (dragOverKelasId !== k.id) setDragOverKelasId(k.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverKelasId === k.id) setDragOverKelasId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropKelas(k.id);
                      }}
                      onDragEnd={() => {
                        setDragKelasId(null);
                        setDragOverKelasId(null);
                      }}
                      className={`px-3.5 py-2 flex items-center justify-between gap-2 text-xs sm:text-sm transition-colors ${
                        dragKelasId === k.id
                          ? 'opacity-50 bg-slate-50'
                          : isDragTarget
                            ? 'bg-teal-50/70 ring-1 ring-inset ring-teal-500'
                            : 'bg-white'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={editKelasNama}
                            onChange={(e) => setEditKelasNama(e.target.value)}
                            className="flex-1 min-w-[90px] min-h-[34px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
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
                          <div className="flex items-center gap-2 min-w-0">
                            {!readOnly && activeKelasList.length > 1 && (
                              <span
                                title="Seret untuk mengurutkan"
                                className="text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                              >
                                <GripVertical className="w-4 h-4" />
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{k.nama}</span>
                          </div>
                          {!readOnly && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              {activeKelasList.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0 || reorderingKelas}
                                    onClick={() => handleMoveKelas(idx, -1)}
                                    aria-label={`Naikkan kelas ${k.nama}`}
                                    title="Geser ke atas"
                                    className="min-h-[34px] min-w-[30px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === activeKelasList.length - 1 || reorderingKelas}
                                    onClick={() => handleMoveKelas(idx, 1)}
                                    aria-label={`Turunkan kelas ${k.nama}`}
                                    title="Geser ke bawah"
                                    className="min-h-[34px] min-w-[30px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteKelasId(null);
                                  setEditingKelasId(k.id);
                                  setEditKelasNama(k.nama);
                                }}
                                className="min-h-[34px] min-w-[32px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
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
                                  className="min-h-[34px] min-w-[32px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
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
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Mata Pelajaran & KKM Dinamis
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Gunakan nama ringkas untuk tabel &amp; aplikasi, serta nama resmi untuk cetakan rapor A4.
              </p>
            </div>

            {mapelMigrationRequired && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  Kolom <code className="font-mono font-semibold">nama_rapor</code> belum tersedia di database. Jalankan{' '}
                  <code className="font-mono font-semibold">supabase/migrations/20261210_mapel_nama_rapor.sql</code> di Supabase SQL Editor untuk mengaktifkan nama cetak rapor.
                </div>
              </div>
            )}

            {!readOnly && (
              <form onSubmit={handleAddMapel} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={newMapelNama}
                  onChange={(e) => setNewMapelNama(e.target.value)}
                  placeholder="Nama di aplikasi (mis. PAI)"
                  className="sm:col-span-5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={newMapelNamaRapor}
                  onChange={(e) => setNewMapelNamaRapor(e.target.value)}
                  placeholder="Nama cetak rapor (opsional, mis. Pendidikan Agama Islam)"
                  className="sm:col-span-7 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <div className="sm:col-span-3 flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 shrink-0">KKM</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newMapelKkm}
                    onChange={(e) => setNewMapelKkm(e.target.value)}
                    placeholder="75"
                    className="w-full min-h-[40px] px-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-center font-mono"
                  />
                </div>
                <label className="sm:col-span-5 flex items-center gap-2 px-3 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700 cursor-pointer">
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
                  className="sm:col-span-4 min-h-[40px] px-3 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  Tambah Mapel
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {activeMapelList.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">Belum ada mapel aktif.</div>
              ) : (
                activeMapelList.map((m, idx) => {
                  const isEditing = editingMapelId === m.id;
                  const canDrag = !readOnly && !isEditing && activeMapelList.length > 1 && !reorderingMapel;
                  const isDragTarget = dragOverMapelId === m.id && dragMapelId !== m.id;
                  const namaRaporClean = (m.nama_rapor || '').trim();
                  return (
                    <div
                      key={m.id}
                      draggable={canDrag}
                      onDragStart={() => setDragMapelId(m.id)}
                      onDragOver={(e) => {
                        if (!canDrag || !dragMapelId) return;
                        e.preventDefault();
                        if (dragOverMapelId !== m.id) setDragOverMapelId(m.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverMapelId === m.id) setDragOverMapelId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropMapel(m.id);
                      }}
                      onDragEnd={() => {
                        setDragMapelId(null);
                        setDragOverMapelId(null);
                      }}
                      className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm transition-colors ${
                        dragMapelId === m.id
                          ? 'opacity-50 bg-slate-50'
                          : isDragTarget
                            ? 'bg-teal-50/70 ring-1 ring-inset ring-teal-500'
                            : 'bg-white'
                      }`}
                    >
                      {isEditing ? (
                        <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={editMapelNama}
                            onChange={(e) => setEditMapelNama(e.target.value)}
                            placeholder="Nama di aplikasi"
                            className="sm:col-span-5 min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm"
                          />
                          <input
                            type="text"
                            value={editMapelNamaRapor}
                            onChange={(e) => setEditMapelNamaRapor(e.target.value)}
                            placeholder="Nama cetak rapor (kosongkan = sama dg nama app)"
                            className="sm:col-span-7 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                          />
                          <div className="sm:col-span-3 flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-500">KKM</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editMapelKkm}
                              onChange={(e) => setEditMapelKkm(e.target.value)}
                              title="KKM"
                              className="w-full min-h-[36px] px-2 rounded-lg border border-slate-300 text-xs font-mono text-center"
                            />
                          </div>
                          <label className="sm:col-span-5 flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editMapelHanyaSas}
                              onChange={(e) => setEditMapelHanyaSas(e.target.checked)}
                              className="accent-teal-700"
                            />
                            <span>Hanya {examCode}</span>
                          </label>
                          <div className="sm:col-span-4 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveEditMapel(m.id)}
                              className="min-h-[34px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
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
                          <div className="flex items-start gap-2 min-w-0">
                            {!readOnly && activeMapelList.length > 1 && (
                              <span
                                title="Seret untuk mengurutkan"
                                className="mt-0.5 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                              >
                                <GripVertical className="w-4 h-4" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">
                                <span className="mr-1.5 text-[11px] font-mono text-slate-400 font-normal tabular-nums">
                                  #{idx + 1}
                                </span>
                                {m.nama}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5 break-words">
                                {namaRaporClean ? (
                                  <span>
                                    Cetak Rapor:{' '}
                                    <span className="font-medium text-teal-800">{namaRaporClean}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400">
                                    Cetak Rapor: sama dengan nama aplikasi
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => void handleToggleHanyaSas(m)}
                                  className="text-[11px] text-slate-500 hover:text-teal-700 disabled:hover:text-slate-500 cursor-pointer"
                                >
                                  {m.hanya_sas
                                    ? `Mode: Hanya ${examCode}`
                                    : `Mode: ${examCode} + RT + RPH`}
                                </button>
                                {(m.tanggal_ujian || m.deadline_rt_rph) && (
                                  <button
                                    type="button"
                                    onClick={() => setKelasMapelMode('jadwal')}
                                    className="text-[11px] text-teal-700 hover:underline font-medium cursor-pointer"
                                  >
                                    · {getMapelDeadlineStatus(m).detail_text || getMapelDeadlineStatus(m).short_badge}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-1 w-full sm:w-auto shrink-0">
                            <span className="text-[11px] text-slate-500">KKM</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              disabled={readOnly}
                              defaultValue={m.kkm}
                              onBlur={(e) => void handleUpdateKkm(m.id, Number(e.target.value))}
                              className="w-12 sm:w-14 min-h-[34px] px-1.5 sm:px-2 rounded-lg border border-slate-300 text-center font-mono font-semibold text-xs sm:text-sm tabular-nums disabled:bg-slate-100 mr-0.5"
                            />
                            {!readOnly && (
                              <>
                                {activeMapelList.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={idx === 0 || reorderingMapel}
                                      onClick={() => handleMoveMapel(idx, -1)}
                                      aria-label={`Naikkan mapel ${m.nama}`}
                                      title="Geser ke atas"
                                      className="min-h-[34px] min-w-[30px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === activeMapelList.length - 1 || reorderingMapel}
                                      onClick={() => handleMoveMapel(idx, 1)}
                                      aria-label={`Turunkan mapel ${m.nama}`}
                                      title="Geser ke bawah"
                                      className="min-h-[34px] min-w-[30px] rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteMapelId(null);
                                    setEditingMapelId(m.id);
                                    setEditMapelNama(m.nama);
                                    setEditMapelNamaRapor(m.nama_rapor || '');
                                    setEditMapelKkm(String(m.kkm));
                                    setEditMapelHanyaSas(m.hanya_sas);
                                  }}
                                  className="min-h-[34px] min-w-[32px] rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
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
                                    className="min-h-[34px] min-w-[32px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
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
            <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl max-w-full">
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
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

          {(profileMigrationRequired || overrideMigrationRequired) && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {profileMigrationRequired && (
                  <div>
                    Kolom <code className="font-mono font-semibold">nip</code> pada akun guru belum
                    tersedia di database. Jalankan{' '}
                    <code className="font-mono font-semibold">
                      supabase/migrations/20261210_profile_nip.sql
                    </code>
                    .
                  </div>
                )}
                {overrideMigrationRequired && (
                  <div>
                    Kolom <code className="font-mono font-semibold">akses_override</code> belum
                    tersedia di database. Jalankan{' '}
                    <code className="font-mono font-semibold">
                      supabase/migrations/20261212_deadline_dan_akses.sql
                    </code>{' '}
                    di Supabase SQL Editor agar override akses per akun dapat disimpan.
                  </div>
                )}
              </div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <input
                  type="text"
                  required
                  value={newGuruNama}
                  onChange={(e) => setNewGuruNama(e.target.value)}
                  placeholder="Nama lengkap"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={newGuruNip}
                  onChange={(e) => setNewGuruNip(e.target.value)}
                  placeholder="NIP (opsional)"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-mono"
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
                        className="sm:col-span-3 min-h-[38px] px-3 rounded-lg border border-teal-600 text-xs sm:text-sm"
                      />
                      <input
                        type="text"
                        value={editProfileNip}
                        onChange={(e) => setEditProfileNip(e.target.value)}
                        placeholder="NIP (opsional)"
                        className="sm:col-span-2 min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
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
                      <div className="sm:col-span-1 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => void handleSaveEditProfile(p.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProfileId(null)}
                          className="min-h-[36px] px-2 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                          aria-label="Batal"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="font-semibold text-xs sm:text-sm text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span>{p.nama}</span>
                          {!p.aktif && (
                            <span className="text-xs text-slate-400 font-normal">(Nonaktif)</span>
                          )}
                          {p.role !== 'admin' && countActiveOverrides(p.akses_override) > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                              <ShieldCheck className="w-3 h-3" />
                              {countActiveOverrides(p.akses_override)} override akses
                            </span>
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
                          {p.nip && (
                            <>
                              <span>·</span>
                              <span className="font-mono">NIP {p.nip}</span>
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

                          {p.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => openOverrideModal(p)}
                              className={`inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                                countActiveOverrides(p.akses_override) > 0
                                  ? 'border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                              <span>Atur Akses</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditingProfileId(p.id);
                              setEditProfileNama(p.nama);
                              setEditProfileNip(p.nip || '');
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
            <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl max-w-full">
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
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                  .filter((p) => p.aktif)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama}
                      {p.role === 'panitia' ? ' (Panitia)' : p.role === 'admin' ? ' (Admin)' : ''}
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
                      className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      {isEditing ? (
                        <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <select
                            value={editMapGuruId}
                            onChange={(e) => setEditMapGuruId(e.target.value)}
                            className="sm:col-span-4 min-h-[36px] px-2.5 rounded-lg border border-teal-600 text-xs sm:text-sm bg-white"
                          >
                            {profiles
                              .filter((p) => p.aktif)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nama}
                                  {p.role === 'panitia'
                                    ? ' (Panitia)'
                                    : p.role === 'admin'
                                      ? ' (Admin)'
                                      : ''}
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
                            <div className="flex items-center justify-end gap-1 w-full sm:w-auto shrink-0">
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
                  {key: 'jenis_kelamin', label: 'Jenis Kelamin', placeholder: '', type: 'select'},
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
                const isSelect = field.type === 'select';
                const rawVal = identitasForm[field.key];
                return (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {field.label}
                    </label>
                    {isSelect ? (
                      <select
                        disabled={!canEditIdentitas}
                        value={rawVal}
                        onChange={(e) =>
                          setIdentitasForm((prev) => ({...prev, [field.key]: e.target.value}))
                        }
                        className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100"
                      >
                        <option value="">-- Pilih Jenis Kelamin --</option>
                        <option value="Laki-laki">Laki-laki</option>
                        <option value="Perempuan">Perempuan</option>
                        {rawVal && rawVal !== 'Laki-laki' && rawVal !== 'Perempuan' && (
                          <option value={rawVal}>{rawVal}</option>
                        )}
                      </select>
                    ) : (
                      <input
                        type={field.type}
                        disabled={!canEditIdentitas}
                        value={isDate ? toDateInputValue(rawVal) : rawVal}
                        onChange={(e) =>
                          setIdentitasForm((prev) => ({...prev, [field.key]: e.target.value}))
                        }
                        placeholder={field.placeholder}
                        className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100"
                      />
                    )}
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
                  disabled={!canEditIdentitas}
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
              {canEditIdentitas && (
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

      {/* Modal Override Hak Akses Per Akun */}
      {overrideModalProfile && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setOverrideModalProfile(null)}
        >
          <form
            onSubmit={handleSaveAccountOverride}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl p-4 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4"
          >
            {(() => {
              const groupKey = resolveAccessGroup(overrideModalProfile);
              const groupMeta = ACCESS_GROUPS.find((g) => g.key === groupKey);
              const roleDefaults: Partial<Record<PermissionKey, boolean>> =
                groupKey === 'admin' ? {} : savedRoleAccess[groupKey] || {};
              return (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-medium text-teal-700">
                        Override Akses Akun · Peran Dasar:{' '}
                        {groupMeta?.label || (groupKey === 'admin' ? 'Admin' : 'Guru Mapel')}
                        {overrideModalProfile.kelas_wali
                          ? ` (Wali ${overrideModalProfile.kelas_wali})`
                          : ''}
                      </div>
                      <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                        {overrideModalProfile.nama}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Pilih <strong>Ikuti Peran</strong> agar mengikuti matriks default, atau pilih{' '}
                        <strong>Izinkan</strong> / <strong>Larang</strong> untuk pengecualian khusus akun ini.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOverrideModalProfile(null)}
                      aria-label="Tutup modal override akses"
                      className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    {PERMISSION_GROUPS.map((group) => (
                      <div
                        key={group.title}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                          {group.title}
                        </div>
                        <div className="divide-y divide-slate-100">
                          {group.items.map((perm) => {
                            const roleDefault =
                              groupKey === 'admin' ? true : Boolean(roleDefaults[perm.key]);
                            const ovVal = overrideDraft[perm.key];
                            const currentState: 'inherit' | 'allow' | 'deny' =
                              ovVal === true ? 'allow' : ovVal === false ? 'deny' : 'inherit';

                            return (
                              <div
                                key={perm.key}
                                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold text-slate-900">
                                    {perm.label}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Bawaan peran:{' '}
                                    <span
                                      className={
                                        roleDefault
                                          ? 'font-semibold text-teal-700'
                                          : 'font-semibold text-slate-600'
                                      }
                                    >
                                      {roleDefault ? 'Diizinkan' : 'Tidak Aktif'}
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
                                  {(
                                    [
                                      {id: 'inherit', label: `Ikuti (${roleDefault ? 'Ya' : 'Tidak'})`},
                                      {id: 'allow', label: 'Izinkan'},
                                      {id: 'deny', label: 'Larang'},
                                    ] as const
                                  ).map((opt) => {
                                    const active = currentState === opt.id;
                                    const activeClass =
                                      opt.id === 'allow'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : opt.id === 'deny'
                                          ? 'bg-rose-600 text-white shadow-xs'
                                          : 'bg-white text-slate-900 shadow-xs';
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => handleSetOverrideState(perm.key, opt.id)}
                                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                          active
                                            ? activeClass
                                            : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setOverrideDraft({})}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Semua ke Peran</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOverrideModalProfile(null)}
                        className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={savingOverride}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                      >
                        <Save className="w-4 h-4" />
                        <span>{savingOverride ? 'Menyimpan...' : 'Simpan Akses Akun'}</span>
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </form>
        </div>
      )}
    </div>
  );
}
