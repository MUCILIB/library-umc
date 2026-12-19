import { db } from ".";
import {
  Users, account as accountTable, members, categories, locations, vendors,
  publishers, languages, publicationPlaces, gmds,
  collectionTypes, authors, subjects, bibliographies, bibliographyAuthors,
  bibliographySubjects, items, faculties, studyPrograms
} from "./schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import crypto from "crypto";

const ADMIN_EMAIL = "admin@mucilib.ac.id";
const ADMIN_PASSWORD = "Admin123456!";

async function seed() {
  console.log("Seeding database...");

  // 1. Admin user
  const existingAdmin = await db.query.Users.findFirst({ where: eq(Users.email, ADMIN_EMAIL) });
  let adminId: string;
  if (!existingAdmin) {
    const now = new Date();
    adminId = "admin-seed-001";
    await db.insert(Users).values({ id: adminId, name: "Super Admin", email: ADMIN_EMAIL, emailVerified: true, role: "super_admin", createdAt: now, updatedAt: now });
    console.log("Created admin user");
  } else {
    adminId = existingAdmin.id;
    if (existingAdmin.role !== "super_admin") {
      await db.update(Users).set({ role: "super_admin" }).where(eq(Users.id, adminId));
    }
    console.log("Admin user already exists");
  }

  const existingAccount = await db.query.account.findFirst({ where: eq(accountTable.userId, adminId) });
  if (!existingAccount) {
    const hashedPassword = await hashPassword(ADMIN_PASSWORD);
    const now = new Date();
    await db.insert(accountTable).values({ id: `account-${adminId}-credential`, accountId: adminId, providerId: "credential", userId: adminId, password: hashedPassword, createdAt: now, updatedAt: now });
    console.log("Created admin credential account");
  } else {
    console.log("Admin credential account already exists");
  }

  // 1b. External User (Member Biasa / Eksternal)
  const EXTERNAL_EMAIL = "external@mucilib.ac.id";
  const EXTERNAL_PASSWORD = "External123456!";
  const existingExternal = await db.query.Users.findFirst({ where: eq(Users.email, EXTERNAL_EMAIL) });
  let externalId: string;
  if (!existingExternal) {
    const now = new Date();
    externalId = "external-seed-001";
    await db.insert(Users).values({
      id: externalId,
      name: "Budi Santoso",
      email: EXTERNAL_EMAIL,
      emailVerified: true,
      role: "external",
      createdAt: now,
      updatedAt: now
    });
    console.log("Created external user");
  } else {
    externalId = existingExternal.id;
    const updates: Partial<typeof Users.$inferInsert> = {};
    if (existingExternal.name === "Budi Santoso (External)") {
      updates.name = "Budi Santoso";
    }
    if (existingExternal.role !== "external") {
      updates.role = "external";
    }
    if (Object.keys(updates).length > 0) {
      await db.update(Users).set(updates).where(eq(Users.id, externalId));
    }
  }

  const existingExtAccount = await db.query.account.findFirst({ where: eq(accountTable.userId, externalId) });
  if (!existingExtAccount) {
    const hashedExtPassword = await hashPassword(EXTERNAL_PASSWORD);
    const now = new Date();
    await db.insert(accountTable).values({
      id: `account-${externalId}-credential`,
      accountId: externalId,
      providerId: "credential",
      userId: externalId,
      password: hashedExtPassword,
      createdAt: now,
      updatedAt: now
    });
    console.log("Created external credential account");
  }

  const existingExtMember = await db.query.members.findFirst({ where: eq(members.userId, externalId) });
  if (!existingExtMember) {
    const now = new Date();
    await db.insert(members).values({
      userId: externalId,
      memberType: "external",
      cardNumber: "EXT-2026-0001",
      cardStatus: "active",
      institution: "Universitas Muhammadiyah Cirebon (Tamu)",
      originRegion: "Cirebon",
      phone: "081234567890",
      createdAt: now,
      updatedAt: now
    });
    console.log("Created external member profile");
  }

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

  console.log("Seeding complete.");
  process.exit(0);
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
