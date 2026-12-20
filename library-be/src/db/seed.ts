import { db } from ".";
import {
  Users, account as accountTable, members, categories, locations, vendors,
  publishers, languages, publicationPlaces, gmds,
  collectionTypes, authors, subjects, bibliographies, bibliographyAuthors,
  bibliographySubjects, bibliographyFaculties, bibliographyStudyPrograms,
  bibliographyViews, bookmarks, items, faculties, studyPrograms,
  loans, returnRequests, fines, transactions, reservations,
  acquisitions, recommendations, logs, news,
  repositoryProposals, repositoryDocumentPageRules, proposalReviewLogs
} from "./schema";
import { roleService } from "../modules/role/service/role.service";
import { and, eq, isNull, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import crypto from "crypto";

const ADMIN_EMAIL = "admin@mucilib.ac.id";
const ADMIN_PASSWORD = "Admin123456!";

async function ensureSeedUser(params: {
  defaultId: string;
  name: string;
  email: string;
  password: string;
  role: string;
  member?: {
    memberType: "student" | "lecturer" | "staff" | "external" | "super_admin";
    nimNidn?: string;
    cardNumber: string;
    faculty?: string;
    studyProgram?: string;
    institution?: string;
    originRegion?: string;
    phone?: string;
  };
}): Promise<{ userId: string; memberId: string | null }> {
  const existing = await db.query.Users.findFirst({ where: eq(Users.email, params.email) });
  let userId: string;
  const now = new Date();

  if (!existing) {
    userId = params.defaultId;
    await db.insert(Users).values({
      id: userId,
      name: params.name,
      email: params.email,
      emailVerified: true,
      role: params.role,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    userId = existing.id;
    const updates: Partial<typeof Users.$inferInsert> = {};
    if (existing.role !== params.role) updates.role = params.role;
    if (existing.name === "Budi Santoso (External)") updates.name = "Budi Santoso";
    if (Object.keys(updates).length > 0) {
      await db.update(Users).set(updates).where(eq(Users.id, userId));
    }
  }

  const existingAcc = await db.query.account.findFirst({ where: eq(accountTable.userId, userId) });
  if (!existingAcc) {
    const hashed = await hashPassword(params.password);
    await db.insert(accountTable).values({
      id: `account-${userId}-credential`,
      accountId: userId,
      providerId: "credential",
      userId,
      password: hashed,
      createdAt: now,
      updatedAt: now,
    });
  }

  let memberId: string | null = null;
  if (params.member) {
    const existingMember = await db.query.members.findFirst({ where: eq(members.userId, userId) });
    if (!existingMember) {
      const expiresAt = new Date(now);
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);
      const [created] = await db.insert(members).values({
        userId,
        memberType: params.member.memberType,
        nimNidn: params.member.nimNidn,
        cardNumber: params.member.cardNumber,
        cardStatus: "active",
        cardApprovedAt: now,
        cardExpiresAt: expiresAt,
        faculty: params.member.faculty,
        studyProgram: params.member.studyProgram,
        institution: params.member.institution,
        originRegion: params.member.originRegion,
        phone: params.member.phone,
        createdAt: now,
        updatedAt: now,
      }).returning();
      memberId = created.id;
    } else {
      memberId = existingMember.id;
    }
  }

  return { userId, memberId };
}

async function seed() {
  console.log("Seeding database...");

  // 1. Core Users (Admin, External, Staff, Student, Lecturer)
  const { userId: adminId } = await ensureSeedUser({
    defaultId: "admin-seed-001",
    name: "Super Admin",
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    role: "super_admin",
  });
  const { userId: externalUserId, memberId: externalMemberId } = await ensureSeedUser({
    defaultId: "external-seed-001",
    name: "Budi Santoso",
    email: "external@mucilib.ac.id",
    password: "External123456!",
    role: "external",
    member: {
      memberType: "external",
      cardNumber: "EXT-2026-0001",
      institution: "Universitas Muhammadiyah Cirebon (Tamu)",
      originRegion: "Cirebon",
      phone: "081234567890",
    },
  });
  const { userId: staffUserId } = await ensureSeedUser({
    defaultId: "staff-seed-001",
    name: "Siti Aminah (Pustakawan)",
    email: "staff@mucilib.ac.id",
    password: "Staff123456!",
    role: "staff",
    member: {
      memberType: "staff",
      nimNidn: "1985010101",
      cardNumber: "STF-2026-0001",
      faculty: "UPT Perpustakaan",
      phone: "081234567891",
    },
  });
  const { userId: studentUserId, memberId: studentMemberId } = await ensureSeedUser({
    defaultId: "student-seed-001",
    name: "Ahmad Fauzi",
    email: "mahasiswa@mucilib.ac.id",
    password: "Student123456!",
    role: "student",
    member: {
      memberType: "student",
      nimNidn: "23010001",
      cardNumber: "MHS-2026-0001",
      faculty: "Fakultas Teknik",
      studyProgram: "S1 Teknik Informatika",
      phone: "081234567892",
    },
  });
  const { userId: lecturerUserId, memberId: lecturerMemberId } = await ensureSeedUser({
    defaultId: "lecturer-seed-001",
    name: "Dr. Rina Hartono",
    email: "dosen@mucilib.ac.id",
    password: "Lecturer123456!",
    role: "lecturer",
    member: {
      memberType: "lecturer",
      nimNidn: "0412058801",
      cardNumber: "DSN-2026-0001",
      faculty: "Fakultas Ekonomi & Bisnis",
      studyProgram: "S1 Manajemen",
      phone: "081234567893",
    },
  });
  console.log("Seeded core users (admin, external, staff, student, lecturer)");

  // 2. Categories
  const categoryNames = ["Pendidikan", "Psikologi", "PAUD", "FAI", "BK", "Komunikasi", "Pemerintahan", "Umum", "Bahasa Inggris", "Matematika"];
  for (const name of categoryNames) {
    const existing = await db.query.categories.findFirst({ where: eq(categories.name, name) });
    if (!existing) await db.insert(categories).values({ name });
  }
  console.log(`Seeded ${categoryNames.length} categories`);

  // 3. Location
  const existingLoc = await db.query.locations.findFirst();
  if (!existingLoc) {
    await db.insert(locations).values({ room: "UMC Library", rack: "Rak Utama", shelf: "Lantai 1" });
    console.log("Created default location");
  } else {
    console.log("Default location already exists");
  }

  // 4. Languages
  const langData = [{ code: "id", name: "Indonesia" }, { code: "en", name: "English" }, { code: "ar", name: "Arabic" }, { code: "ms", name: "Malay" }];
  for (const lang of langData) {
    const existing = await db.query.languages.findFirst({ where: eq(languages.code, lang.code) });
    if (!existing) await db.insert(languages).values(lang);
  }
  console.log(`Seeded ${langData.length} languages`);

  // 5. GMDs
  const gmdNames = ["Text", "Electronic", "Audio", "Video", "Image", "Map", "Mixed"];
  for (const name of gmdNames) {
    const existing = await db.query.gmds.findFirst({ where: eq(gmds.name, name) });
    if (!existing) await db.insert(gmds).values({ name });
  }
  console.log(`Seeded ${gmdNames.length} GMDs`);

  // 6. Collection Types
  const ctData = [
    { name: "Text", code: "Text" }, { name: "Pendidikan", code: "Pendidikan" },
    { name: "Psikologi", code: "Psikologi" }, { name: "PAUD", code: "PAUD" },
    { name: "FAI", code: "FAI" }, { name: "BK", code: "BK" },
    { name: "Komunikasi", code: "Komunikasi" }, { name: "Pemerintahan", code: "Pemerintahan" },
    { name: "Umum", code: "Umum" }, { name: "Bahasa Inggris", code: "Bahasa Inggris" },
    { name: "Matematika", code: "Matematika" },
  ];
  for (const ct of ctData) {
    const existing = await db.query.collectionTypes.findFirst({ where: eq(collectionTypes.name, ct.name) });
    if (!existing) await db.insert(collectionTypes).values(ct);
  }
  console.log(`Seeded ${ctData.length} collection types`);

  // 7. Vendors
  const existingVendor = await db.query.vendors.findFirst();
  if (!existingVendor) {
    await db.insert(vendors).values({ name: "UMC Library", contact: "library@umc.ac.id" });
    console.log("Created default vendor");
  } else {
    console.log("Default vendor already exists");
  }

  // 8. Publishers
  const pubData = ["Gramedia", "Erlangga", "Pustaka Jaya", "Informatika", "Rekayasa Sains"];
  for (const name of pubData) {
    const existing = await db.query.publishers.findFirst({ where: eq(publishers.name, name) });
    if (!existing) await db.insert(publishers).values({ name, normalizedName: name.toLowerCase() });
  }
  console.log(`Seeded ${pubData.length} publishers`);

  // 9. Publication Places
  const placeData = ["Jakarta", "Bandung", "Yogyakarta", "Surabaya"];
  for (const name of placeData) {
    const existing = await db.query.publicationPlaces.findFirst({ where: eq(publicationPlaces.name, name) });
    if (!existing) await db.insert(publicationPlaces).values({ name, normalizedName: name.toLowerCase() });
  }
  console.log(`Seeded ${placeData.length} publication places`);

  // 10. Sample Bibliographies + Authors + Subjects + Items
  const existingBibs = await db.query.bibliographies.findMany({ limit: 1 });
  if (existingBibs.length === 0) {
    const locId = (await db.query.locations.findFirst())?.id || 1;
    const gmdTextId = (await db.query.gmds.findFirst({ where: eq(gmds.name, "Text") }))?.id || 1;
    const ctTextId = (await db.query.collectionTypes.findFirst({ where: eq(collectionTypes.name, "Text") }))?.id || 1;

    const catalogData = [
      { title: "Pemrograman Web dengan JavaScript", isbn: "978-602-123-001-1", year: 2024, ed: "Edisi 3", authors: ["Budi Santoso"], subjects: ["Pemrograman", "JavaScript"], stock: 5 },
      { title: "Dasar-Dasar Psikologi Pendidikan", isbn: "978-602-123-002-8", year: 2023, ed: "Edisi 2", authors: ["Ani Wijayati"], subjects: ["Psikologi"], stock: 3 },
      { title: "Manajemen Sumber Daya Manusia", isbn: "978-602-123-003-5", year: 2024, ed: "Edisi 1", authors: ["Rina Hartono", "Dedi Kurniawan"], subjects: ["Manajemen"], stock: 4 },
      { title: "Teknik Informatika Dasar", isbn: "978-602-123-004-2", year: 2022, ed: "Edisi 4", authors: ["Ahmad Fauzi"], subjects: ["Informatika"], stock: 2 },
      { title: "Bahasa Inggris untuk Pemula", isbn: "978-602-123-005-9", year: 2023, ed: "Edisi 1", authors: ["Sarah Johnson"], subjects: ["Bahasa Inggris"], stock: 6 },
      { title: "Matematika Diskrit", isbn: "978-602-123-006-6", year: 2021, ed: "Edisi 2", authors: ["Dr. Surya"], subjects: ["Matematika"], stock: 3 },
      { title: "Jaringan Komputer", isbn: "978-602-123-007-3", year: 2023, ed: "Edisi 1", authors: ["Bambang Riyanto"], subjects: ["Jaringan"], stock: 4 },
      { title: "Basis Data Relasional", isbn: "978-602-123-008-0", year: 2022, ed: "Edisi 3", authors: ["Dewi Lestari", "Rudi Hartono"], subjects: ["Basis Data"], stock: 2 },
      { title: "Kecerdasan Buatan", isbn: "978-602-123-009-7", year: 2024, ed: "Edisi 1", authors: ["Prof. Wibowo"], subjects: ["AI"], stock: 3 },
      { title: "Statistika untuk Penelitian", isbn: "978-602-123-010-3", year: 2023, ed: "Edisi 2", authors: ["Dr. Rina", "Dr. Sari"], subjects: ["Statistika"], stock: 5 },
    ];

    let bibCount = 0, itemCount = 0;
    for (const b of catalogData) {
      const br = await db.insert(bibliographies).values({
        title: b.title, isbnIssn: b.isbn, edition: b.ed, publishYear: b.year,
        gmdId: gmdTextId, collectionTypeId: ctTextId, type: "physical_book", stock: b.stock,
      }).returning();
      const bid = br[0].id;

      for (let i = 0; i < b.authors.length; i++) {
        const ar = await db.query.authors.findFirst({ where: eq(authors.name, b.authors[i]) });
        let aid = ar?.id;
        if (!aid) {
          const created = await db.insert(authors).values({ name: b.authors[i], normalizedName: b.authors[i].toLowerCase() }).returning();
          aid = created[0].id;
        }
        await db.insert(bibliographyAuthors).values({ bibliographyId: bid, authorId: aid!, role: i === 0 ? "primary" : "co-author", position: i + 1 });
      }

      for (const sn of b.subjects) {
        let sid = (await db.query.subjects.findFirst({ where: eq(subjects.name, sn) }))?.id;
        if (!sid) {
          const created = await db.insert(subjects).values({ name: sn, normalizedName: sn.toLowerCase() }).returning();
          sid = created[0].id;
        }
        await db.insert(bibliographySubjects).values({ bibliographyId: bid, subjectId: sid! });
      }

      for (let i = 0; i < Math.min(b.stock, 3); i++) {
        const isRef = b.title.toLowerCase().includes("kamus") || b.title.toLowerCase().includes("ensiklopedia");
        const prefix = isRef ? "R" : "S";
        const year = String(b.year || 2024).slice(-2);
        const bookSeq = String(10000 + bibCount + 1);
        const itemCode = `${prefix}-${year}-${bookSeq}-c${i + 1}`;
        await db.insert(items).values({
          bibliographyId: bid,
          itemCode,
          inventoryCode: `INV-${itemCode}`,
          locationId: locId,
          status: "available",
          qrToken: crypto.randomBytes(20).toString("hex"),
          qrVersion: 1,
          qrGeneratedAt: new Date(),
        });
        itemCount++;
      }
      bibCount++;
    }

    await db.execute(sql`UPDATE bibliographies SET stock = (SELECT count(*) FROM items WHERE items.bibliography_id = bibliographies.id AND items.status = 'available' AND deleted_at IS NULL) WHERE deleted_at IS NULL`);

    console.log(`\nSeeded ${bibCount} bibliographies, ${itemCount} items`);
  } else {
    console.log("Catalog data already exists. Skipping.");
  }

  // Optional: Ensure minimum physical stock per bibliography using standard {S|R}-{YY}-{seq}-c{n} codes
  if (process.argv.includes("--populate-stock") || process.env.SEED_POPULATE_STOCK === "true") {
    await populateMinimumStock(10);
  }

  // Optional: Seed 30-day dummy guest visit statistics
  if (process.argv.includes("--with-guest-stats") || process.env.SEED_GUEST_STATS === "true") {
    await seedGuestStats();
  }

  // 11. Faculties & Study Programs (Data Riil UMC)
  const realFaculties = [
    {
      name: "Fakultas Ekonomi & Bisnis",
      code: "FEB",
      prodis: [
        { name: "S1 Akuntansi", code: "AKT-S1" },
        { name: "S1 Manajemen", code: "MNJ-S1" },
      ],
    },
    {
      name: "Fakultas Ilmu Sosial & Politik",
      code: "FISIP",
      prodis: [
        { name: "D3 Hubungan Masyarakat", code: "HUMAS-D3" },
        { name: "S1 Ilmu Komunikasi", code: "ILKOM-S1" },
        { name: "S1 Ilmu Pemerintahan", code: "IPEM-S1" },
      ],
    },
    {
      name: "Fakultas Teknik",
      code: "FT",
      prodis: [
        { name: "D3 Teknik Informatika", code: "TI-D3" },
        { name: "S1 Teknik Industri", code: "TIND-S1" },
        { name: "S1 Teknik Informatika", code: "TI-S1" },
        { name: "S1 Peternakan", code: "PTR-S1" },
      ],
    },
    {
      name: "Fakultas Keguruan & Ilmu Pendidikan",
      code: "FKIP",
      prodis: [
        { name: "S1 PG-PAUD", code: "PAUD-S1" },
        { name: "S1 PGSD", code: "PGSD-S1" },
        { name: "S1 Pendidikan Bahasa Inggris", code: "PBI-S1" },
        { name: "S1 Pendidikan IPA", code: "PIPA-S1" },
        { name: "S1 Pendidikan Kimia", code: "PKIM-S1" },
        { name: "S1 Pendidikan Matematika", code: "PMAT-S1" },
      ],
    },
    {
      name: "Fakultas Hukum",
      code: "FH",
      prodis: [
        { name: "S1 Ilmu Hukum", code: "IH-S1" },
      ],
    },
    {
      name: "Fakultas Ilmu Kesehatan",
      code: "FIKES",
      prodis: [
        { name: "S1 Ilmu Keperawatan", code: "KEP-S1" },
        { name: "S1 Gizi", code: "GIZI-S1" },
        { name: "S1 Ilmu Keolahragaan", code: "IKOR-S1" },
        { name: "Profesi Ners A", code: "NERS-A" },
        { name: "Profesi Ners B", code: "NERS-B" },
      ],
    },
    {
      name: "Fakultas Agama Islam",
      code: "FAI",
      prodis: [
        { name: "S1 Ilmu Al-Qur'an dan Tafsir", code: "IAT-S1" },
        { name: "S1 Tasawuf dan Psikoterapi", code: "TP-S1" },
      ],
    },
  ];

  let totalFac = 0;
  let totalProdi = 0;

  for (const f of realFaculties) {
    let fac = await db.query.faculties.findFirst({ where: eq(faculties.name, f.name) });
    if (!fac) {
      const [created] = await db.insert(faculties).values({ name: f.name, code: f.code }).returning();
      fac = created;
    }
    totalFac++;

    for (const p of f.prodis) {
      const existingSp = await db.query.studyPrograms.findFirst({
        where: eq(studyPrograms.name, p.name),
      });
      if (!existingSp) {
        await db.insert(studyPrograms).values({
          facultyId: fac.id,
          name: p.name,
          code: p.code,
        });
      }
      totalProdi++;
    }
  }
  console.log(`Seeded ${totalFac} faculties and ${totalProdi} study programs.`);

  // 12. Connected End-to-End Dashboard Simulation Data
  await seedEndToEndDashboardData({
    adminId,
    staffUserId,
    externalUserId,
    studentUserId,
    lecturerUserId,
    externalMemberId,
    studentMemberId,
    lecturerMemberId,
  });

  // 13. RBAC System Roles & Permissions (reuses authoritative RoleService defaults)
  await roleService.ensureSystemRoles();
  console.log("Ensured default RBAC system roles and permissions.");

  console.log("Seeding complete.");
  process.exit(0);
}

async function seedEndToEndDashboardData(ctx: {
  adminId: string;
  staffUserId: string;
  externalUserId: string;
  studentUserId: string;
  lecturerUserId: string;
  externalMemberId: string | null;
  studentMemberId: string | null;
  lecturerMemberId: string | null;
}) {
  const existingLoans = await db.query.loans.findMany({ limit: 1 });
  const activeItems = await db.query.items.findMany({
    where: and(eq(items.status, "available"), isNull(items.deletedAt)),
    limit: 6,
  });

  const fmtDate = (d: Date) => d.toISOString().slice(0, 10);
  const addDays = (base: Date, days: number) => {
    const copy = new Date(base);
    copy.setDate(copy.getDate() + days);
    return copy;
  };
  const now = new Date();

  if (existingLoans.length === 0 && activeItems.length >= 4 && ctx.studentMemberId && ctx.externalMemberId && ctx.lecturerMemberId) {
    // Loan 1: Active approved loan (student) -> item marked loaned
    await db.insert(loans).values({
      memberId: ctx.studentMemberId,
      itemId: activeItems[0].id,
      loanDate: fmtDate(addDays(now, -2)),
      dueDate: fmtDate(addDays(now, 5)),
      status: "approved",
      approvedBy: ctx.adminId,
      notes: "Simulasi peminjaman aktif mahasiswa",
    });
    await db.update(items).set({ status: "loaned", updatedAt: now }).where(eq(items.id, activeItems[0].id));

    // Loan 2: Overdue approved loan (external) + Unpaid Fine -> item marked loaned
    const [overdueLoan] = await db.insert(loans).values({
      memberId: ctx.externalMemberId,
      itemId: activeItems[1].id,
      loanDate: fmtDate(addDays(now, -12)),
      dueDate: fmtDate(addDays(now, -5)),
      status: "approved",
      approvedBy: ctx.adminId,
      notes: "Simulasi peminjaman terlambat anggota eksternal",
    }).returning();
    await db.update(items).set({ status: "loaned", updatedAt: now }).where(eq(items.id, activeItems[1].id));

    await db.insert(fines).values({
      loanId: overdueLoan.id,
      amount: "5000.00",
      status: "unpaid",
    });

    // Loan 3: Returned loan (lecturer) + Paid Fine + Transaction
    const [returnedLoan] = await db.insert(loans).values({
      memberId: ctx.lecturerMemberId,
      itemId: activeItems[2].id,
      loanDate: fmtDate(addDays(now, -15)),
      dueDate: fmtDate(addDays(now, -8)),
      returnDate: fmtDate(addDays(now, -6)),
      status: "returned",
      approvedBy: ctx.adminId,
      returnStaffName: "Super Admin",
      returnCondition: "good",
      returnReceiptNo: "RC-2026-0001",
    }).returning();

    const [paidFine] = await db.insert(fines).values({
      loanId: returnedLoan.id,
      amount: "2000.00",
      status: "paid",
    }).returning();

    await db.insert(transactions).values({
      fineId: paidFine.id,
      paymentMethod: "cash",
      confirmedBy: ctx.adminId,
      paidAt: fmtDate(addDays(now, -6)),
    });

    // Loan 4: Pending request (student) ready to approve in Circulation Dashboard
    await db.insert(loans).values({
      memberId: ctx.studentMemberId,
      itemId: activeItems[3].id,
      loanDate: fmtDate(now),
      dueDate: fmtDate(addDays(now, 7)),
      status: "pending",
      notes: "Menunggu konfirmasi petugas di meja sirkulasi",
    });

    await db.execute(
      sql`UPDATE bibliographies SET stock = (SELECT count(*) FROM items WHERE items.bibliography_id = bibliographies.id AND items.status = 'available' AND items.deleted_at IS NULL) WHERE deleted_at IS NULL`
    );
    console.log("Seeded connected E2E loans, fines, and transactions");
  }

  const existingReservations = await db.query.reservations.findMany({ limit: 1 });
  if (existingReservations.length === 0 && activeItems.length >= 1 && ctx.lecturerMemberId) {
    await db.insert(reservations).values({
      memberId: ctx.lecturerMemberId,
      bibliographyId: activeItems[0].bibliographyId,
      status: "waiting",
    });
    console.log("Seeded sample reservation");
  }

  const existingGuests = await db.query.guestLogs.findMany({ limit: 1 });
  if (existingGuests.length === 0) {
    await seedGuestStats();
  }

  const existingNews = await db.query.news.findMany({ limit: 1 });
  if (existingNews.length === 0) {
    await db.insert(news).values([
      {
        title: "Jam Layanan UPT Perpustakaan UMC Semester Berjalan",
        slug: "jam-layanan-upt-perpustakaan-umc",
        category: "pengumuman",
        excerpt: "Informasi jadwal operasional layanan sirkulasi, ruang baca, dan konsultasi repositori.",
        content: "<p>UPT Perpustakaan Universitas Muhammadiyah Cirebon melayani peminjaman dan pengembalian koleksi setiap hari Senin sampai Sabtu pukul 08.00 - 16.00 WIB.</p>",
        status: "published",
        authorId: ctx.adminId,
        publishedAt: now,
      },
      {
        title: "Panduan Peminjaman Koleksi & Kartu Anggota Digital",
        slug: "panduan-peminjaman-koleksi-kartu-digital",
        category: "layanan",
        excerpt: "Cara mengajukan kartu anggota digital dan meminjam koleksi buku melalui portal perpustakaan.",
        content: "<p>Pemustaka dapat mengajukan kartu anggota melalui menu Profil dan melakukan pemindaian kode koleksi di meja sirkulasi.</p>",
        status: "published",
        authorId: ctx.adminId,
        publishedAt: addDays(now, -3),
      },
    ]);
    console.log("Seeded sample published news/announcements");
  }

  // Group A.1: bibliography_faculties & bibliography_study_programs
  const allBibs = await db
    .select({ id: bibliographies.id, title: bibliographies.title })
    .from(bibliographies)
    .where(isNull(bibliographies.deletedAt))
    .orderBy(bibliographies.title);
  const allProdis = await db
    .select({ id: studyPrograms.id, facultyId: studyPrograms.facultyId, name: studyPrograms.name })
    .from(studyPrograms)
    .orderBy(studyPrograms.id);

  if (allBibs.length > 0 && allProdis.length > 0) {
    const existingBf = await db.query.bibliographyFaculties.findMany({ limit: 1 });
    if (existingBf.length === 0) {
      for (let i = 0; i < allBibs.length; i++) {
        const sp = allProdis[i % allProdis.length];
        await db
          .insert(bibliographyFaculties)
          .values({ bibliographyId: allBibs[i].id, facultyId: sp.facultyId })
          .onConflictDoNothing();
        await db
          .insert(bibliographyStudyPrograms)
          .values({ bibliographyId: allBibs[i].id, studyProgramId: sp.id })
          .onConflictDoNothing();
      }
      console.log(`Linked ${allBibs.length} bibliographies to faculties and study programs`);
    }
  }

  // Group A.2: bibliography_views & bookmarks
  const existingViews = await db.query.bibliographyViews.findMany({ limit: 1 });
  if (existingViews.length === 0 && allBibs.length > 0) {
    const viewerIds: (string | null)[] = [
      ctx.studentUserId,
      ctx.lecturerUserId,
      ctx.externalUserId,
      null,
    ];
    const viewRows: (typeof bibliographyViews.$inferInsert)[] = [];
    for (let i = 0; i < allBibs.length; i++) {
      const viewsCount = 2 + (i % 5);
      for (let v = 0; v < viewsCount; v++) {
        viewRows.push({
          bibliographyId: allBibs[i].id,
          userId: viewerIds[(i + v) % viewerIds.length],
          ipAddress: `127.0.0.${10 + ((i + v) % 40)}`,
          viewedAt: addDays(now, -(v % 10)),
        });
      }
    }
    await db.insert(bibliographyViews).values(viewRows);
    console.log(`Seeded ${viewRows.length} bibliography views`);
  }

  const existingBookmarks = await db.query.bookmarks.findMany({ limit: 1 });
  if (existingBookmarks.length === 0 && allBibs.length >= 4) {
    await db
      .insert(bookmarks)
      .values([
        { userId: ctx.studentUserId, bibliographyId: allBibs[0].id },
        { userId: ctx.studentUserId, bibliographyId: allBibs[1].id },
        { userId: ctx.lecturerUserId, bibliographyId: allBibs[2].id },
        { userId: ctx.externalUserId, bibliographyId: allBibs[3].id },
      ])
      .onConflictDoNothing();
    console.log("Seeded sample bookmarks");
  }

  // Group A.3: return_requests, acquisitions, recommendations, logs
  const existingReturnReq = await db.query.returnRequests.findMany({ limit: 1 });
  if (existingReturnReq.length === 0) {
    const approvedLoan = await db.query.loans.findFirst({
      where: and(eq(loans.status, "approved"), isNull(loans.deletedAt)),
    });
    if (approvedLoan) {
      await db.insert(returnRequests).values({
        loanId: approvedLoan.id,
        status: "pending",
        requestedAt: now,
      });
      console.log("Seeded pending return request");
    }
  }

  const existingAcq = await db.query.acquisitions.findMany({ limit: 1 });
  if (existingAcq.length === 0 && allBibs.length > 0) {
    const defaultVendor = await db.query.vendors.findFirst();
    if (defaultVendor) {
      const acqRows = allBibs.slice(0, 5).map((bib, idx) => ({
        vendorId: defaultVendor.id,
        bibliographyId: bib.id,
        quantity: 3 + (idx % 3),
        acquiredAt: fmtDate(addDays(now, -(30 + idx * 7))),
      }));
      await db.insert(acquisitions).values(acqRows);
      console.log(`Seeded ${acqRows.length} acquisition records`);
    }
  }

  const existingRecs = await db.query.recommendations.findMany({ limit: 1 });
  if (existingRecs.length === 0) {
    await db.insert(recommendations).values([
      {
        dosenId: ctx.lecturerUserId,
        isbn: "978-602-04-9999-1",
        title: "Arsitektur Microservices Modern",
        author: "Rudi Hartono",
        publisher: "Informatika",
        reason: "Dibutuhkan untuk referensi mata kuliah Rekayasa Perangkat Lunak semester depan.",
        status: "pending",
      },
      {
        dosenId: ctx.lecturerUserId,
        isbn: "978-602-04-8888-2",
        title: "Metodologi Penelitian Kuantitatif Terapan",
        author: "Prof. Wibowo",
        publisher: "Erlangga",
        reason: "Penunjang penyusunan skripsi mahasiswa tingkat akhir.",
        status: "approved",
      },
      {
        dosenId: ctx.lecturerUserId,
        isbn: "978-602-04-7777-3",
        title: "Pengantar Akuntansi Syariah",
        author: "Dr. Sari",
        publisher: "Gramedia",
        reason: "Edisi lama sudah tersedia di koleksi referensi.",
        status: "rejected",
      },
    ]);
    console.log("Seeded 3 sample recommendations");
  }

  const existingLogs = await db.query.logs.findMany({ limit: 1 });
  if (existingLogs.length === 0) {
    const sampleLoan = await db.query.loans.findFirst({ where: isNull(loans.deletedAt) });
    const sampleFine = await db.query.fines.findFirst({ where: isNull(fines.deletedAt) });
    await db.insert(logs).values([
      {
        userId: ctx.adminId,
        action: "create",
        entity: "bibliography",
        entityId: allBibs[0]?.id ?? "seed-bib",
        ipAddress: "127.0.0.1",
        detail: "Seed katalog bibliografi awal",
      },
      {
        userId: ctx.staffUserId,
        action: "approve",
        entity: "loan",
        entityId: sampleLoan?.id ?? "seed-loan",
        ipAddress: "127.0.0.1",
        detail: "Persetujuan peminjaman koleksi simulasi",
      },
      {
        userId: ctx.adminId,
        action: "update",
        entity: "fine",
        entityId: sampleFine?.id ?? "seed-fine",
        ipAddress: "127.0.0.1",
        detail: "Pencatatan status denda keterlambatan simulasi",
      },
    ]);
    console.log("Seeded initial audit logs");
  }

  // Group A.4: repository_proposals, repository_document_page_rules, proposal_review_logs
  const existingProposals = await db.query.repositoryProposals.findMany({ limit: 1 });
  if (existingProposals.length === 0 && allProdis.length > 0) {
    const sp = allProdis[0];
    const dummyHashA = crypto.createHash("sha256").update("seed-proposal-2026-001").digest("hex");
    const dummyHashB = crypto.createHash("sha256").update("seed-proposal-2026-002").digest("hex");

    const [approvedProp] = await db
      .insert(repositoryProposals)
      .values({
        proposalNumber: "REPO-2026-0001",
        title: "Rancang Bangun Sistem Informasi Perpustakaan Berbasis Web di UMC",
        abstract: "Penelitian ini merancang sistem informasi sirkulasi, katalogisasi, dan repositori digital berbasis web untuk meningkatkan efisiensi layanan UPT Perpustakaan UMC.",
        keywords: ["perpustakaan", "sistem informasi", "web", "umc"],
        authorUserId: ctx.studentUserId,
        authorNim: "23010001",
        authorName: "Ahmad Fauzi",
        studyProgramId: sp.id,
        advisorName1: "Dr. Rina Hartono",
        documentCategory: "SKRIPSI",
        chapter: "FULL_TEXT",
        chapterTitle: "Naskah Lengkap",
        status: "APPROVED",
        storagePath: "proposals/seed-repo-2026-0001.pdf",
        fileSize: 102400,
        pageCount: 60,
        fileHashSha256: dummyHashA,
        reviewerUserId: ctx.adminId,
        reviewNotes: "Dokumen lengkap dan disetujui untuk dipublikasikan di repositori.",
        reviewedAt: addDays(now, -2),
      })
      .returning();

    await db.insert(repositoryDocumentPageRules).values([
      {
        proposalId: approvedProp.id,
        roleScope: "PUBLIC",
        allowedStartPage: 1,
        allowedEndPage: 5,
        allowDownloadFull: false,
        configuredBy: ctx.adminId,
      },
      {
        proposalId: approvedProp.id,
        roleScope: "STUDENT",
        allowedStartPage: 1,
        allowedEndPage: 15,
        allowDownloadFull: false,
        configuredBy: ctx.adminId,
      },
    ]);

    await db.insert(proposalReviewLogs).values([
      {
        proposalId: approvedProp.id,
        reviewerUserId: ctx.studentUserId,
        action: "SUBMIT",
        notes: "Pengajuan naskah akhir skripsi untuk verifikasi pustakawan.",
        createdAt: addDays(now, -5),
      },
      {
        proposalId: approvedProp.id,
        reviewerUserId: ctx.adminId,
        action: "APPROVE",
        notes: "Disetujui dengan batas pratinjau halaman publik 1-5.",
        createdAt: addDays(now, -2),
      },
    ]);

    const [submittedProp] = await db
      .insert(repositoryProposals)
      .values({
        proposalNumber: "REPO-2026-0002",
        title: "Analisis Minat Baca Mahasiswa Terhadap Koleksi Buku Digital",
        abstract: "Studi kuantitatif mengenai faktor pemanfaatan katalog digital dan layanan reservasi daring di kalangan mahasiswa.",
        keywords: ["minat baca", "e-book", "literasi"],
        authorUserId: ctx.studentUserId,
        authorNim: "23010001",
        authorName: "Ahmad Fauzi",
        studyProgramId: sp.id,
        advisorName1: "Dr. Rina Hartono",
        documentCategory: "PROPOSAL",
        chapter: "BAB_1",
        chapterTitle: "Pendahuluan",
        status: "SUBMITTED",
        storagePath: "proposals/seed-repo-2026-0002.pdf",
        fileSize: 51200,
        pageCount: 18,
        fileHashSha256: dummyHashB,
      })
      .returning();

    await db.insert(proposalReviewLogs).values({
      proposalId: submittedProp.id,
      reviewerUserId: ctx.studentUserId,
      action: "SUBMIT",
      notes: "Pengajuan Bab 1 untuk tinjauan pustakawan.",
      createdAt: addDays(now, -1),
    });
    console.log("Seeded 2 repository proposals with page rules and review logs");
  }
}

async function populateMinimumStock(targetCount = 10) {
  console.log(`Ensuring minimum ${targetCount} items per bibliography...`);
  const locList = await db.select({ id: locations.id }).from(locations).where(isNull(locations.deletedAt)).limit(1);
  const locationId = locList[0]?.id || 1;
  const ctList = await db.select({ id: collectionTypes.id }).from(collectionTypes).where(isNull(collectionTypes.deletedAt)).limit(1);
  const collectionTypeId = ctList[0]?.id || null;

  const bibList = await db
    .select({
      id: bibliographies.id,
      title: bibliographies.title,
      publishYear: bibliographies.publishYear,
      callNumber: bibliographies.callNumber,
      collectionTypeId: bibliographies.collectionTypeId,
    })
    .from(bibliographies)
    .where(isNull(bibliographies.deletedAt))
    .orderBy(bibliographies.title);

  let seqCounter = 10001;
  let totalAdded = 0;

  for (const bib of bibList) {
    const existingItems = await db
      .select({ id: items.id, itemCode: items.itemCode })
      .from(items)
      .where(and(eq(items.bibliographyId, bib.id), isNull(items.deletedAt)));

    const needed = targetCount - existingItems.length;
    if (needed > 0) {
      let basePrefix = "";
      let maxCopyNum = 0;

      for (const it of existingItems) {
        const m = it.itemCode.match(/^([SR]-\d{2,4}-[A-Z0-9]+)-c(\d+)$/i);
        if (m) {
          if (!basePrefix) basePrefix = m[1].toUpperCase();
          maxCopyNum = Math.max(maxCopyNum, parseInt(m[2], 10));
        }
      }

      if (!basePrefix) {
        const isRef =
          bib.collectionTypeId === 2 ||
          bib.title.toLowerCase().includes("kamus") ||
          bib.title.toLowerCase().includes("ensiklopedia");
        const prefix = isRef ? "R" : "S";
        const year = String(bib.publishYear || 2024).slice(-2);
        basePrefix = `${prefix}-${year}-${seqCounter++}`;
      }

      for (let i = 1; i <= needed; i++) {
        const copyNum = maxCopyNum + i;
        const itemCode = `${basePrefix}-c${copyNum}`;
        await db.insert(items).values({
          bibliographyId: bib.id,
          itemCode,
          inventoryCode: `INV-${itemCode}`,
          callNumber: bib.callNumber || null,
          locationId,
          collectionTypeId,
          status: "available",
          qrToken: crypto.randomBytes(20).toString("hex"),
          qrVersion: 1,
          qrGeneratedAt: new Date(),
        });
        totalAdded++;
      }
    }
  }

  await db.execute(
    sql`UPDATE bibliographies SET stock = (SELECT count(*) FROM items WHERE items.bibliography_id = bibliographies.id AND items.status = 'available' AND items.deleted_at IS NULL) WHERE deleted_at IS NULL`
  );
  console.log(`Populated ${totalAdded} additional items.`);
}

async function seedGuestStats() {
  const { guestLogs } = await import("./schema");
  const facultiesList = [
    "Fakultas Teknik", "Fakultas Ekonomi & Bisnis", "Fakultas Hukum",
    "Fakultas Keguruan & Ilmu Pendidikan", "Fakultas Ilmu Kesehatan", "Fakultas Agama Islam",
  ];
  const namesList = [
    "Budi Santoso", "Ani Wijayati", "Rina Hartono", "Dedi Kurniawan",
    "Sarah Johnson", "Ahmad Fauzi", "Dewi Lestari", "Bambang Riyanto",
  ];
  const pick = <T>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
  const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;

  const rows: (typeof guestLogs.$inferInsert)[] = [];
  const now = new Date();
  for (let dayOffset = 30; dayOffset >= 0; dayOffset--) {
    const date = new Date(now);
    date.setDate(date.getDate() - dayOffset);
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
    const baseCount = isWeekend ? rand(3, 8) : rand(8, 25);
    for (let i = 0; i < baseCount; i++) {
      const visitDate = new Date(date);
      visitDate.setHours(rand(8, 17), rand(0, 59), 0, 0);
      const name = pick(namesList);
      rows.push({
        name,
        identifier: `ID-${String(rand(1000, 9999))}`,
        email: `${name.toLowerCase().replace(/[^a-z]/g, "").slice(0, 10)}${rand(1, 99)}@student.umc.ac.id`,
        faculty: pick(facultiesList),
        major: pick(["Teknik Informatika", "Manajemen", "Akuntansi", "Ilmu Hukum"]),
        visitDate,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 50) {
    await db.insert(guestLogs).values(rows.slice(i, i + 50));
  }
  console.log(`Seeded ${rows.length} guest visit records.`);
}

seed();
