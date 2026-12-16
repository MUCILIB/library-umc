import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import Navbar from "@/components/ui/navbar";
import Footer from "@/components/Footer";
import { authClient } from "@/utils/auth-client";
import memberService, {
  type MemberProfile,
  type UpdateProfilePayload
} from "@/services/memberService";
import loanService from "@/services/loanService";
import fineService from "@/services/fineService";
import RiwayatPeminjaman from "@/components/RiwayatPeminjaman";
import FinesList from "@/components/FinesList";
import MemberCard from "@/components/MemberCard";
import SavedBooksTab from "@/components/SavedBooksTab";
import StudentRepositoryTab from "@/components/StudentRepositoryTab";
import LecturerRecommendationList from "@/components/LecturerRecommendationList";
import { useToast } from "@/hooks/useToast";
import { getSavedBookIds, syncBookmarksFromDb } from "@/utils/bookmarks";
import { Settings, Mail, BookOpen, Clock, AlertCircle, Bookmark, CreditCard, Sparkles, GraduationCap, ChevronRight, ChevronDown, Check, SlidersHorizontal, Camera, Loader2, RotateCcw, RefreshCw, KeyRound } from "lucide-react";
import type { AuthUser } from "@/types/auth";
import { getUserAvatar } from "@/lib/avatar";
import {
  MEMBER_INPUT_LIMITS,
  getIdentityNumberLabel,
  getNumericIdentityToast,
  sanitizeNumericIdentity,
} from "@/lib/identityLabel";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/utils/utils";

