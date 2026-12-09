# Dokumentasi Lengkap Aplikasi Nilai Sumatif

Dokumentasi ini disusun sebagai acuan jangka panjang bagi **Guru/Wali Kelas/Panitia**, **Operator/Admin Sekolah**, dan **Pengembang (Developer)** dalam menggunakan, mengelola, serta memelihara aplikasi **Nilai Sumatif**.

---

## Daftar Isi

1. [Gambaran Umum Aplikasi](#1-gambaran-umum-aplikasi)
2. [Bagian 1 — Panduan Pengguna (Guru, Wali Kelas & Panitia)](#2-bagian-1--panduan-pengguna-guru-wali-kelas--panitia)
   - [2.1 Peran Pengguna & Hak Akses](#21-peran-pengguna--hak-akses)
   - [2.2 Cara Masuk (Login) & Keamanan PIN](#22-cara-masuk-login--keamanan-pin)
   - [2.3 Memasang Aplikasi di HP / Desktop (PWA)](#23-memasang-aplikasi-di-hp--desktop-pwa)
   - [2.4 Navigasi Menu & Halaman](#24-navigasi-menu--halaman)
   - [2.5 Cara Mengisi Nilai (RT, RPH, SAS)](#25-cara-mengisi-nilai-rt-rph-sas)
   - [2.6 Rumus Nilai Akhir, KKM & Status Remidi](#26-rumus-nilai-akhir-kkm--status-remidi)
   - [2.7 Leger Kelas, Daftar Remidi & Ekspor Excel](#27-leger-kelas-daftar-remidi--ekspor-excel)
   - [2.8 Matriks Kelengkapan Nilai](#28-matriks-kelengkapan-nilai)
3. [Bagian 2 — Panduan Operator & Admin](#3-bagian-2--panduan-operator--admin)
   - [3.1 Penyiapan Awal (Bootstrap Pertama Kali)](#31-penyiapan-awal-bootstrap-pertama-kali)
   - [3.2 Siklus Kerja Operasional Tiap Periode Ujian](#32-siklus-kerja-operasional-tiap-periode-ujian)
   - [3.3 Kontrol Buka / Tutup Input Nilai](#33-kontrol-buka--tutup-input-nilai)
   - [3.4 Panduan 7 Sub-Menu Panel Admin](#34-panduan-7-sub-menu-panel-admin)
   - [3.5 Panduan Lengkap Impor Data TSV (Salin dari Excel)](#35-panduan-lengkap-impor-data-tsv-salin-dari-excel)
   - [3.6 Membuka Akun Terkunci & Reset PIN](#36-membuka-akun-terkunci--reset-pin)
   - [3.7 Pengaturan Profil Sekolah, Nama Aplikasi & Logo Tab](#37-pengaturan-profil-sekolah-nama-aplikasi--logo-tab)
   - [3.8 Notifikasi & Broadcast WhatsApp (WAHA)](#38-notifikasi--broadcast-whatsapp-waha)
4. [Bagian 3 — Dokumentasi Teknis (Developer & Maintenance)](#4-bagian-3--dokumentasi-teknis-developer--maintenance)
   - [4.1 Arsitektur Sistem & Tech Stack](#41-arsitektur-sistem--tech-stack)
   - [4.2 Struktur Direktori Penting](#42-struktur-direktori-penting)
   - [4.3 Konfigurasi Environment Variables](#43-konfigurasi-environment-variables)
   - [4.4 Skema Database Supabase (`smf_*`)](#44-skema-database-supabase-smf_)
   - [4.5 Kontrak Integrasi Supabase Edge Function WAHA](#45-kontrak-integrasi-supabase-edge-function-waha)
   - [4.6 Arsitektur Performa, Routing & Caching](#46-arsitektur-performa-routing--caching)
   - [4.7 Referensi Endpoint API](#47-referensi-endpoint-api)
   - [4.8 Menjalankan Lokal, Build & Aturan Deployment Vercel](#48-menjalankan-lokal-build--aturan-deployment-vercel)
   - [4.9 Panduan Pemeliharaan & Troubleshooting](#49-panduan-pemeliharaan--troubleshooting)

---

## 1. Gambaran Umum Aplikasi

**Nilai Sumatif** adalah aplikasi web *mobile-first* (PWA) untuk mengelola penilaian akhir periode ujian (SAS / SAT / STS / PAS / PAT) secara kolaboratif antara **Admin**, **Guru Mata Pelajaran**, **Wali Kelas**, dan **Panitia**.

Kemampuan utama aplikasi:
- **Login cepat tanpa email/password** menggunakan pilihan nama + **PIN 4 digit** (dengan proteksi kunci otomatis setelah 5x salah PIN).
- **Pemisahan komponen nilai**: **RT** (Rata-rata Tugas), **RPH** (Rata-rata Penilaian Harian), dan **SAS** (atau kode periode sesuai pengaturan, misalnya **SAT**/**STS**).
- **Perhitungan otomatis** Nilai Akhir, status Kelengkapan, dan daftar siswa **Remidi** berdasarkan KKM masing-masing mata pelajaran.
- **Impor massal** langsung tempel (copy-paste TSV) dari Excel/Spreadsheet untuk data siswa + nilai ujian, guru, pemetaan mengajar, dan mata pelajaran.
- **Ekspor Leger ke Excel (`.xlsx`)** lengkap dengan 3 lembar kerja (*Leger Nilai Akhir*, *Rincian Nilai*, dan *Daftar Remidi*).
- **Pengingat WhatsApp otomatis/terjadwal** ke Guru, Wali Kelas, dan Admin melalui **WAHA** (via Supabase Edge Function).

---

## 2. Bagian 1 — Panduan Pengguna (Guru, Wali Kelas & Panitia)

### 2.1 Peran Pengguna & Hak Akses

| Peran | Akses Menu | Edit RT & RPH | Edit SAS | Akses Admin |
| :--- | :--- | :--- | :--- | :--- |
| **Guru** | Dasbor, Input Nilai, Leger | Ya, khusus mapel & kelas yang diampu **saat Input Dibuka** | Tidak | Tidak |
| **Guru + Wali Kelas** | Dasbor, Input Nilai, Leger, Kelengkapan | - Saat **Input Dibuka**: mapel yang diampu<br>- Saat **Input Ditutup**: seluruh mapel reguler di kelas binaannya | Tidak | Tidak |
| **Panitia** | Dasbor, Input Nilai (baca), Leger, Kelengkapan, Admin (Hanya Baca) | Tidak (Mode Hanya Baca) | Tidak | Ya (**Hanya Baca**) |
| **Admin** | Semua menu penuh | Ya (semua kelas & mapel reguler) | Ya (semua mapel) | Ya (**Penuh**) |

> **Catatan Mata Pelajaran `Hanya SAS`:** Untuk mata pelajaran khusus yang ditandai **Hanya SAS** (contoh: ujian praktik/P2AT/ekstra tertentu), kolom `RT` dan `RPH` tidak digunakan. Guru dan Wali Kelas tidak mengedit kolom tersebut; nilai hanya diisi oleh Admin atau melalui impor SAS.

---

### 2.2 Cara Masuk (Login) & Keamanan PIN

1. Buka URL aplikasi di browser HP atau komputer.
2. **Untuk Guru, Wali Kelas & Panitia:**
   - Pada perangkat **HP**: ketuk dropdown **Pilih Nama Pengguna**, lalu pilih nama Anda.
   - Pada perangkat **Laptop/Desktop**: ketik nama atau kelas wali di kotak pencarian, lalu klik nama Anda.
   - Masukkan **PIN 4 digit** menggunakan keypad angka di layar atau keyboard fisik. Sistem otomatis memproses login setelah digit ke-4 ditekan.
3. **Untuk Admin:**
   - Nama akun Admin sengaja tidak ditampilkan pada daftar pengguna umum.
   - Klik tombol **Admin** (ikon perisai) di pojok kanan atas bilah navigasi (navbar), pilih akun Admin, lalu masukkan **PIN 4 digit**.
4. **Proteksi Salah PIN:**
   - Jika salah memasukkan PIN sebanyak **5 kali berturut-turut**, akun akan **otomatis terkunci** (`[Terkunci]`).
   - Hubungi **Admin** untuk membuka kunci akun dan mereset PIN Anda.
5. **Masa Berlaku Sesi:**
   - Sesi login aktif selama **12 jam** sejak masuk. Setelah habis, cukup pilih nama dan masukkan PIN kembali.

---

### 2.3 Memasang Aplikasi di HP / Desktop (PWA)

Aplikasi ini mendukung mode **Progressive Web App (PWA)** sehingga dapat dipasang di layar utama seperti aplikasi native:
- **Android / Chrome Desktop:** Jika muncul tombol **Pasang Aplikasi** di bilah atas, ketuk lalu konfirmasi *Install*.
- **iPhone / iPad (Safari):** Ketuk tombol **Pasang di HP** untuk melihat panduan (*Share → Tambah ke Layar Utama*).
- Saat koneksi internet terputus, banner peringatan kuning akan muncul di bawah layar agar Anda tidak kehilangan data saat input nilai.

---

### 2.4 Navigasi Menu & Halaman

Setelah masuk, navigasi tersedia di **sidebar kiri** (layar besar) dan **bilah bawah** (HP), serta mendukung tombol **Back** browser/HP:

| Menu | Alamat URL | Fungsi Utama |
| :--- | :--- | :--- |
| **Dasbor** | `/dasbor` | Ringkasan progres RT/RPH, SAS, Nilai Akhir, jumlah remidi, grafik/daftar progres per mapel, dan ringkasan kelas wali (jika Wali Kelas). |
| **Input Nilai** | `/input` | Menampilkan kartu kelas & mata pelajaran yang Anda ampu (atau kelas binaan untuk Wali Kelas). Klik kartu untuk masuk ke lembar input (`/input?kelas=...&mapelId=...`). |
| **Leger** | `/leger` | Melihat tabel nilai gabungan satu kelas per siswa & mapel, tab **Daftar Remidi**, serta tombol **Ekspor Excel**. |
| **Kelengkapan** *(Cek Nilai)* | `/kelengkapan` | Matriks kelas × mata pelajaran untuk memantau guru mana yang sudah/belum tuntas mengisi nilai (khusus Wali Kelas, Panitia, Admin). |
| **Admin** | `/admin` | Panel pengelolaan master data, impor Excel TSV, akun pengguna, WAHA, dan profil sekolah (Admin penuh / Panitia baca saja). |

---

### 2.5 Cara Mengisi Nilai (RT, RPH, SAS)

1. Buka menu **Input Nilai**, lalu klik kartu **Kelas + Mata Pelajaran** yang berstatus dapat diedit.
   - Pada layar HP, kartu ditampilkan **2 kolom per baris** agar ringkas dan cepat dipindai.
2. Pada halaman input nilai:
   - Gunakan kotak pencarian nama siswa atau filter cepat: **Semua**, **Belum Lengkap**, atau **Remidi**.
   - Ketik nilai berupa **bilangan bulat `0` sampai `100`**. Kosongkan isi kotak jika ingin menghapus/mengosongkan nilai.
   - **Simpan Otomatis (*Auto-Save*):** Nilai otomatis tersimpan beberapa saat setelah Anda berhenti mengetik atau berpindah kolom/baris (ditandai indikator proses/centang).
   - Pada keyboard komputer, tekan **Enter** atau panah atas/bawah untuk berpindah cepat antar baris siswa.
3. Sebelum kembali ke daftar kartu, tekan tombol **Kembali** di pojok kiri atas (atau tombol *Back* HP). Sistem memastikan seluruh perubahan yang sedang diproses tersimpan terlebih dahulu.

---

### 2.6 Rumus Nilai Akhir, KKM & Status Remidi

Aplikasi menghitung **Nilai Akhir** dan status **Remidi** secara seragam di server, tampilan web, database, dan file ekspor Excel:

1. **Mata Pelajaran Reguler (`Hanya SAS = Tidak`):**
   - **Kelengkapan Input:** Dianggap lengkap apabila **`RT` dan `RPH` sudah terisi** (tidak kosong).
   - **Nilai Akhir:** Dihitung apabila **`SAS`, `RT`, dan `RPH` ketiganya sudah terisi**:
     $$\text{Nilai Akhir} = \text{round}\left(\frac{\text{SAS} + \text{RT} + \text{RPH}}{3}\right)$$
     *(Pembulatan standar ke bilangan bulat terdekat).*
   - Jika salah satu dari `SAS`, `RT`, atau `RPH` masih kosong, Nilai Akhir bernilai kosong (`-`).

2. **Mata Pelajaran Khusus (`Hanya SAS = Ya`):**
   - **Kelengkapan Input:** Dianggap lengkap apabila **`SAS` sudah terisi**.
   - **Nilai Akhir:** Langsung mengambil nilai `SAS` (`Nilai Akhir = SAS`).

3. **Status Remidi:**
   - Siswa dinyatakan **Remidi** pada suatu mata pelajaran apabila **Nilai Akhir sudah terbentuk dan nilainya kurang dari KKM** (`Nilai Akhir < KKM`).
   - Jika `Nilai Akhir >= KKM`, status siswa adalah **Tuntas**.

4. **Kode Singkat Periode Ujian:**
   - Kolom ujian di aplikasi menyesuaikan **Judul Periode / Jenis Ujian** pada Profil Sekolah (misalnya: *Sumatif Akhir Semester* → `SAS`, *Sumatif Akhir Tahun* → `SAT`, *Sumatif Tengah Semester* → `STS`, *Penilaian Akhir Tahun* → `PAT`, *Penilaian Akhir Semester* → `PAS`).

---

### 2.7 Leger Kelas, Daftar Remidi & Ekspor Excel

1. Buka menu **Leger** (`/leger`).
2. Pilih kelas pada dropdown kelas di bagian atas.
   - **Guru biasa** hanya melihat mata pelajaran yang diampu di kelas tersebut.
   - **Wali Kelas** melihat seluruh mata pelajaran di kelas binaannya.
   - **Panitia & Admin** dapat memilih seluruh kelas dan melihat semua mata pelajaran.
3. Terdapat 2 sub-tab:
   - **Leger Nilai:** Tabel seluruh siswa beserta Nilai Akhir tiap mapel. Klik salah satu sel nilai untuk melihat rincian (`SAS`, `RT`, `RPH`, `Nilai Akhir`, `KKM`) — dan mengeditnya langsung apabila akun Anda berwenang.
   - **Daftar Remidi:** Daftar siswa yang nilainya di bawah KKM, dapat difilter per mata pelajaran.
4. Klik tombol **Ekspor Excel** untuk mengunduh file `Leger_Nilai_<Kelas>.xlsx` berisi 3 sheet:
   - **Sheet 1 (`Leger <Kelas>`):** Rekap Nilai Akhir semua mapel + jumlah mapel terisi per siswa.
   - **Sheet 2 (`Rincian Nilai`):** Detail per siswa × mapel (`SAS/SAT`, `RT`, `RPH`, `Nilai Akhir`, `KKM`, dan Keterangan `Tuntas` / `Remidi` / `Belum Lengkap`).
   - **Sheet 3 (`Daftar Remidi`):** Khusus daftar siswa yang perlu remidi beserta nilai akhir dan KKM-nya.

---

### 2.8 Matriks Kelengkapan Nilai

Menu **Kelengkapan** menampilkan tabel silang **Kelas × Mata Pelajaran**:
- Menampilkan status tiap sel apakah nilai sudah **Lengkap** atau masih ada siswa yang **Belum** terisi, beserta nama guru pengampunya.
- Memudahkan Wali Kelas dan Panitia memantau mata pelajaran apa yang masih tertinggal di kelas tertentu, lalu langsung membuka Leger kelas terkait.

---

## 3. Bagian 2 — Panduan Operator & Admin

### 3.1 Penyiapan Awal (Bootstrap Pertama Kali)

Saat aplikasi dibuka pertama kali pada database baru:
1. Pastikan Supabase sudah terhubung dan skema `supabase/schema.sql` telah dijalankan di **Supabase SQL Editor**.
2. Jika belum ada satu pun akun Admin, aplikasi otomatis menampilkan **Setup Guide**:
   - Isi **Nama Admin**, **Nomor WhatsApp** (opsional), dan **PIN 4 digit**.
   - Centang opsi **Muat kelas (7A–9B) & mapel default** jika ingin langsung membuat data kelas/mapel awal.
   - Klik buat akun Admin untuk langsung masuk ke dasbor.

---

### 3.2 Siklus Kerja Operasional Tiap Periode Ujian

Agar proses pengumpulan nilai berjalan tertib, ikuti urutan operasional berikut:

1. **Fase Persiapan (Admin)**
   - Atur **Profil Sekolah** (`Nama Aplikasi`, `Nama Sekolah`, `Judul Periode Ujian`, dan `Logo`).
   - Pastikan daftar **Kelas** dan **Mata Pelajaran** (beserta KKM dan status *Hanya SAS*) sudah sesuai.
   - Impor atau perbarui **Akun Guru/Wali Kelas/Panitia** dan **Pemetaan Mengajar** (Guru–Kelas–Mapel).
   - Impor daftar **Siswa & Nilai SAS/SAT** (boleh dilakukan di awal maupun menyusul setelah koreksi ujian selesai; nilai `RT`/`RPH` yang sudah diisi guru tidak akan tertimpa).
2. **Fase Input Guru (`Input Dibuka`)**
   - Pastikan saklar di Panel Admin dalam status **Input Dibuka**.
   - Guru mata pelajaran mengisi nilai `RT` dan `RPH` masing-masing.
   - Admin/Panitia memantau progres via menu **Kelengkapan** dan mengirim **Pengingat WhatsApp WAHA** kepada guru yang belum lengkap.
3. **Fase Verifikasi Wali Kelas (`Input Ditutup`)**
   - Setelah batas waktu guru selesai, klik **Tutup Input Nilai**.
   - Guru mapel tidak lagi bisa mengubah nilai, namun **Wali Kelas** kini mendapatkan akses untuk melengkapi/memperbaiki nilai RT & RPH di kelas binaannya.
4. **Fase Finalisasi & Leger**
   - Setelah seluruh sel di menu **Kelengkapan** penuh 100%, kirim kabar kelengkapan ke Wali Kelas via WAHA dan unduh **Leger Excel** per kelas.

---

### 3.3 Kontrol Buka / Tutup Input Nilai

Di bagian atas menu **Admin**, terdapat banner kontrol utama:
- **Status DIBUKA** (tombol kuning *Tutup Input Nilai*):
  - **Guru** dapat mengisi/mengedit `RT` & `RPH` pada kelas dan mapel yang diampunya.
  - **Wali Kelas** (jika tidak mengampu mapel tertentu) hanya bisa memantau mapel lain.
- **Status DITUTUP** (tombol hijau *Buka Input Nilai*):
  - **Guru mapel biasa** terkunci (tidak dapat mengubah nilai).
  - **Wali Kelas** dapat mengedit `RT` & `RPH` untuk semua mapel reguler di kelasnya sendiri guna percepatan penyelesaian leger/rapor.
  - **Admin** tetap selalu dapat mengedit semua komponen nilai (`SAS`, `RT`, `RPH`) kapan saja.

---

### 3.4 Panduan 7 Sub-Menu Panel Admin

Menu **Admin** memiliki 7 sub-tab:

1. **Impor TSV:** Impor massal data dari Excel/Google Sheets (lihat detail format di Bagian 3.5).
2. **Data Siswa:**
   - Tambah siswa satu per satu, cari, filter per kelas, ubah nama/pindah kelas.
   - **Hapus vs Arsip:** Jika siswa **belum memiliki nilai**, siswa dihapus permanen. Jika **sudah memiliki nilai**, siswa otomatis **diarsipkan** (`aktif = false`) agar riwayat nilai aman, dan dapat dipulihkan lewat tombol **Tampilkan Arsip → Pulihkan**.
3. **Kelas & Mapel:**
   - Tambah/edit/arsipkan kelas beserta nomor urut tampil.
   - Tambah/edit/arsipkan mata pelajaran beserta **Urutan**, **KKM (0–100)**, dan centang **Hanya SAS**.
   - Tombol cepat **Muat Data Default** (kelas 7A–9B & 12 mapel default) jika master masih kosong.
4. **Akun Guru:**
   - Tambah/edit akun dengan peran `guru`, `panitia`, atau `admin`, kelas wali (opsional), nomor WhatsApp, dan PIN awal 4 digit.
   - Aktif/nonaktifkan akun, buka kunci akun terkunci, reset PIN, atau hapus akun (sistem mencegah penghapusan akun yang sedang dipakai atau Admin aktif terakhir).
5. **Pemetaan Guru:**
   - Menentukan pasangan **Guru + Kelas + Mata Pelajaran**.
   - Dilengkapi filter kelas, pencarian nama guru/mapel, edit, dan hapus pemetaan.
6. **WhatsApp WAHA:** Mengirim pengingat, ringkasan, dan broadcast pesan WA (lihat Bagian 3.8).
7. **Profil Sekolah:** Mengubah identitas aplikasi, sekolah, periode ujian, dan logo/favicon tab (lihat Bagian 3.7).

---

### 3.5 Panduan Lengkap Impor Data TSV (Salin dari Excel)

Fitur impor menerima teks **TSV (Tab-Separated Values)** — cukup **blok tabel di Excel/Google Sheets (termasuk baris judul kolom di baris pertama) → `Ctrl+C` → tempel (`Ctrl+V`)** ke kotak impor. Tersedia tombol **Muat Contoh** di aplikasi untuk melihat template langsung.

#### A. Impor Siswa & Nilai SAS/SAT
- **Kolom wajib:** Kolom 1 = `Kelas`, Kolom 2 = `Nama Siswa`.
- **Kolom opsional (Kolom 3 dst.):** Nama-nama Mata Pelajaran (harus sama persis dengan nama mapel yang terdaftar). Nilai di kolom ini akan disimpan ke kolom **`SAS`**.
- **Opsi `Buat kelas otomatis jika belum ada`:** Jika dicentang, kelas baru di file Excel langsung dibuat otomatis.
- **Keamanan data:** Impor ini **hanya memperbarui `SAS`** — nilai **`RT` dan `RPH` yang sudah diisi guru tetap aman dan tidak tertimpa**.

Contoh:
```text
Kelas	Nama Siswa	PAI	Matematika	B. Indonesia	P2AT
7A	Ahmad Fauzi	84	78	82	88
7A	Siti Aminah	90	72	85	91
```

#### B. Impor Data Guru & Staf
- **Kolom:** `Nama` | `Nomor WA` | `PIN Awal` *(4 digit)* | `Peran` *(`guru` / `panitia` / `admin`)* | `Kelas Wali` *(kosongkan jika bukan wali kelas)*.
- **Opsi `Timpa PIN akun yang sudah ada`:** Biarkan **tidak dicentang** saat memperbarui data guru lama agar PIN pribadi guru tidak ikut tertimpa.

Contoh:
```text
Nama	Nomor WA	PIN Awal	Peran	Kelas Wali
Ust. Budi Santoso	081234567890	1234	guru	7A
Ustd. Siti Rahma	081298765432	4321	guru	7B
```

#### C. Impor Pemetaan Mengajar
- **Kolom:** `Guru` *(nama persis sesuai Akun Guru)* | `Kelas` | `Mapel`.
- **Opsi `Ganti seluruh pemetaan lama`:** Centang hanya jika ingin mereset ulang seluruh jadwal pemetaan tahun/semester baru; jika tidak dicentang, pemetaan baru hanya ditambahkan.

Contoh:
```text
Guru	Kelas	Mapel
Ust. Budi Santoso	7A	Matematika
Ust. Budi Santoso	7B	Matematika
```

#### D. Impor Mata Pelajaran
- **Kolom:** `Nama Mapel` | `KKM` *(0–100, default 75)* | `Hanya SAS/SAT` *(`Ya` / `Tidak`)* | `Urutan` *(angka)*.
- **Opsi `Perbarui KKM & pengaturan jika mapel sudah ada`:** Mengizinkan pembaruan KKM/urutan massal tanpa membuat mapel duplikat.

---

### 3.6 Membuka Akun Terkunci & Reset PIN

Jika ada guru yang salah memasukkan PIN 5 kali:
1. Masuk sebagai **Admin** → buka tab **Admin** → sub-tab **Akun Guru**.
2. Akun yang terkunci ditandai label **Terkunci** (ikon gembok merah).
3. Klik **Buka Kunci** (langsung mengaktifkan akun dengan PIN sebelumnya) **atau** klik **Reset PIN**, masukkan 4 digit PIN baru (misalnya `1234`), lalu simpan — membuka kunci sekaligus mengatur ulang PIN.

---

### 3.7 Pengaturan Profil Sekolah, Nama Aplikasi & Logo Tab

Pada sub-tab **Profil Sekolah**:
- **Nama Aplikasi:** Tampil di header, sidebar, halaman login, dan judul tab browser.
- **Nama Sekolah:** Tampil di bawah nama aplikasi, judul tab browser, dan isi pesan pengingat WAHA.
- **Judul Periode / Jenis Ujian:** Misalnya *Sumatif Akhir Semester* atau *Sumatif Akhir Tahun*. Sistem otomatis menyingkat kode kolom ujian (`SAS`, `SAT`, `STS`, dll.) dengan pratinjau langsung.
- **Logo Aplikasi & Favicon Tab:**
  - Bisa **Unggah Logo** (PNG/JPG/WebP, otomatis diperkecil ke max `192px` PNG oleh browser) atau menempel **URL gambar `https://...`**.
  - Setelah klik **Simpan Profil Sekolah**, logo langsung muncul di header aplikasi, halaman login, serta **ikon tab browser (favicon)** dan disimpan di cache browser agar tidak berkedip saat halaman di-*reload*.

---

### 3.8 Notifikasi & Broadcast WhatsApp (WAHA)

Pada sub-tab **WhatsApp WAHA**:
1. Pastikan kolom **Edge Function** sesuai dengan nama fungsi WAHA yang aktif di Supabase (misalnya `waha` atau `waha-notify`), lalu klik **Simpan** bila diubah.
2. Pilih salah satu dari **4 mode pengiriman**:
   - **Pengingat Guru:** Otomatis mendeteksi guru yang masih memiliki kelas/mapel reguler belum lengkap RT/RPH-nya, lalu menyusun daftar rincian kekurangan tiap guru.
   - **Kabar Wali Kelas:** Otomatis memilih Wali Kelas yang seluruh mapel di kelas binaannya sudah lengkap 100% agar segera mengecek leger dan remidi.
   - **Ringkasan Admin:** Mengirim ringkasan progres kelengkapan per kelas ke seluruh akun berstatus `Admin`.
   - **Broadcast Manual:** Kirim pengumuman bebas dengan pilihan filter penerima (`Semua Akun Aktif`, `Hanya Guru`, `Hanya Wali Kelas`, atau `Guru Belum Lengkap Input`). Mendukung variabel templat **`{nama}`** dan **`{kelas_wali}`**. Setelah mengetik pesan, klik **Terapkan ke Pratinjau Penerima**.
3. **Pratinjau & Edit Sebelum Kirim:**
   - Periksa daftar penerima, centang/hapus centang penerima tertentu, dan ubah isi pesan individual jika diperlukan.
   - Nomor HP otomatis dinormalisasi (`0812...` → `62812...`, atau format Chat ID `@c.us` / `@g.us` / `@lid`).
   - Klik **Kirim Pesan Terpilih**. Jika ada yang gagal karena kendala jaringan/WAHA, tersedia tombol **Kirim Ulang yang Gagal** serta **Riwayat Pengiriman (50 log terakhir)** di bagian bawah.

---

## 4. Bagian 3 — Dokumentasi Teknis (Developer & Maintenance)

### 4.1 Arsitektur Sistem & Tech Stack

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Lucide Icons + `vite-plugin-pwa` (Workbox offline asset caching).
- **Ekspor Spreadsheet:** `xlsx` (SheetJS), dimuat secara dinamis (*lazy dynamic import*) hanya saat tombol ekspor ditekan.
- **Backend API:** Express 4 (`server/app.ts`) berjalan sebagai **Vercel Serverless Function** melalui entrypoint `api/index.ts` (di-*pin* pada region Singapura `sin1`), dan dibungkus server lokal `scripts/dev.ts` saat mode pengembangan di port `3000`.
- **Database:** Supabase PostgreSQL (`@supabase/supabase-js`) dengan *Service Role Key* di sisi server.
- **WhatsApp Gateway:** Supabase Edge Function (Deno) yang meneruskan request ke server **WAHA**.

```text
[Browser / PWA]
   │  (Cookie HttpOnly + Bearer token + SWR Cache)
   ▼
[Vercel CDN (dist/)]  ── /api/* ──▶  [Vercel Function: api/index.ts (sin1)]
                                            │
                                            ├──▶ [Supabase PostgreSQL (smf_*)]
                                            └──▶ [Supabase Edge Function (WAHA)] ──▶ [WAHA Server]
```

---

### 4.2 Struktur Direktori Penting

```text
├── api/
│   └── index.ts                  # Entrypoint Vercel Serverless Function (memanggil createApiApp)
├── scripts/
│   └── dev.ts                    # Server dev lokal port 3000 (Express API + Vite middleware)
├── server/
│   ├── app.ts                    # Definisi seluruh Express routes, auth middleware & logika bisnis
│   ├── calculations.ts           # Rumus Nilai Akhir, kelengkapan, remidi & validasi skor 0-100
│   ├── crypto.ts                 # Hashing PIN (scrypt) & token sesi (HMAC-SHA256 + timingSafeEqual)
│   ├── dataBridge.ts             # Layer akses Supabase + paginasi 1000 baris + TTL cache profil/pengaturan
│   ├── supabaseClient.ts         # Inisialisasi client Supabase Admin & cek status sistem
│   └── waha.ts                   # Normalisasi nomor WA/chatId & pemanggilan Edge Function WAHA
├── src/
│   ├── App.tsx                   # Router History API, guard peran, branding sync & skeleton boot
│   ├── types.ts                  # Kontrak tipe TypeScript bersama Frontend & Backend
│   ├── lib/
│   │   ├── api.ts                # Fetch wrapper, SWR cache, deduplikasi GET & auto-invalidation
│   │   ├── examLabel.ts          # Parser kode singkat periode ujian (SAS/SAT/STS/PAT/PAS)
│   │   └── excelExport.ts        # Generator .xlsx (dynamic import('xlsx'))
│   └── components/
│       ├── LoginScreen.tsx       # Halaman login Guru/Panitia + modal Admin di navbar
│       ├── SetupGuideScreen.tsx  # Panduan setup DB & bootstrap Admin pertama
│       ├── DashboardView.tsx     # Ringkasan progres & kartu wali kelas
│       ├── TeacherHomeView.tsx   # Daftar kartu penugasan mengajar (2 kolom di mobile)
│       ├── GradeInputView.tsx    # Lembar input nilai auto-save + navigasi keyboard
│       ├── LegerRemidiView.tsx   # Leger kelas, tab remidi, edit modal & ekspor Excel
│       ├── CompletenessView.tsx  # Matriks kelengkapan kelas x mapel
│       ├── AdminHubView.tsx      # Hub Admin 7 sub-tab
│       ├── AdminImportPanel.tsx  # Parser & pengirim impor TSV
│       ├── AdminWahaPanel.tsx    # Panel notifikasi WAHA + pratinjau + log
│       ├── PWAInstallButton.tsx  # Tombol pasang PWA & indikator offline
│       └── ToastProvider.tsx     # Sistem notifikasi toast
├── supabase/
│   └── schema.sql                # DDL seluruh tabel, indeks, view & kebijakan RLS
├── public/                       # Ikon PWA default (icon.svg, apple-touch-icon, pwa-*.png)
├── index.html                    # HTML entry + inline script sinkronisasi branding cache (0ms)
├── vite.config.ts                # Konfigurasi Vite + Tailwind + VitePWA
└── vercel.json                   # Konfigurasi build, rewrites SPA/API, includeFiles & region sin1
```

---

### 4.3 Konfigurasi Environment Variables

Definisikan variabel berikut di Vercel Project Settings (Production/Preview) atau `.env` lokal:

| Variabel | Wajib | Keterangan |
| :--- | :---: | :--- |
| `SUPABASE_URL` | Ya | URL proyek Supabase (mis. `https://xxxx.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Ya | Kunci `service_role` Supabase (hanya dipakai di backend, jangan pernah terekspos ke frontend `VITE_*`). |
| `SESSION_SECRET` | **Sangat Dianjurkan** (Wajib di Vercel) | String acak panjang (min. 32 karakter) untuk menandatangani token sesi HMAC. Jika tidak diset di lingkungan serverless multi-instance, cold start instance baru akan membuat token sesi lama tidak valid. |
| `SUPABASE_WAHA_FUNCTION` | Opsional | Nama default Edge Function WAHA di Supabase (bawaan kode: `waha`; dapat ditimpa dari UI Admin Pengaturan WAHA). |

---

### 4.4 Skema Database Supabase (`smf_*`)

Seluruh tabel menggunakan prefix **`smf_`** agar aman berbagi satu proyek Supabase dengan aplikasi lain:

| Objek DB | Jenis | Fungsi & Catatan Penting |
| :--- | :---: | :--- |
| `smf_kelas` | Tabel | Master kelas (`nama` unik, `urutan`, `aktif`). Di-cascade saat rename `nama` ke siswa/pemetaan. |
| `smf_mapel` | Tabel | Master mapel (`nama` unik, `urutan`, `kkm` 0–100, `hanya_sas`, `aktif`). |
| `smf_profiles` | Tabel | Akun `admin`, `guru`, `panitia`; menyimpan `pin_hash` (`salt:scrypt`), `gagal_login`, `terkunci`, `kelas_wali`, `nomor_wa`. |
| `smf_siswa` | Tabel | Daftar siswa (`unique (kelas, nama)`), mendukung arsip lunak (`aktif = false`) jika sudah punya nilai. |
| `smf_guru_mapel` | Tabel | Pemetaan many-to-many `(guru_id, kelas, mapel_id)`. |
| `smf_nilai` | Tabel | Skor per `(siswa_id, mapel_id)`: `sas`, `rt`, `rph` (`0..100` atau `null`), `diubah_pada`, `diubah_oleh`. |
| `smf_pengaturan` | Tabel | Baris tunggal `id = 1`: `input_dibuka`, `nama_sekolah`, `judul_sumatif`, `nama_app`, `logo_url`, `waha_function_name`. |
| `smf_wa_logs` | Tabel | Log riwayat pengiriman WA (`pengingat`, `wali_lengkap`, `ringkasan`, `broadcast`) beserta status `terkirim`/`gagal`. |
| `smf_v_nilai_akhir` | View | Perhitungan `nilai_akhir`, `remidi`, dan `input_lengkap` di level SQL (dengan `security_invoker = true`). |
| `smf_v_kelengkapan_kelas_mapel` | View | Agregasi progres RT/RPH, SAS, dan Nilai Akhir per pasangan `kelas × mapel`. |

> **Keamanan RLS:** Seluruh tabel mengaktifkan **Row Level Security (RLS)** dengan policy hanya mengizinkan akses penuh untuk `auth.role() = 'service_role'`. Akses klien publik (`anon`) ke tabel tertutup; semua permintaan melewati validasi API Express di backend.

---

### 4.5 Kontrak Integrasi Supabase Edge Function WAHA

Backend (`server/waha.ts`) memanggil `supabase.functions.invoke(slug, { body })` dengan payload JSON:
```json
{
  "target": "6281234567890",
  "message": "Isi pesan teks..."
}
```
*(Mendukung juga field opsional `url`, `image`, `file`, dan `filename` bila dikembangkan untuk lampiran gambar/infografis).*

Edge Function di Supabase diharapkan:
1. Menormalisasi `target` menjadi format Chat ID WAHA (`@c.us`, `@g.us`, `@lid`, `@newsletter`).
2. Meneruskan ke API WAHA (`/api/sendText` atau `/api/sendImage`) menggunakan `WAHA_URL`, `WAHA_API_KEY`, dan `WAHA_SESSION` pada secrets Supabase.
3. Mengembalikan respons JSON:
   ```json
   {
     "success": true,
     "type": "text",
     "target": "6281234567890@c.us",
     "httpStatus": 200,
     "waha": {}
   }
   ```
   *(Jika `success === false` atau HTTP non-2xx, aplikasi membaca `error` / `waha.message` dan mencatatnya ke `smf_wa_logs`).*

---

### 4.6 Arsitektur Performa, Routing & Caching

Untuk menjaga aplikasi tetap ringan di jaringan seluler dan efisien terhadap kuota database:

1. **Client SWR Cache (`src/lib/api.ts`):**
   - `apiFetchCached` menampilkan data dari `responseCache` secara instan (tanpa loading skeleton ulang saat berpindah tab), melakukan *deduplikasi* request GET yang bersamaan (`inFlightGets`), dan menyegarkan di latar belakang jika usia cache > 5 detik (`DEFAULT_STALE_MS`).
   - Mutasi (`POST`/`PATCH`/`DELETE`) via `apiFetch` **otomatis menginvalidasi cache** endpoint terkait (misalnya simpan nilai menginvalidasi `/api/nilai`, `/api/dasbor`, `/api/guru/assignments`, `/api/leger`, `/api/remidi`, `/api/kelengkapan`).
2. **Routing & Code Splitting (`src/App.tsx`):**
   - Navigasi memakai **HTML5 History API** (`/dasbor`, `/input`, `/leger`, `/kelengkapan`, `/admin`) lengkap dengan event `popstate` untuk dukungan tombol Back fisik di Android/browser.
   - Halaman berat (`LegerRemidiView`, `CompletenessView`, `AdminHubView`) di-load secara *lazy* (`React.lazy` + `Suspense`), dan library `xlsx` (~700 KB) di-import dinamis hanya saat pengguna menekan **Ekspor Excel**.
3. **Branding & Boot Cepat (`index.html` + `src/App.tsx`):**
   - `/api/system/status` dan `/api/me` dijalankan paralel saat boot, diiringi skeleton shell (bukan layar putih kosong).
   - Snapshot branding disimpan di `localStorage` (`ns_branding_v1`) dan diterapkan oleh script sinkron di `<head>` `index.html` sebelum render pertama agar judul tab & favicon kustom tidak berkedip kembali ke default saat reload.
4. **Backend Scoping & TTL Cache (`server/dataBridge.ts` & `server/app.ts`):**
   - Query `/api/dasbor`, `/api/guru/assignments`, `/api/remidi`, dan `/api/kelengkapan` membatasi pengambilan data siswa dan nilai (`dbListSiswaByKelasList` + `dbListNilai({ siswaIds })`) khusus untuk kelas yang relevan bagi peran `guru`/wali kelas.
   - `dbGetPengaturan()` (TTL 10 detik) dan `dbFindProfileByIdCached()` di `requireAuth` (TTL 15 detik) mengurangi query berulang ke Supabase dan langsung diinvalidasi saat ada perubahan pengaturan, edit/hapus profil, atau lockout login.

---

### 4.7 Referensi Endpoint API

#### Sistem & Autentikasi
| Method | Endpoint | Akses | Fungsi |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/system/status` | Publik | Cek konfigurasi Supabase, kesiapan skema, keberadaan Admin & branding pengaturan. |
| `POST` | `/api/system/bootstrap-admin` | Publik *(saat belum ada Admin)* | Membuat akun Admin pertama & opsional seed kelas/mapel default. |
| `GET` | `/api/auth/users` | Publik | Daftar ringkas akun aktif untuk pemilih login (tanpa rahasia/PIN). |
| `POST` | `/api/auth/login` | Publik | Verifikasi PIN 4 digit (`scrypt`), lockout 5x gagal, terbitkan cookie `HttpOnly` + Bearer token. |
| `POST` | `/api/auth/logout` | Publik | Hapus cookie sesi. |
| `GET` | `/api/me` | Terautentikasi | Mengambil profil sesi aktif & pengaturan terbaru. |

#### Operasional Nilai, Leger & Kelengkapan
| Method | Endpoint | Akses | Fungsi |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/kelas`, `/api/mapel` | Terautentikasi | Daftar kelas & mapel aktif. |
| `GET` | `/api/dasbor` | Terautentikasi | Ringkasan progres nilai & kelas wali (terskoping sesuai peran). |
| `GET` | `/api/guru/assignments` | Terautentikasi | Daftar kartu Kelas × Mapel untuk menu Input Nilai. |
| `GET` | `/api/nilai?kelas=...&mapelId=...` | Terautentikasi | Lembar nilai siswa per kelas & mapel beserta flag izin edit (`can_edit_sas`, `can_edit_rt_rph`). |
| `PATCH` | `/api/nilai` | Guru/Wali/Admin *(sesuai aturan buka/tutup)* | Simpan satu baris/sel nilai (`sas`, `rt`, `rph`) dan kembalikan hasil hitung `nilai_akhir` & `remidi`. |
| `GET` | `/api/leger?kelas=...` | Terautentikasi | Matriks leger kelas sesuai hak akses mapel. |
| `GET` | `/api/remidi` | Terautentikasi | Daftar nilai di bawah KKM (opsional filter `kelas` & `mapelId`). |
| `GET` | `/api/kelengkapan` | Wali Kelas / Panitia / Admin | Matriks kelengkapan Kelas × Mapel. |

#### Administrasi (`/api/admin/*`)
| Method | Endpoint | Akses | Fungsi |
| :---: | :--- | :--- | :--- |
| `PATCH` | `/api/admin/pengaturan` | Admin | Ubah saklar `input_dibuka`, profil sekolah, judul ujian, logo, dan nama Edge Function WAHA. |
| `POST` | `/api/admin/seed-defaults` | Admin | Muat kelas 7A–9B dan 12 mapel default. |
| `GET/POST/PATCH/DELETE` | `/api/admin/kelas`, `/api/admin/mapel`, `/api/admin/profiles`, `/api/admin/mappings`, `/api/admin/siswa` | GET: Admin/Panitia; Write: Admin | CRUD master data, arsip lunak & pulihkan data siswa/kelas/mapel, reset PIN & buka kunci akun. |
| `POST` | `/api/admin/import/siswa-sas`, `guru`, `pemetaan`, `mapel` | Admin | Impor massal dari hasil salin-tempel Excel TSV. |
| `POST/GET` | `/api/admin/waha/preview`, `/api/admin/waha/send`, `/api/admin/waha/logs` | Preview/Logs: Admin/Panitia; Send: Admin | Menyusun pratinjau pesan, mengirim via Edge Function WAHA & mengambil 50 log terakhir. |

---

### 4.8 Menjalankan Lokal, Build & Aturan Deployment Vercel

#### Perintah Lokal (`package.json`)
```bash
npm install        # Pasang dependensi
npm run dev        # Menjalankan server dev (tsx scripts/dev.ts) di http://localhost:3000
npm run lint       # Pengecekan tipe TypeScript (tsc --noEmit)
npm run build      # Membangun frontend produksi ke folder dist/
```

#### Aturan Penting untuk Node ESM & Vercel Serverless (`vercel.json`)
1. **Ekstensi `.js` di Import Backend:** Karena `"type": "module"` aktif di `package.json`, seluruh import relatif di dalam `api/` dan `server/` **wajib** memakai ekstensi `.js` (misalnya `import { createApiApp } from '../server/app.js'`).
2. **Jangan Buat `server.ts` di Root:** Semua logika Express berada di `server/app.ts` agar tidak terjadi konflik *directory import* `/var/task/server` vs file `/var/task/server.js` pada runtime ESM Vercel (`ERR_UNSUPPORTED_DIR_IMPORT`).
3. **Konfigurasi `vercel.json`:**
   - Memakai `"regions": ["sin1"]` (Singapura, kompatibel dengan paket Vercel Hobby untuk latensi rendah ke Indonesia & Supabase Asia Tenggara).
   - `"functions": { "api/index.ts": { "includeFiles": "supabase/schema.sql" } }` agar berkas SQL ikut terbawa untuk pemeriksaan sistem.
   - `"rewrites"` mengarahkan `/api/(.*)` ke `/api` dan rute SPA non-API ke `/index.html`.
4. **Jangan Panggil `app.listen()` di `server/app.ts`:** Ekspor fungsi `createApiApp()` (dipakai baik oleh `api/index.ts` di Vercel maupun oleh `scripts/dev.ts` untuk dev lokal port 3000).

---

### 4.9 Panduan Pemeliharaan & Troubleshooting

| Gejala / Masalah | Kemungkinan Penyebab | Solusi |
| :--- | :--- | :--- |
| **`401 (Unauthorized)` pada `/api/me` di Console saat belum login** | Kondisi normal saat pertama kali membuka aplikasi tanpa cookie sesi aktif; aplikasi otomatis menampilkan halaman login. | Tidak perlu tindakan jika aplikasi menampilkan layar login secara normal. |
| **Semua user tiba-tiba ter-logout setelah idle / deploy baru** | `SESSION_SECRET` belum diset di Environment Variables Vercel sehingga tiap cold-start membuat secret sementara baru. | Set `SESSION_SECRET` permanen di Vercel Environment Variables lalu *redeploy*. |
| **User salah PIN 5x dan muncul pesan terkunci** | Fitur keamanan lockout aktif (`gagal_login >= 5`). | Admin masuk → menu **Admin → Akun Guru** → klik **Buka Kunci** atau **Reset PIN**. |
| **Logo/nama tab baru belum berubah di browser lama** | Cache browser atau Service Worker PWA masih menyimpan aset lama. | Simpan ulang di **Admin → Profil Sekolah**, lalu lakukan *hard refresh* (`Ctrl+Shift+R`) atau tutup & buka ulang tab. |
| **Pengiriman WhatsApp WAHA gagal** | Nama Edge Function salah, rahasia `WAHA_URL`/`WAHA_API_KEY` di Supabase belum diset, sesi WAHA terputus, atau nomor WA penerima kosong/tidak valid. | Cek nama Edge Function di tab **WhatsApp WAHA**, uji fungsi di Supabase Dashboard, pastikan sesi WAHA aktif (`WORKING`), dan cek nomor WA di **Akun Guru**. |
| **Error `ERR_UNSUPPORTED_DIR_IMPORT` di log Vercel** | Import direktori tanpa nama file/ekstensi pada Node ESM (misalnya `../server` tanpa `/app.js`). | Pastikan seluruh import backend menunjuk langsung ke file dengan ekstensi `.js`. |
| **Error `TypeError` di Vercel karena `app` tidak terdefinisi** | Handler API di `api/index.ts` tidak memanggil `createApiApp()`. | Pastikan `api/index.ts` mengimpor `createApiApp` dari `../server/app.js` dan mengekspor instance Express-nya sebagai `export default app`. |
