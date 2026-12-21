import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  Building2,
  Calendar,
  CreditCard,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
  User as UserIcon,
  UserX,
  X,
} from "lucide-react";
import {
  usersManagementService,
  type DashboardUserDetail,
} from "@/services/dashboard/usersManagementService";
import {
  facultyApi,
  studyProgramApi,
  type Faculty,
  type StudyProgram,
} from "@/api/client";
import { useRolePermissions } from "@/hooks/useRolePermissions";
import { useToast } from "@/hooks/useToast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { getUserAvatar } from "@/lib/avatar";
import {
  MEMBER_INPUT_LIMITS,
  getIdentityNumberLabel,
  getNumericIdentityToast,
  sanitizeNumericIdentity,
} from "@/lib/identityLabel";
import {
  cardStatusClass,
  cardStatusLabel,
  getFallbackInitials,
  roleBadgeClass,
} from "@/components/dashboard/users/UserTable";

function formatDateId(dateValue?: string | null): string {
  if (!dateValue) return "-";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function memberTypeLabel(type?: string | null): string {
  switch (type) {
    case "student":
      return "Mahasiswa";
    case "lecturer":
      return "Dosen";
    case "staff":
      return "Tenaga Kependidikan / Staf";
    case "super_admin":
      return "Super Admin";
    case "external":
      return "Anggota Luar";
    default:
      return "-";
  }
}

export default function UserDetailPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { userId } = useParams<{ userId: string }>();
  const { canEdit } = useRolePermissions();
  const { success, error: showErrorToast } = useToast();

  const [detail, setDetail] = useState<DashboardUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [studyPrograms, setStudyPrograms] = useState<StudyProgram[]>([]);

  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    nimNidn: "",
    faculty: "",
    studyProgram: "",
    originRegion: "",
    address: "",
    institution: "",
    phone: "",
  });

  useEffect(() => {
    facultyApi
      .list()
      .then((res) => setFaculties(res.data || []))
      .catch(() => {});
    studyProgramApi
      .list()
      .then((res) => setStudyPrograms(res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!userId) {
      setError("ID pengguna tidak ditemukan");
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    usersManagementService
      .getUserDetail(userId)
      .then((data) => {
        if (!active) return;
        setDetail(data);
        setForm({
          name: data.name || "",
          nimNidn: data.nimNidn || "",
          faculty: data.faculty || "",
          studyProgram: data.studyProgram || "",
          originRegion: data.originRegion || "",
          address: data.address || "",
          institution: data.institution || "",
          phone: data.phone || "",
        });
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Gagal memuat detail pengguna"
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      showErrorToast("Validasi Gagal", "Nama lengkap wajib diisi.");
      return;
    }
    if (trimmedName.length < MEMBER_INPUT_LIMITS.nameMin) {
      showErrorToast("Validasi Gagal", `Nama lengkap minimal ${MEMBER_INPUT_LIMITS.nameMin} karakter.`);
      return;
    }
    if (trimmedName.length > MEMBER_INPUT_LIMITS.nameMax) {
      showErrorToast("Validasi Gagal", `Nama lengkap maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter.`);
      return;
    }

    const trimmedIdentity = form.nimNidn.trim();
    const identityLabel = getIdentityNumberLabel(detail?.memberType || detail?.role);
    if (trimmedIdentity) {
      if (!/^\d+$/.test(trimmedIdentity)) {
        showErrorToast("Validasi Gagal", `${identityLabel} hanya boleh berisi angka.`);
        return;
      }
      if (trimmedIdentity.length < MEMBER_INPUT_LIMITS.nimNidnMin) {
        showErrorToast("Validasi Gagal", `${identityLabel} minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka.`);
        return;
      }
      if (trimmedIdentity.length > MEMBER_INPUT_LIMITS.nimNidnMax) {
        showErrorToast("Validasi Gagal", `${identityLabel} maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka.`);
        return;
      }
    }

    if (form.faculty.trim().length > MEMBER_INPUT_LIMITS.facultyMax) {
      showErrorToast("Validasi Gagal", `Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter.`);
      return;
    }
    if (form.studyProgram.trim().length > MEMBER_INPUT_LIMITS.studyProgramMax) {
      showErrorToast("Validasi Gagal", `Program studi maksimal ${MEMBER_INPUT_LIMITS.studyProgramMax} karakter.`);
      return;
    }
    if (form.phone.trim().length > MEMBER_INPUT_LIMITS.phoneMax) {
      showErrorToast("Validasi Gagal", `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} karakter.`);
      return;
    }
    if (form.originRegion.trim().length > MEMBER_INPUT_LIMITS.originRegionMax) {
      showErrorToast("Validasi Gagal", `Daerah asal maksimal ${MEMBER_INPUT_LIMITS.originRegionMax} karakter.`);
      return;
    }
    if (form.institution.trim().length > MEMBER_INPUT_LIMITS.institutionMax) {
      showErrorToast("Validasi Gagal", `Institusi maksimal ${MEMBER_INPUT_LIMITS.institutionMax} karakter.`);
      return;
    }
    if (form.address.trim().length > MEMBER_INPUT_LIMITS.addressMax) {
      showErrorToast("Validasi Gagal", `Alamat lengkap maksimal ${MEMBER_INPUT_LIMITS.addressMax} karakter.`);
      return;
    }

    setSaving(true);
    try {
      const updated = await usersManagementService.updateUserDetail(userId, {
        name: form.name.trim(),
        nimNidn: form.nimNidn.trim() || null,
        faculty: form.faculty.trim() || null,
        studyProgram: form.studyProgram.trim() || null,
        originRegion: form.originRegion.trim() || null,
        address: form.address.trim() || null,
        institution: form.institution.trim() || null,
        phone: form.phone.trim() || null,
      });
      setDetail(updated);
      setIsEditing(false);
      success("Detail Diperbarui", "Profil & detail pengguna berhasil disimpan.");
    } catch (err) {
      showErrorToast(
        "Gagal Menyimpan",
        err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan."
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div
        className={
          embedded
            ? "flex items-center justify-center py-16"
            : "min-h-screen bg-background flex items-center justify-center p-6"
        }
      >
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" />
          <span>Memuat detail pengguna...</span>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className={embedded ? "space-y-4 py-2" : "min-h-screen bg-background p-6"}>
        <div className={embedded ? "space-y-4" : "max-w-3xl mx-auto space-y-4"}>
          <Link
            to="/dashboard/super-admin?tab=users"
            className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            <span>Kembali ke Manajemen User</span>
          </Link>
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
            {error || "Data pengguna tidak ditemukan."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? "text-foreground"
          : "min-h-screen bg-background text-foreground py-6 px-4 sm:px-6 lg:px-8"
      }
    >
      <div className={embedded ? "space-y-6" : "max-w-5xl mx-auto space-y-6"}>
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/dashboard/super-admin?tab=users"
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold text-foreground hover:bg-muted transition-colors"
          >
            <ArrowLeft className="size-4" />
            <span>Kembali ke Manajemen User</span>
          </Link>

          {canEdit("users") && !isEditing && (
            <Button
              type="button"
              onClick={() => setIsEditing(true)}
              className="gap-2 cursor-pointer"
            >
              <Pencil className="size-4" />
              <span>Edit Detail User</span>
            </Button>
          )}
        </div>

        {/* Profile Header Card */}
        <div className="rounded-2xl border border-border bg-card p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Avatar className="size-16 border border-border">
                <AvatarImage src={getUserAvatar(detail)} alt={detail.name} />
                <AvatarFallback className="text-lg font-bold bg-muted text-muted-foreground">
                  {getFallbackInitials(detail.name)}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold text-foreground break-words">
                    {detail.name}
                  </h1>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${roleBadgeClass(detail.role)}`}
                  >
                    {detail.role === "super_admin" && (
                      <ShieldCheck className="size-3.5 me-1" />
                    )}
                    {memberTypeLabel(detail.memberType || detail.role)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-muted-foreground min-w-0">
                  <span className="inline-flex items-center gap-1.5 min-w-0 break-all">
                    <Mail className="size-3.5 shrink-0" />
                    {detail.email}
                  </span>
                  {detail.emailVerified && (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold text-xs">
                      <BadgeCheck className="size-3.5" /> Terverifikasi
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:items-end gap-1.5">
              {detail.banned ? (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800">
                  <UserX className="size-3.5 me-1.5" /> Akun Diblokir
                </span>
              ) : (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800">
                  Akun Aktif
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                Terdaftar: {formatDateId(detail.createdAt)}
              </span>
            </div>
          </div>

          {detail.banned && detail.banReason && (
            <div className="mt-4 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/30 p-3 text-xs text-orange-800 dark:text-orange-300">
              <strong>Alasan Blokir:</strong> {detail.banReason}
            </div>
          )}
        </div>

        {/* Main Content Grid */}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left 2 Columns: Personal, Academic & Address Info (View / Edit) */}
          <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-6 shadow-xs">
            <h2 className="text-base font-bold text-foreground mb-4 flex items-center gap-2">
              <UserIcon className="size-4 text-primary" />
              <span>Identitas, Program Studi &amp; Alamat</span>
            </h2>

            {isEditing ? (
              <form onSubmit={handleSave} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-name"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Nama Lengkap <span className="text-destructive">*</span>
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.name.length}/{MEMBER_INPUT_LIMITS.nameMax}
                      </span>
                    </div>
                    <input
                      id="detail-name"
                      type="text"
                      required
                      maxLength={MEMBER_INPUT_LIMITS.nameMax}
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-nim"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        {getIdentityNumberLabel(detail.memberType || detail.role)}
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.nimNidn.length}/{MEMBER_INPUT_LIMITS.nimNidnMax}
                      </span>
                    </div>
                    <input
                      id="detail-nim"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={MEMBER_INPUT_LIMITS.nimNidnMax}
                      value={form.nimNidn}
                      onChange={(e) => {
                        const { digits, hadInvalidChars } = sanitizeNumericIdentity(
                          e.target.value,
                          MEMBER_INPUT_LIMITS.nimNidnMax
                        );
                        if (hadInvalidChars) {
                          const msg = getNumericIdentityToast(
                            getIdentityNumberLabel(detail.memberType || detail.role)
                          );
                          showErrorToast(msg.title, msg.description);
                        }
                        setForm({ ...form, nimNidn: digits });
                      }}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground font-mono"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-faculty"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Fakultas
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.faculty.length}/{MEMBER_INPUT_LIMITS.facultyMax}
                      </span>
                    </div>
                    <input
                      id="detail-faculty"
                      type="text"
                      list="faculty-options"
                      maxLength={MEMBER_INPUT_LIMITS.facultyMax}
                      value={form.faculty}
                      onChange={(e) => setForm({ ...form, faculty: e.target.value })}
                      placeholder="Pilih atau ketik fakultas"
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                    <datalist id="faculty-options">
                      {faculties.map((f) => (
                        <option key={f.id} value={f.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-prodi"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Program Studi
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.studyProgram.length}/{MEMBER_INPUT_LIMITS.studyProgramMax}
                      </span>
                    </div>
                    <input
                      id="detail-prodi"
                      type="text"
                      list="prodi-options"
                      maxLength={MEMBER_INPUT_LIMITS.studyProgramMax}
                      value={form.studyProgram}
                      onChange={(e) =>
                        setForm({ ...form, studyProgram: e.target.value })
                      }
                      placeholder="Pilih atau ketik program studi"
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                    <datalist id="prodi-options">
                      {studyPrograms.map((sp) => (
                        <option key={sp.id} value={sp.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-phone"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        No. Telepon / WhatsApp
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.phone.length}/{MEMBER_INPUT_LIMITS.phoneMax}
                      </span>
                    </div>
                    <input
                      id="detail-phone"
                      type="text"
                      maxLength={MEMBER_INPUT_LIMITS.phoneMax}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-origin"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Daerah / Kota Asal
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.originRegion.length}/{MEMBER_INPUT_LIMITS.originRegionMax}
                      </span>
                    </div>
                    <input
                      id="detail-origin"
                      type="text"
                      maxLength={MEMBER_INPUT_LIMITS.originRegionMax}
                      value={form.originRegion}
                      onChange={(e) =>
                        setForm({ ...form, originRegion: e.target.value })
                      }
                      placeholder="Contoh: Cirebon, Jawa Barat"
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-institution"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Institusi (jika anggota luar)
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.institution.length}/{MEMBER_INPUT_LIMITS.institutionMax}
                      </span>
                    </div>
                    <input
                      id="detail-institution"
                      type="text"
                      maxLength={MEMBER_INPUT_LIMITS.institutionMax}
                      value={form.institution}
                      onChange={(e) =>
                        setForm({ ...form, institution: e.target.value })
                      }
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="detail-address"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Alamat Lengkap
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {form.address.length}/{MEMBER_INPUT_LIMITS.addressMax}
                      </span>
                    </div>
                    <textarea
                      id="detail-address"
                      rows={3}
                      maxLength={MEMBER_INPUT_LIMITS.addressMax}
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Nama jalan, RT/RW, kelurahan, kecamatan..."
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsEditing(false)}
                    disabled={saving}
                    className="gap-1.5 cursor-pointer"
                  >
                    <X className="size-4" />
                    <span>Batal</span>
                  </Button>
                  <Button type="submit" disabled={saving} className="gap-1.5 cursor-pointer">
                    {saving ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Save className="size-4" />
                    )}
                    <span>{saving ? "Menyimpan..." : "Simpan Perubahan"}</span>
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="grid gap-4 sm:grid-cols-2 text-sm">
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1">Nama Lengkap</dt>
                  <dd className="font-semibold text-foreground break-words [overflow-wrap:anywhere]">{detail.name || "-"}</dd>
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1">
                    {getIdentityNumberLabel(detail.memberType || detail.role)}
                  </dt>
                  <dd className="font-mono font-semibold text-foreground break-all">
                    {detail.nimNidn || "-"}
                  </dd>
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                    <Building2 className="size-3.5 shrink-0" /> Fakultas
                  </dt>
                  <dd className="font-semibold text-foreground break-words [overflow-wrap:anywhere]">{detail.faculty || "-"}</dd>
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                    <GraduationCap className="size-3.5 shrink-0" /> Program Studi
                  </dt>
                  <dd className="font-semibold text-foreground break-words [overflow-wrap:anywhere]">
                    {detail.studyProgram || "-"}
                  </dd>
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                    <Phone className="size-3.5 shrink-0" /> No. Telepon
                  </dt>
                  <dd className="font-semibold text-foreground break-all">{detail.phone || "-"}</dd>
                </div>
                <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                    <MapPin className="size-3.5 shrink-0" /> Daerah Asal
                  </dt>
                  <dd className="font-semibold text-foreground break-words [overflow-wrap:anywhere]">
                    {detail.originRegion || "-"}
                  </dd>
                </div>
                <div className="sm:col-span-2 min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                  <dt className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                    <MapPin className="size-3.5 shrink-0" /> Alamat Lengkap
                  </dt>
                  <dd className="font-medium text-foreground whitespace-pre-line break-words [overflow-wrap:anywhere]">
                    {detail.address || "-"}
                  </dd>
                </div>
                {detail.institution && (
                  <div className="sm:col-span-2 min-w-0 overflow-hidden rounded-xl bg-muted/40 p-3.5 border border-border/60">
                    <dt className="text-xs text-muted-foreground mb-1">Institusi</dt>
                    <dd className="font-semibold text-foreground break-words [overflow-wrap:anywhere]">{detail.institution}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {/* Right Column: Card Status & Loan Summary */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-3">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <CreditCard className="size-4 text-primary" />
                <span>Kartu Anggota</span>
              </h2>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Status</span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${cardStatusClass(detail.cardStatus)}`}
                >
                  {cardStatusLabel(detail.cardStatus)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-xs text-muted-foreground shrink-0">No. Kartu</span>
                <span className="font-mono font-semibold text-foreground min-w-0 text-end break-all">
                  {detail.cardNumber || "-"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
                  <Calendar className="size-3" /> Masa Berlaku
                </span>
                <span className="font-medium text-foreground min-w-0 text-end">
                  {formatDateId(detail.cardExpiresAt)}
                </span>
              </div>
              {detail.cardRejectedReason && (
                <p className="text-xs text-destructive pt-1">
                  Alasan ditolak: {detail.cardRejectedReason}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-3">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <BookOpen className="size-4 text-primary" />
                <span>Ringkasan Sirkulasi</span>
              </h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-muted/50 p-2.5">
                  <div className="text-lg font-bold text-foreground">
                    {detail.loanSummary.totalLoans}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Total</div>
                </div>
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2.5">
                  <div className="text-lg font-bold text-amber-700 dark:text-amber-300">
                    {detail.loanSummary.activeLoans}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Aktif</div>
                </div>
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5">
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    {detail.loanSummary.returnedLoans}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Kembali</div>
                </div>
              </div>

              {detail.recentLoans.length > 0 && (
                <div className="pt-2 space-y-2 border-t border-border">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Riwayat Terbaru
                  </p>
                  <ul className="space-y-2">
                    {detail.recentLoans.slice(0, 5).map((loan) => (
                      <li
                        key={loan.id}
                        className="rounded-lg bg-muted/40 p-2.5 text-xs space-y-0.5"
                      >
                        <div
                          className="font-semibold text-foreground truncate"
                          title={loan.bookTitle || loan.itemCode || "Buku"}
                        >
                          {loan.bookTitle || loan.itemCode || "Buku"}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>{loan.loanDate}</span>
                          <span className="uppercase font-bold">{loan.status}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