const FORBIDDEN_CHARS_PATTERN = /[<>{};"\\`^*|=$~]/;

const validateField = (
  name: string,
  value: string,
  identityLabel: string = "NIM/NIDN"
): string => {
  if (!value) return "";

  if (FORBIDDEN_CHARS_PATTERN.test(value)) {
    return 'Karakter seperti <, >, ;, ", \\, {, } tidak diperbolehkan.';
  }

  if (name === "institution" || name === "originRegion") {
    if (value.length > MEMBER_INPUT_LIMITS.institutionMax) {
      return `Maksimal ${MEMBER_INPUT_LIMITS.institutionMax} karakter.`;
    }
  }

  if (name === "faculty") {
    if (value.length > MEMBER_INPUT_LIMITS.facultyMax) {
      return `Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter.`;
    }
  }

  if (name === "nimNidn") {
    if (!/^\d+$/.test(value)) {
      return `${identityLabel} hanya boleh berisi angka.`;
    }
    if (value.length < MEMBER_INPUT_LIMITS.nimNidnMin) {
      return `${identityLabel} minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka.`;
    }
    if (value.length > MEMBER_INPUT_LIMITS.nimNidnMax) {
      return `${identityLabel} maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka.`;
    }
  }

  if (name === "phone") {
    if (value.length > MEMBER_INPUT_LIMITS.phoneMax) {
      return `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} digit.`;
    }
    if (!/^[0-9+\-\s()]+$/.test(value)) {
      return "Nomor telepon hanya boleh berisi angka dan simbol (+, -, ()).";
    }
    const digitsOnly = value.replace(/\D/g, "");
    if (digitsOnly.length > 0 && digitsOnly.length < 9) {
      return "Nomor telepon minimal 9 digit angka.";
    }
  }

  return "";
};

const Profile = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    data: session,
    isPending: sessionLoading,
    refetch: refetchSession
  } = authClient.useSession();
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(
    tabParam === "loans" || tabParam === "riwayat-peminjaman"
      ? "riwayat-peminjaman"
      : tabParam || "peminjaman-aktif"
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [updateLoading, setUpdateLoading] = useState(false);
  const [cardActionLoading, setCardActionLoading] = useState(false);
  const [renewalLoading, setRenewalLoading] = useState(false);
  const [activeLoanCount, setActiveLoanCount] = useState(0);
  const [unpaidFineCount, setUnpaidFineCount] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);
  const [passwordResetLoading, setPasswordResetLoading] = useState(false);
  const [phoneOtpStep, setPhoneOtpStep] = useState<"idle" | "sent">("idle");
  const [phoneOtpCode, setPhoneOtpCode] = useState("");
  const [phoneOtpLoading, setPhoneOtpLoading] = useState(false);
  const [phoneOtpDevCode, setPhoneOtpDevCode] = useState<string | null>(null);
  const [phoneOtpCooldown, setPhoneOtpCooldown] = useState(0);
  const { success, error } = useToast();
  const currentUserId = session?.user?.id;

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const [formData, setFormData] = useState<UpdateProfilePayload>({
    nimNidn: "",
    faculty: "",
    originRegion: "",
    institution: "",
    phone: ""
  });

  useEffect(() => {
    if (tabParam) {
      if (
        tabParam === "repositori-skripsi" ||
        tabParam === "repository" ||
        tabParam === "my-repository" ||
        tabParam === "repositori-saya"
      ) {
        setActiveTab("repositori-saya");
        return;
      }
      if (tabParam === "loans" || tabParam === "riwayat-peminjaman") {
        setActiveTab("riwayat-peminjaman");
      } else {
        setActiveTab(tabParam);
      }
    }
  }, [tabParam, navigate]);

  useEffect(() => {
    const currentUserId = session?.user?.id;

    // Reset profile snapshot when account context changes.
    setProfile(null);
    setFormData({
      nimNidn: "",
      faculty: "",
      originRegion: "",
      institution: "",
      phone: ""
    });
    setValidationErrors({});

    const fetchProfile = async () => {
      try {
        setLoading(true);
        const data = await memberService.getMyProfile();
        if (currentUserId && data.user?.id && data.user.id !== currentUserId) {
          return;
        }
        setProfile(data);
        const initialForm = {
          nimNidn: data.nimNidn || "",
          faculty: data.faculty || "",
          originRegion: data.originRegion || "",
          institution: data.institution || "",
          phone: data.phone || ""
        };
        setFormData(initialForm);

        // Pre-validate existing values in case data contains invalid chars
        const fetchedLabel = getIdentityNumberLabel(
          data.memberType ?? (session?.user as AuthUser | undefined)?.role
        );
        const initialErrors: Record<string, string> = {};
        Object.entries(initialForm).forEach(([k, v]) => {
          const err = validateField(k, v, fetchedLabel);
          if (err) initialErrors[k] = err;
        });
        setValidationErrors(initialErrors);
      } catch (err) {
        console.error("Profile fetch error:", err);
        setProfile(null);
      } finally {
        setLoading(false);
      }
    };

    if (session?.user) {
      fetchProfile();
    } else if (!sessionLoading && !session) {
      navigate("/login");
    }
  }, [session?.user?.id, sessionLoading, navigate]);

  useEffect(() => {
    // 1. Inisialisasi hitungan dari cache lokal seketika
    setSavedCount(getSavedBookIds(currentUserId).length);

    // 2. Sinkronkan dengan database satu kali saat user ID tersedia
    let isMounted = true;
    if (currentUserId) {
      syncBookmarksFromDb(currentUserId).then((ids) => {
        if (isMounted) setSavedCount(ids.length);
      }).catch(() => {});
    }

    // 3. Listener storage hanya membaca data lokal yang sudah berubah (tanpa trigger sync baru)
    const updateCount = () => {
      if (isMounted) setSavedCount(getSavedBookIds(currentUserId).length);
    };

    window.addEventListener("storage", updateCount);
    return () => {
      isMounted = false;
      window.removeEventListener("storage", updateCount);
    };
  }, [currentUserId]);

  const fetchedCountersRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentUserId) {
      setActiveLoanCount(0);
      setUnpaidFineCount(0);
      fetchedCountersRef.current = null;
      return;
    }

    // Hindari pemanggilan ganda jika sudah diambil untuk user yang sama
    if (fetchedCountersRef.current === currentUserId) {
      return;
    }

    const fetchProfileCounters = async () => {
      try {
        fetchedCountersRef.current = currentUserId;
        const [loans, fines] = await Promise.all([
          loanService.getMyLoanHistory(),
          fineService.getMyFines()
        ]);

        const activeLoans = loans.filter((loan) =>
          ["pending", "approved", "extended"].includes(loan.status)
        ).length;
        const unpaidFines = fines.filter(
          (fine) => fine.status === "unpaid"
        ).length;

        setActiveLoanCount(activeLoans);
        setUnpaidFineCount(unpaidFines);
      } catch (err) {
        console.error("Failed to fetch profile counters:", err);
      }
    };

    void fetchProfileCounters();
  }, [currentUserId]);

  const activeIdentityLabel = getIdentityNumberLabel(
    profile?.memberType ?? (session?.user as AuthUser | undefined)?.role
  );

  const handleInputChange = (field: keyof UpdateProfilePayload, val: string) => {
    setFormData((prev) => ({ ...prev, [field]: val }));
    const err = validateField(field, val, activeIdentityLabel);
    setValidationErrors((prev) => {
      const next = { ...prev };
      if (err) {
        next[field] = err;
      } else {
        delete next[field];
      }
      return next;
    });
  };

  const handleResetForm = () => {
    if (profile) {
      const initialForm = {
        nimNidn: profile.nimNidn || "",
        faculty: profile.faculty || "",
        originRegion: profile.originRegion || "",
        institution: profile.institution || "",
        phone: profile.phone || ""
      };
      setFormData(initialForm);
      const initialErrors: Record<string, string> = {};
      Object.entries(initialForm).forEach(([k, v]) => {
        const err = validateField(k, v, activeIdentityLabel);
        if (err) initialErrors[k] = err;
      });
      setValidationErrors(initialErrors);
      success("Formulir Direset", "Perubahan formulir dikembalikan ke data profil awal.");
    }
  };

  const handleRefreshProfile = async () => {
    try {
      setLoading(true);
      const data = await memberService.getMyProfile();
      setProfile(data);
      const newForm = {
        nimNidn: data.nimNidn || "",
        faculty: data.faculty || "",
        originRegion: data.originRegion || "",
        institution: data.institution || "",
        phone: data.phone || ""
      };
      setFormData(newForm);
      const refreshedLabel = getIdentityNumberLabel(
        data.memberType ?? (session?.user as AuthUser | undefined)?.role
      );
      const initialErrors: Record<string, string> = {};
      Object.entries(newForm).forEach(([k, v]) => {
        const err = validateField(k, v, refreshedLabel);
        if (err) initialErrors[k] = err;
      });
      setValidationErrors(initialErrors);
      success("Berhasil", "Data profil berhasil dimuat ulang dari server.");
    } catch (err: any) {
      error("Gagal", err.message || "Gagal memuat ulang data profil.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const userEmail = profile?.user?.email || authUser?.email;
    if (!userEmail) {
      error("Gagal", "Email akun tidak ditemukan.");
      return;
    }

    try {
      setPasswordResetLoading(true);
      const { error: authError } = await authClient.requestPasswordReset({
        email: userEmail,
        redirectTo: `${window.location.origin}/reset-password`
      });

      if (authError) {
        throw new Error(authError.message || "Gagal mengirim tautan reset password");
      }

      success(
        "Tautan Terkirim",
        `Instruksi reset kata sandi telah dikirim ke email: ${userEmail}`
      );
      setIsPasswordDialogOpen(false);
    } catch (err: any) {
      error("Gagal", err.message || "Gagal mengirim tautan reset kata sandi");
    } finally {
      setPasswordResetLoading(false);
    }
  };

  useEffect(() => {
    if (phoneOtpCooldown <= 0) return;
    const timer = setInterval(() => {
      setPhoneOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [phoneOtpCooldown]);

  const handleRequestProfilePhoneOtp = async () => {
    const cleanPhone = (formData.phone || "").trim();
    const digits = cleanPhone.replace(/\D/g, "");
    if (!cleanPhone || digits.length < 9 || digits.length > 15) {
      error("Nomor Tidak Valid", "Nomor telepon harus berisi 9 hingga 15 digit angka.");
      return;
    }

    try {
      setPhoneOtpLoading(true);
      const res = await memberService.requestPhoneOtp(cleanPhone);
      setPhoneOtpStep("sent");
      setPhoneOtpCode("");
      setPhoneOtpDevCode(res.devOtpCode || null);
      setPhoneOtpCooldown(res.cooldownSeconds || 60);
      success(
        "Kode OTP Dikirim",
        res.provider === "simulation"
          ? "Kode OTP simulasi telah dibuat."
          : `Kode OTP dikirim ke WhatsApp ${res.maskedPhone}.`
      );
    } catch (err: any) {
      error("Gagal Mengirim OTP", err?.message || "Gagal mengirim kode OTP");
    } finally {
      setPhoneOtpLoading(false);
    }
  };

  const handleVerifyProfilePhoneOtp = async () => {
    const cleanCode = phoneOtpCode.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      error("Kode OTP Tidak Valid", "Masukkan 6 digit kode OTP.");
      return;
    }

    try {
      setPhoneOtpLoading(true);
      const updated = await memberService.verifyPhoneOtp({
        phone: (formData.phone || "").trim(),
        code: cleanCode,
      });
      setProfile(updated);
      setFormData((prev) => ({ ...prev, phone: updated.phone || prev.phone }));
      setPhoneOtpStep("idle");
      setPhoneOtpCode("");
      setPhoneOtpDevCode(null);
      success("Nomor Terverifikasi", "Nomor telepon berhasil diverifikasi dengan kode OTP.");
    } catch (err: any) {
      error("Verifikasi Gagal", err?.message || "Kode OTP tidak valid");
    } finally {
      setPhoneOtpLoading(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    const fieldsToValidate: (keyof UpdateProfilePayload)[] = isExternal
      ? ["institution", "originRegion", "phone"]
      : ["nimNidn", "faculty", "phone"];

    const errors: Record<string, string> = {};
    for (const field of fieldsToValidate) {
      const val = formData[field] || "";
      const err = validateField(field, val, activeIdentityLabel);
      if (err) {
        errors[field] = err;
      }
    }

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      const firstError = Object.values(errors)[0];
      error("Validasi Gagal", firstError || "Mohon periksa kembali isian formulir Anda.");
      return;
    }

    try {
      setUpdateLoading(true);
      const payload: UpdateProfilePayload = isExternal
        ? {
            institution: formData.institution,
            originRegion: formData.originRegion,
            phone: formData.phone
          }
        : {
            nimNidn: formData.nimNidn,
            faculty: formData.faculty,
            phone: formData.phone
          };
      const updated = await memberService.updateMyProfile(payload);
      setProfile(updated);
      setValidationErrors({});
      success("Berhasil", "Profil berhasil diperbarui", 3000);
    } catch (err: any) {
      console.error("Update profile error:", err);
      const errMsg = err?.response?.data?.message || err?.message || "Gagal memperbarui profil";
      error("Gagal", errMsg, 5000);
    } finally {
      setUpdateLoading(false);
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      error("Format berkas harus berupa gambar (JPG, PNG, WebP)");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      error("Ukuran foto maksimal 5MB");
      return;
    }

    try {
      setAvatarUploading(true);
      const res = await memberService.uploadMyAvatar(file);
      success("Foto profil berhasil diperbarui");
      // Update local state profil & refresh session agar foto langsung tampil
      if (profile && profile.user) {
        setProfile({
          ...profile,
          user: {
            ...profile.user,
            image: res.url
          }
        });
      } else {
        const refreshed = await memberService.getMyProfile();
        setProfile(refreshed);
      }
      await refetchSession?.();
    } catch (err: any) {
      error(err.message || "Gagal mengunggah foto profil");
    } finally {
      setAvatarUploading(false);
      e.target.value = "";
    }
  };

  const handleRequestCard = async () => {
    try {
      setCardActionLoading(true);
      const updatedProfile = await memberService.requestMyMemberCard();
      setProfile(updatedProfile);
      success(
        "Pengajuan Berhasil",
        "Pengajuan kartu member berhasil dikirim ke admin",
        3000
      );
    } catch (err) {
      console.error("Request card error:", err);
      error("Gagal", "Gagal mengajukan kartu member", 5000);
    } finally {
      setCardActionLoading(false);
    }
  };

  const handleRequestRenewal = async () => {
    try {
      setRenewalLoading(true);
      const updatedProfile = await memberService.requestCardRenewal();
      setProfile(updatedProfile);
      success(
        "Pengajuan Berhasil",
        "Pengajuan perpanjangan kartu member berhasil dikirim ke admin",
        3000
      );
    } catch (err: any) {
      console.error("Request renewal error:", err);
      error("Gagal", err.message || "Gagal mengajukan perpanjangan kartu member", 5000);
    } finally {
      setRenewalLoading(false);
    }
  };

  if (sessionLoading || loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-red-700"></div>
      </div>
    );
  }

  const authUser = session?.user as AuthUser | undefined;
  const isLecturerOnly = authUser?.role === "lecturer" || authUser?.role === "dosen";
  const isStudentOrLecturer =
    authUser?.role === "student" ||
    authUser?.role === "mahasiswa" ||
    authUser?.role === "lecturer" ||
    authUser?.role === "dosen";

  // Map DB enum values to Indonesian labels for display
  const MEMBER_TYPE_LABELS: Record<string, string> = {
    student: "Mahasiswa",
    lecturer: "Dosen",
    staff: "Staf Perpustakaan",
    super_admin: "Super Admin",
    external: "Anggota Luar",
  };

  // Resolve the actual member type (prefer profile.memberType which is DB-synced)
  const resolvedMemberType = profile?.memberType ?? (authUser?.role as string | undefined);
  const isExternal = resolvedMemberType === "external";
  const cleanUserName =
    (profile?.user?.name || authUser?.name)?.replace(
      /\s*\((?:external|mahasiswa|dosen|staff)\)$/i,
      ""
    ) || "User";

  const tabs = [
    {
      id: "peminjaman-aktif",
      label: "Peminjaman Aktif",
      icon: <BookOpen size={16} className="shrink-0" />,
      count: activeLoanCount > 0 ? activeLoanCount : null
    },
    {
      id: "riwayat-peminjaman",
      label: "Riwayat Peminjaman",
      icon: <Clock size={16} className="shrink-0" />,
      count: null
    },
    {
      id: "tagihan-denda",
      label: "Tagihan & Denda",
      icon: <AlertCircle size={16} className="shrink-0" />,
      count: unpaidFineCount > 0 ? unpaidFineCount : null
    },
    ...(isStudentOrLecturer
      ? [
          {
            id: "repositori-saya",
            label: "Karya Ilmiah & Skripsi",
            icon: <GraduationCap size={16} className="shrink-0" />,
            count: null
          }
        ]
      : []),
    {
      id: "buku-disimpan",
      label: "Buku Disimpan",
      icon: <Bookmark size={16} className="shrink-0" />,
      count: savedCount > 0 ? savedCount : null
    },
    {
      id: "kartu-member",
      label: "Kartu Member",
      icon: <CreditCard size={16} className="shrink-0" />,
      count: null
    },
    ...(isLecturerOnly
      ? [{ id: "usulan-koleksi", label: "Usulan Koleksi", icon: <Sparkles size={16} className="shrink-0" />, count: null }]
      : []),
    {
      id: "edit-profil",
      label: "Pengaturan Akun",
      icon: <Settings size={16} className="shrink-0" />,
      count: null
    }
  ];

  const currentTab = tabs.find((t) => t.id === activeTab) || tabs[0];

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <Navbar />

      <style dangerouslySetInnerHTML={{__html: `
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .no-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}} />

      <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-20">
        {/* Banner with Refined Brand Gradient */}
        <div className="relative rounded-2xl overflow-hidden h-32 sm:h-40 bg-gradient-to-r from-primary/10 via-accent to-background border border-border shadow-xs">
          <div className="absolute inset-0 bg-[radial-gradient(currentColor_1px,transparent_1px)] [background-size:16px_16px] text-primary/10" />
          <div className="absolute bottom-3 left-4 sm:left-6 text-[11px] font-mono tracking-widest text-primary/80 uppercase font-semibold">
            Identitas Anggota Perpustakaan
          </div>
        </div>

        {/* Master Identity Card */}
        <div className="px-3 sm:px-6 -mt-12 sm:-mt-16 flex flex-col sm:flex-row items-center sm:items-end gap-4 sm:gap-6 mb-8 relative z-10">
          <div className="relative group shrink-0">
            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full transition-transform hover:scale-105 active:scale-95 block"
              title="Klik untuk memperbesar foto profil"
            >
              <Avatar className="w-24 h-24 sm:w-32 sm:h-32 rounded-full ring-4 ring-background shadow-lg border-2 border-border overflow-hidden bg-muted">
                <AvatarImage
                  src={getUserAvatar(profile?.user || authUser)}
                  alt={cleanUserName}
                  className="object-cover w-full h-full"
                />
                <AvatarFallback className="text-xl font-bold bg-muted text-foreground">
                  {(cleanUserName || "U")[0]?.toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </button>

            <label
              htmlFor="avatar-upload-input"
              className="absolute bottom-0 right-0 p-2 sm:p-2.5 rounded-full bg-primary text-primary-foreground shadow-md hover:bg-primary/90 cursor-pointer transition-transform hover:scale-105 active:scale-95 flex items-center justify-center border-2 border-background"
              title="Ubah Foto Profil"
            >
              {avatarUploading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Camera size={16} />
              )}
              <input
                id="avatar-upload-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={avatarUploading}
                onChange={handleAvatarFileChange}
              />
            </label>
          </div>
          <div className="flex-1 pb-1 text-center sm:text-left flex flex-col items-center sm:items-start w-full">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mb-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {cleanUserName}
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono uppercase tracking-wider border border-border bg-muted text-muted-foreground">
                {MEMBER_TYPE_LABELS[resolvedMemberType ?? ""] ?? resolvedMemberType ?? "Member"}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground font-medium mb-2">
              {isExternal
                ? profile?.institution || profile?.originRegion || "Umum"
                : profile?.faculty || "Fakultas Belum Diatur"}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
              <Mail size={12} className="text-primary shrink-0" />
              <span>{profile?.user?.email || authUser?.email}</span>
            </div>
          </div>
        </div>

        {/* MOBILE NAVIGATION: Simple Collapsible Menu (Muncul ketika diklik) */}
        <div className="block lg:hidden mb-5">
          <div className="bg-card border border-border rounded-2xl p-2 shadow-2xs">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="w-full flex items-center justify-between gap-3 p-1.5 rounded-xl hover:bg-muted/50 transition-colors text-left cursor-pointer"
              aria-expanded={isMobileMenuOpen}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  {currentTab.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground leading-none mb-1">
                    Menu Anggota
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-foreground truncate">
                      {currentTab.label}
                    </span>
                    {currentTab.count !== null && (
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-primary text-primary-foreground">
                        {currentTab.count}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/80 text-foreground border border-border/80 text-xs font-bold shrink-0">
                <SlidersHorizontal size={12} className="text-primary" />
                <span>{isMobileMenuOpen ? "Tutup" : "Pilih Menu"}</span>
                <ChevronDown
                  size={13}
                  className={`transition-transform duration-200 text-muted-foreground ${
                    isMobileMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </div>
            </button>

            {/* Menu List: Muncul simpel hanya ketika diklik */}
            {isMobileMenuOpen && (
              <div className="mt-2 pt-2 border-t border-border/70 space-y-1 animate-fade-in">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        handleTabChange(tab.id);
                        setIsMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all cursor-pointer ${
                        isActive
                          ? "bg-primary text-primary-foreground font-bold shadow-2xs"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground font-medium"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className={isActive ? "text-primary-foreground" : "text-muted-foreground"}>
                          {tab.icon}
                        </span>
                        <span>{tab.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {tab.count !== null && (
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full ${
                              isActive
                                ? "bg-background text-foreground"
                                : "bg-primary/10 text-primary border border-primary/20"
                            }`}
                          >
                            {tab.count}
                          </span>
                        )}
                        {isActive && <Check size={14} className="shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* TWO-COLUMN LAYOUT FOR DESKTOP (Master-Detail Structure) */}
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* DESKTOP SIDEBAR NAVIGATION (Col 4 of 12) */}
          <aside className="hidden lg:block lg:col-span-4 bg-card border border-border rounded-xl p-3 shadow-xs sticky top-20">
            <div className="px-3 py-2 text-[11px] font-mono uppercase tracking-widest text-muted-foreground border-b border-border/60 mb-2">
              Navigasi Keanggotaan
            </div>
            <nav className="space-y-1">
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-semibold tracking-wide transition-all cursor-pointer ${
                      isActive
                        ? "bg-primary text-primary-foreground shadow-xs font-bold"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={isActive ? "text-primary-foreground" : "text-muted-foreground"}>
                        {tab.icon}
                      </span>
                      <span>{tab.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {tab.count !== null && (
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded ${
                            isActive
                              ? "bg-background text-foreground"
                              : "bg-primary/10 text-primary border border-primary/20"
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                      <ChevronRight
                        size={14}
                        className={`transition-transform ${
                          isActive ? "translate-x-0.5 opacity-100" : "opacity-40"
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* MAIN CONTENT AREA (Col 8 of 12 on Desktop, Full on Mobile) */}
          <section className="lg:col-span-8 w-full min-h-[500px]">
            {activeTab === "peminjaman-aktif" && (
              <RiwayatPeminjaman type="active" view="grid" />
            )}
            {activeTab === "riwayat-peminjaman" && (
              <RiwayatPeminjaman type="history" view="table" />
            )}
            {activeTab === "tagihan-denda" && <FinesList />}
            {activeTab === "repositori-saya" && isStudentOrLecturer && (
              <StudentRepositoryTab />
            )}
            {activeTab === "buku-disimpan" && <SavedBooksTab />}
            {activeTab === "kartu-member" && (
              <div className="flex justify-center">
                <MemberCard
                  profile={profile}
                  requestLoading={cardActionLoading}
                  onRequestCard={handleRequestCard}
                  renewalLoading={renewalLoading}
                  onRequestRenewal={handleRequestRenewal}
                />
              </div>
            )}
            {activeTab === "usulan-koleksi" && isLecturerOnly && (
              <div className="bg-card border border-border rounded-xl p-6 md:p-8 shadow-xs">
                <LecturerRecommendationList />
              </div>
            )}
            {activeTab === "edit-profil" && (
              <div className="bg-card rounded-xl p-6 sm:p-8 border border-border shadow-xs">
                <div className="flex items-center justify-between pb-6 mb-6 border-b border-border">
                  <div>
                    <h3 className="text-lg font-bold text-foreground">
                      Pengaturan Profil
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Perbarui data identitas keanggotaan dan nomor kontak aktif Anda
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="p-2 bg-muted hover:bg-muted/80 rounded-md text-foreground transition-all cursor-pointer hover:ring-2 hover:ring-primary/20 active:scale-95 flex items-center justify-center shadow-2xs"
                        title="Opsi Pengaturan Akun"
                        aria-label="Opsi Pengaturan Akun"
                      >
                        <Settings size={18} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 bg-card border border-border shadow-md">
                      <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                        Opsi Pengaturan
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={handleResetForm}
                        className="cursor-pointer gap-2.5 text-xs font-medium py-2"
                      >
                        <RotateCcw size={14} className="text-muted-foreground" />
                        <span>Kembalikan Data Form</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={handleRefreshProfile}
                        className="cursor-pointer gap-2.5 text-xs font-medium py-2"
                      >
                        <RefreshCw size={14} className="text-muted-foreground" />
                        <span>Muat Ulang Profil</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setIsPasswordDialogOpen(true)}
                        className="cursor-pointer gap-2.5 text-xs font-medium py-2 text-primary focus:text-primary"
                      >
                        <KeyRound size={14} className="text-primary" />
                        <span>Ubah Kata Sandi</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <form onSubmit={handleUpdateProfile} className="space-y-6">
                  <div className="grid md:grid-cols-2 gap-5">
                    {isExternal ? (
                      <>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-foreground">
                              Institusi / Asal
                            </label>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {(formData.institution || "").length}/100
                            </span>
                          </div>
                          <input
                            type="text"
                            maxLength={100}
                            value={formData.institution || ""}
                            onChange={(e) =>
                              handleInputChange("institution", e.target.value)
                            }
                            className={cn(
                              "w-full bg-background border rounded-md py-2.5 px-3.5 text-sm text-foreground focus-visible:outline-none transition-all placeholder:text-muted-foreground",
                              validationErrors.institution
                                ? "border-destructive focus-visible:ring-1 focus-visible:ring-destructive"
                                : "border-input focus-visible:ring-1 focus-visible:ring-ring"
                            )}
                            placeholder="Universitas / Instansi"
                          />
                          {validationErrors.institution && (
                            <p className="text-xs text-destructive flex items-center gap-1 mt-1 font-medium">
                              <AlertCircle size={12} className="shrink-0" />
                              <span>{validationErrors.institution}</span>
                            </p>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-foreground">
                              Asal Daerah
                            </label>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {(formData.originRegion || "").length}/100
                            </span>
                          </div>
                          <input
                            type="text"
                            maxLength={100}
                            value={formData.originRegion || ""}
                            onChange={(e) =>
                              handleInputChange("originRegion", e.target.value)
                            }
                            className={cn(
                              "w-full bg-background border rounded-md py-2.5 px-3.5 text-sm text-foreground focus-visible:outline-none transition-all placeholder:text-muted-foreground",
                              validationErrors.originRegion
                                ? "border-destructive focus-visible:ring-1 focus-visible:ring-destructive"
                                : "border-input focus-visible:ring-1 focus-visible:ring-ring"
                            )}
                            placeholder="Kota / Kabupaten"
                          />
                          {validationErrors.originRegion && (
                            <p className="text-xs text-destructive flex items-center gap-1 mt-1 font-medium">
                              <AlertCircle size={12} className="shrink-0" />
                              <span>{validationErrors.originRegion}</span>
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="profile-identity-number"
                              className="text-xs font-semibold text-foreground"
                            >
                              {activeIdentityLabel}
                            </label>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {(formData.nimNidn || "").length}/{MEMBER_INPUT_LIMITS.nimNidnMax} (Min {MEMBER_INPUT_LIMITS.nimNidnMin})
                            </span>
                          </div>
                          <input
                            id="profile-identity-number"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={MEMBER_INPUT_LIMITS.nimNidnMax}
                            value={formData.nimNidn || ""}
                            onChange={(e) => {
                              const { digits, hadInvalidChars } = sanitizeNumericIdentity(
                                e.target.value,
                                MEMBER_INPUT_LIMITS.nimNidnMax
                              );
                              if (hadInvalidChars) {
                                const msg = getNumericIdentityToast(activeIdentityLabel);
                                error(msg.title, msg.description);
                              }
                              handleInputChange("nimNidn", digits);
                            }}
                            className={cn(
                              "w-full bg-background border rounded-md py-2.5 px-3.5 text-sm font-mono text-foreground focus-visible:outline-none transition-all placeholder:text-muted-foreground",
                              validationErrors.nimNidn
                                ? "border-destructive focus-visible:ring-1 focus-visible:ring-destructive"
                                : "border-input focus-visible:ring-1 focus-visible:ring-ring"
                            )}
                            placeholder={
                              activeIdentityLabel === "NIDN"
                                ? "0412345678"
                                : "22010199"
                            }
                          />
                          {validationErrors.nimNidn && (
                            <p className="text-xs text-destructive flex items-center gap-1 mt-1 font-medium">
                              <AlertCircle size={12} className="shrink-0" />
                              <span>{validationErrors.nimNidn}</span>
                            </p>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-foreground">
                              Fakultas
                            </label>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {(formData.faculty || "").length}/{MEMBER_INPUT_LIMITS.facultyMax}
                            </span>
                          </div>
                          <input
                            type="text"
                            maxLength={MEMBER_INPUT_LIMITS.facultyMax}
                            value={formData.faculty || ""}
                            onChange={(e) =>
                              handleInputChange("faculty", e.target.value)
                            }
                            className={cn(
                              "w-full bg-background border rounded-md py-2.5 px-3.5 text-sm text-foreground focus-visible:outline-none transition-all placeholder:text-muted-foreground",
                              validationErrors.faculty
                                ? "border-destructive focus-visible:ring-1 focus-visible:ring-destructive"
                                : "border-input focus-visible:ring-1 focus-visible:ring-ring"
                            )}
                            placeholder="Fakultas Teknik"
                          />
                          {validationErrors.faculty && (
                            <p className="text-xs text-destructive flex items-center gap-1 mt-1 font-medium">
                              <AlertCircle size={12} className="shrink-0" />
                              <span>{validationErrors.faculty}</span>
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-foreground">
                          Nomor WhatsApp / Telepon
                        </label>
                        {profile?.phone &&
                        formData.phone?.trim() === profile.phone.trim() &&
                        profile.phoneVerified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Check size={10} />
                            Terverifikasi OTP
                          </span>
                        ) : (formData.phone || "").trim() ? (
                          <span className="inline-flex items-center rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            Perlu Verifikasi OTP
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {(formData.phone || "").length}/20
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={20}
                        value={formData.phone || ""}
                        onChange={(e) => {
                          handleInputChange("phone", e.target.value);
                          setPhoneOtpStep("idle");
                          setPhoneOtpCode("");
                          setPhoneOtpDevCode(null);
                        }}
                        className={cn(
                          "w-full bg-background border rounded-md py-2.5 px-3.5 text-sm font-mono text-foreground focus-visible:outline-none transition-all placeholder:text-muted-foreground",
                          validationErrors.phone
                            ? "border-destructive focus-visible:ring-1 focus-visible:ring-destructive"
                            : "border-input focus-visible:ring-1 focus-visible:ring-ring"
                        )}
                        placeholder="081234567890"
                      />
                      {(formData.phone || "").trim() &&
                        (!(
                          profile?.phone &&
                          formData.phone?.trim() === profile.phone.trim() &&
                          profile.phoneVerified
                        )) && (
                          <button
                            type="button"
                            onClick={handleRequestProfilePhoneOtp}
                            disabled={phoneOtpLoading || phoneOtpCooldown > 0 || Boolean(validationErrors.phone)}
                            className="shrink-0 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50 cursor-pointer"
                          >
                            {phoneOtpLoading
                              ? "Mengirim..."
                              : phoneOtpCooldown > 0
                                ? `Kirim Ulang (${phoneOtpCooldown}d)`
                                : phoneOtpStep === "sent"
                                  ? "Kirim Ulang OTP"
                                  : "Kirim OTP"}
                          </button>
                        )}
                    </div>
                    {phoneOtpStep === "sent" && (
                      <div className="mt-2 rounded-lg border border-border bg-muted/40 p-3 space-y-2">
                        {phoneOtpDevCode && (
                          <p className="text-[11px] text-blue-700 dark:text-blue-300">
                            Mode Simulasi OTP: <strong className="font-mono">{phoneOtpDevCode}</strong>
                          </p>
                        )}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={phoneOtpCode}
                            onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                            placeholder="Masukkan 6 digit kode OTP"
                            className="flex-1 bg-background border border-input rounded-md py-2 px-3 text-sm font-mono tracking-widest text-foreground"
                          />
                          <button
                            type="button"
                            onClick={handleVerifyProfilePhoneOtp}
                            disabled={phoneOtpLoading || phoneOtpCode.length !== 6}
                            className="shrink-0 rounded-md bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                          >
                            Verifikasi OTP
                          </button>
                        </div>
                      </div>
                    )}
                    {validationErrors.phone && (
                      <p className="text-xs text-destructive flex items-center gap-1 mt-1 font-medium">
                        <AlertCircle size={12} className="shrink-0" />
                        <span>{validationErrors.phone}</span>
                      </p>
                    )}
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-border">
                    <p className="text-[11px] text-muted-foreground">
                      Pastikan nomor kontak dan {activeIdentityLabel} sesuai dengan data kampus.
                    </p>
                    <button
                      type="submit"
                      disabled={updateLoading || Object.values(validationErrors).some(Boolean)}
                      className="inline-flex items-center justify-center bg-primary text-primary-foreground px-5 py-2.5 rounded-md font-semibold text-xs tracking-wide hover:bg-primary/90 disabled:opacity-50 transition-all active:scale-[0.98] shadow-xs cursor-pointer"
                    >
                      {updateLoading ? "Menyimpan..." : "Simpan Perubahan"}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Dialog Preview Foto Profil */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="sm:max-w-md p-6 bg-card border-border">
          <DialogHeader className="mb-4 text-center sm:text-left">
            <DialogTitle className="text-base font-bold text-foreground">
              Foto Profil
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col items-center justify-center py-2">
            <div className="w-64 h-64 sm:w-80 sm:h-80 rounded-2xl overflow-hidden border border-border shadow-md bg-muted flex items-center justify-center">
              <img
                src={getUserAvatar(profile?.user || authUser)}
                alt={cleanUserName}
                className="w-full h-full object-cover"
              />
            </div>
            <p className="mt-4 text-xs text-muted-foreground text-center font-medium">
              {cleanUserName}
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Ubah Kata Sandi */}
      <Dialog open={isPasswordDialogOpen} onOpenChange={setIsPasswordDialogOpen}>
        <DialogContent className="sm:max-w-md p-6 bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-primary" />
              Ubah Kata Sandi
            </DialogTitle>
          </DialogHeader>

          <div className="py-3 space-y-3">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Tautan aman untuk mengatur ulang kata sandi akan dikirimkan ke alamat email akun Anda:
            </p>
            <div className="p-3 bg-muted rounded-lg border border-border text-xs font-mono text-foreground font-semibold flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary shrink-0" />
              <span>{profile?.user?.email || authUser?.email}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Buka tautan yang dikirimkan ke email tersebut untuk memasukkan kata sandi baru Anda.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setIsPasswordDialogOpen(false)}
              className="px-4 py-2 rounded-md border border-input text-xs font-medium hover:bg-muted transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={passwordResetLoading}
              onClick={handleSendPasswordReset}
              className="inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md font-semibold text-xs hover:bg-primary/90 disabled:opacity-50 transition-all cursor-pointer shadow-xs"
            >
              {passwordResetLoading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Mengirim...
                </>
              ) : (
                "Kirim Tautan Reset"
              )}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default Profile;
