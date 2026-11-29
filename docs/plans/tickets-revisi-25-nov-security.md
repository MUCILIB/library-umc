# Tickets: Security Hardening, Export Tracking, Naming Standardization & Absensi Scanner Simulation

Dokumen tiket berbasis hasil audit kode & sesi konfirmasi (*Grilling Round 1* disepakati).  
Struktur mengadopsi **Vertical Slicing** (mengikuti konvensi `tickets.md` repositori ini).

Kerjakan dari **frontier**: tiket yang `Blocked by`-nya sudah terpenuhi (`None` dapat langsung dikerjakan paralel atau berurutan mulai dari P0).

---

## Ticket 1: Security Hardening `POST /api/loans/request` & `POST /api/loans/direct` (Server Time Validation & XSS Sanitization)

**Prioritas:** P0 (Kritis — Business Logic & Security Vulnerability)  
**Blocked by:** None — dapat langsung dikerjakan.

**What to build:**
Validasi waktu mutlak berbasis jam server WIB (`Asia/Jakarta`) untuk `loanDate` dan `dueDate` pada peminjaman mandiri maupun peminjaman langsung, serta sanitasi input `notes` untuk mencegah Stored XSS dan manipulasi payload via intercept proxy (seperti Caido/Burp Suite).

**Acceptance criteria:**
- [x] **Kunci `loanDate` di backend (`POST /api/loans/request`):**
  - Paksa format tanggal `YYYY-MM-DD` yang valid secara kalender.
  - Bandingkan terhadap tanggal hari ini menurut jam sistem server WIB (`Asia/Jakarta`): tolak tanggal di masa lalu (`< today`) maupun di masa depan (`> today`) dengan respons HTTP `400 Bad Request`.
  - Jika `loanDate` tidak dikirim di body, isi otomatis menggunakan tanggal hari ini (WIB) dari server.
- [x] **Kunci `dueDate` tanpa celah bypass Zod:**
  - Hapus celah `if (data.loanDate && data.dueDate)` pada `createLoanSchema` sehingga `dueDate` tetap divalidasi terhadap tanggal hari ini dari server meskipun `loanDate` dihilangkan oleh proxy.
  - Pastikan selisih `dueDate - loanDate` mutlak berada pada rentang `1 <= hari <= 7` berdasarkan kalkulasi kalender WIB (bukan selisih milidetik mentah lintas timezone).
  - Terapkan validasi tanggal & rentang serupa pada `directLoanSchema` dan `LoanService.createDirectLoan`.
- [x] **Sanitasi parameter `notes` (Anti-XSS):**
  - Batasi panjang `notes` maksimal 500 karakter pada skema Zod.
  - Bersihkan tag HTML / script berbahaya (`<script>`, event handler `on*=`, dsb.) di helper sanitasi sebelum disimpan ke database dan sebelum dirender pada resi cetak HTML.
- [x] **Pengujian keamanan otomatis (`loan.service.test.ts` / `loan.controller.test.ts`):**
  - Payload manipulasi masa depan (`dueDate: "2077-12-31"`) ditolak `400`.
  - Payload manipulasi masa lalu (`loanDate: "2000-01-01"`, `dueDate: "2000-01-08"`) ditolak `400`.
  - Payload tanpa `loanDate` dengan `dueDate` melampaui 7 hari ditolak `400`.
  - Payload XSS (`notes: '<script>alert(1)</script>'`) disanitasi bersih.

**Files likely touched:**
- `library-be/src/modules/loan/validation/loan.validation.ts`
- `library-be/src/modules/loan/service/loan.service.ts`
- `library-be/src/modules/loan/controller/loan.controller.ts`
- `library-be/src/modules/loan/__tests__/loan.service.test.ts`

---

## Ticket 2: Enforce "1 Eksemplar Hanya Bisa Dipinjam Oleh 1 Orang" (Concurrency Lock & DB Partial Unique Index)

**Prioritas:** P0 (Kritis — Data Integrity & Race Condition)  
**Blocked by:** None — dapat langsung dikerjakan.

**What to build:**
Mekanisme penguncian baris transaksi PostgreSQL (`SELECT ... FOR UPDATE`), pengecualian item berstatus `pending`, auto-expire token verifikasi kedaluwarsa, serta *Partial Unique Index* di database agar satu eksemplar buku secara fisik dan matematis mustahil dipinjam atau dipesan dua pemustaka sekaligus.

**Acceptance criteria:**
- [x] **Partial Unique Index PostgreSQL (`schema.ts` + migrasi Drizzle):**
  - Tambahkan unique partial index pada tabel `loans (item_id)` dengan kondisi `WHERE status IN ('pending', 'approved', 'extended') AND deleted_at IS NULL`.
- [x] **Transaksi & Row-Level Lock (`LoanService`):**
  - Pada `requestLoan`, `createDirectLoan`, dan `approveLoan`, bungkus pengecekan item dan penulisan loan di dalam `db.transaction` dengan kunci baris `FOR UPDATE` pada baris `items`.
  - Saat `requestLoan` mencari eksemplar tersedia dari `bibliographyId` (tanpa memilih `itemId` spesifik), kecualikan item yang sudah memiliki loan aktif (`pending`, `approved`, `extended`) dengan `verificationExpiresAt > NOW()` atau sudah disetujui.
  - Tandai otomatis loan `pending` yang telah melewati batas waktu verifikasi 20 menit (`verificationExpiresAt < NOW()`) menjadi `canceled` / `expired` agar eksemplar dapat kembali dipinjam pengguna lain.
  - Tangkap galat constraint unik PostgreSQL (`23505`) menjadi pesan bisnis HTTP `400/409` yang jelas.
- [x] **Pengujian konkurensi & kolisi (`loan.service.test.ts`):**
  - Pengajuan kedua pada eksemplar yang masih `pending` (belum diverifikasi) oleh peminjam berbeda ditolak.
  - Pengajuan via `bibliographyId` otomatis memilih salinan lain yang benar-benar bebas, atau menolak jika seluruh salinan sedang `pending`/`loaned`.

**Files likely touched:**
- `library-be/src/db/schema.ts`
- `library-be/drizzle/*` (file migrasi baru)
- `library-be/src/modules/loan/service/loan.service.ts`
- `library-be/src/modules/loan/__tests__/loan.service.test.ts`

---

## Ticket 3: Pelacakan & Deteksi Status Export (`Sudah Export` vs `Belum Export`)

**Prioritas:** P1 (Tinggi)  
**Blocked by:** None — dapat langsung dikerjakan.

**What to build:**
Pelacakan status ekspor di level database (`lastExportedAt`, `exportCount`) untuk tabel `bibliographies` dan `items`, filter status ekspor pada menu Export Data, serta badge indikator visual di tabel Bibliografi & Item agar pustakawan mengetahui koleksi mana saja yang sudah dan belum ter-export.

**Acceptance criteria:**
- [x] **Skema & Migrasi Database (`schema.ts`):**
  - Tambahkan kolom `lastExportedAt` (timestamp nullable) dan `exportCount` (integer default `0`) pada tabel `bibliographies` dan `items`.
- [x] **Backend Filter & Auto-Tracking (`export.service.ts`, `export.controller.ts`):**
  - Tambahkan parameter query `exportStatus?: "all" | "exported" | "unexported"` pada endpoint `GET /api/export/bibliographies` dan `GET /api/export/items`.
  - Setelah CSV berhasil dibuat untuk baris-baris yang diekspor, perbarui atomik `lastExportedAt = NOW()` dan `exportCount = exportCount + 1` pada ID yang diekspor.
  - Pastikan endpoint list/detail bibliografi dan item mengembalikan field `lastExportedAt` & `exportCount`.
- [x] **Frontend UI (`ExportSection.tsx`, `BibliographyTable.tsx`, `ItemTable.tsx`):**
  - Tambahkan filter *"Status Export (Semua / Belum Pernah Di-export / Sudah Di-export)"* pada `ExportSection.tsx`.
  - Tampilkan badge status `Sudah Export` (beserta info waktu) atau `Belum Export` pada baris tabel Bibliografi dan Eksemplar.
- [x] **Pengujian (`export.service.test.ts`, `ExportSection.test.tsx`):**
  - Filter `unexported` hanya mengembalikan data dengan `lastExportedAt IS NULL`, lalu menandai data tersebut setelah export selesai.

**Files likely touched:**
- `library-be/src/db/schema.ts`
- `library-be/drizzle/*`
- `library-be/src/modules/export/service/export.service.ts`
- `library-be/src/modules/export/controller/export.controller.ts`
- `library-fe/src/components/dashboard/ExportSection.tsx`
- `library-fe/src/components/dashboard/bibliography/BibliographyTable.tsx`
- `library-fe/src/components/dashboard/items/ItemTable.tsx`

---

## Ticket 4: Standarisasi Naming File Export, Import, Resi, & Evidence Tanda Tangan + Paritas Kolom

**Prioritas:** P1 (Tinggi)  
**Blocked by:** Ticket 3 (beririsan di `export.controller.ts` dan `export.service.ts`).

**What to build:**
Standarisasi penamaan seluruh file unduhan & lampiran bukti menggunakan format konsisten bertanggal WIB (`YYYYMMDD-HHmmss`) dan beridentitas jelas, audit keselarasan kolom Export–Import roundtrip, serta pengarsipan tanda tangan/evidence pengembalian ke Cloud Storage S3.

**Acceptance criteria:**
- [x] **Naming File Export CSV & PDF (`export.controller.ts`, `export.service.ts`, `ExportSection.tsx`):**
  - Format: `<modul>_<format>_<scope-filter>_YYYYMMDD-HHmmss.<csv|pdf>` (contoh: `bibliografi_slims_semua_20261129-111500.csv`, `item_library_belum-export_20261129-111500.csv`).
  - Frontend membaca nama file dari header `Content-Disposition` (sudah di-expose CORS) sehingga nama file yang tersimpan di browser sama persis.
- [x] **Paritas Kolom Export vs Import & Naming Error Log (`import.controller.ts`, `import.service.ts`, `export.service.ts`):**
  - Verifikasi dan selaraskan urutan & nama kolom `BIBLIO_HEADERS` / `ITEM_HEADERS` (mode SLiMS maupun Library) agar file hasil Export 100% kompatibel saat di-import ulang tanpa kehilangan kolom.
  - Perbarui nama file unduhan error batch import menjadi `import-error_<nama-file-asal>_YYYYMMDD-HHmmss.csv`.
- [x] **Naming Resi PDF & Arsip Evidence Tanda Tangan (`loan.controller.ts`, `loan.service.ts`, `printReceipt.ts`):**
  - Seragamkan penamaan unduhan PDF berita acara / resi menjadi `resi_<peminjaman|pengembalian>_<no-resi>_<nim-atau-kode>.pdf`.
  - Unggah tanda tangan / bukti serah-terima pengembalian (`returnStaffSignature`) baru ke S3 Dahono dengan key `evidence/ttd_<no-resi>_YYYYMMDD-HHmmss.png` dan sediakan endpoint/URL aman untuk merender gambar tanda tangan (dengan kompatibilitas tetap membaca data lama berformat base64 `data:image/...`).
- [x] **Pengujian (`export.controller.test.ts`, `import.controller.test.ts`, `loan.service.test.ts`):**
  - Verifikasi header `Content-Disposition` sesuai pola naming standar dan roundtrip export -> import berjalan mulus.

**Files likely touched:**
- `library-be/src/modules/export/controller/export.controller.ts`
- `library-be/src/modules/export/service/export.service.ts`
- `library-be/src/modules/import/controller/import.controller.ts`
- `library-be/src/modules/loan/controller/loan.controller.ts`
- `library-be/src/modules/loan/service/loan.service.ts`
- `library-fe/src/api/client.ts`
- `library-fe/src/utils/printReceipt.ts`

---

## Ticket 5: Simulasi Barcode Scanner & Auto-Detect Identitas di `/absensi`

**Prioritas:** P1 (Tinggi)  
**Blocked by:** None — dapat langsung dikerjakan.

**What to build:**
Mode simulasi interaktif *"Kartu Menempel di Scanner"* pada halaman `/absensi` beserta mekanisme *auto-detect* real-time yang otomatis mengenali dan menampilkan **NIM / No. Kartu**, **Nama Lengkap**, dan **Program Studi** pemustaka ketika kartu dipindai/disimulasikan.

**Acceptance criteria:**
- [ ] **Backend Lookup Endpoint Ringan (`guest.route.ts`, `guest.controller.ts`, `guest.service.ts`):**
  - Sediakan endpoint `GET /api/guests/lookup?identifier=<nim_or_card>` (dilindungi rate limiter) yang mengembalikan profil aman (`name`, `nim`, `cardNumber`, `prodi`, `faculty`, `cardStatus`) tanpa langsung mencatat check-in.
- [ ] **Auto-Detect pada Input Scanner di `Absensi.tsx`:**
  - Ketika pengguna menempelkan kartu pada USB HID scanner (atau mengetik/scan NIM/No. Kartu lengkap), sistem otomatis memanggil lookup dan mengisi **Nama Lengkap** serta **Program Studi** secara real-time di UI sebelum/saat check-in diproses.
- [ ] **Mode Simulasi "Kartu Menempel di Scanner" (`Absensi.tsx`):**
  - Tambahkan tombol/panel toggle **"Simulasi Barcode Scanner"** yang rapi di halaman `/absensi`.
  - Pengguna dapat memilih kartu simulasi (Mahasiswa / Dosen / input nomor kartu uji coba), melihat visual animasi kartu menempel ke pembaca barcode/RFID, lalu kartu otomatis terdeteksi (**NIM, Nama, Prodi** langsung terisi), membunyikan suara beep konfirmasi, dan mencatat kehadiran via `POST /api/guests/scan`.
- [ ] **Pengujian (`Absensi.test.tsx`, `guest.service.test.ts`):**
  - Verifikasi lookup mengembalikan NIM, Nama, dan Prodi, serta UI mode simulasi berhasil mendeteksi kartu dan mencatat absen.

**Files likely touched:**
- `library-be/src/modules/guest/route/guest.route.ts`
- `library-be/src/modules/guest/controller/guest.controller.ts`
- `library-be/src/modules/guest/service/guest.service.ts`
- `library-fe/src/api/client.ts`
- `library-fe/src/pages/Absensi.tsx`
- `library-fe/src/pages/__tests__/Absensi.test.tsx`
