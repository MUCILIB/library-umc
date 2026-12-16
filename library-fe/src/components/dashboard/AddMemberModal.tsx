import { useState } from "react";
import { X, Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usersManagementService } from "@/services/dashboard/usersManagementService";
import { useToast } from "@/hooks/useToast";
import {
  MEMBER_INPUT_LIMITS,
  getIdentityNumberLabel,
  getNumericIdentityToast,
  sanitizeNumericIdentity,
} from "@/lib/identityLabel";

interface AddMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}

const ROLE_MAP: Record<string, string> = {
  Mahasiswa: "student",
  Dosen: "lecturer",
  Pegawai: "staff",
  Umum: "external",
};

export default function AddMemberModal({ isOpen, onClose, onRefresh }: AddMemberModalProps) {
  const { success, error: showError } = useToast();
  const [loading, setLoading] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    nim: "",
    prodi: "",
    accountType: "Mahasiswa",
    phone: "",
    email: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedEmail = formData.email.trim();
    const trimmedNim = formData.nim.trim();
    const trimmedProdi = formData.prodi.trim();
    const trimmedPhone = formData.phone.trim();
    const role = ROLE_MAP[formData.accountType] || "student";
    const identityLabel = getIdentityNumberLabel(role);

    if (!trimmedName || !trimmedEmail) {
      showError("Validasi Gagal", "Nama dan Email wajib diisi.");
      return;
    }
    if (trimmedName.length < MEMBER_INPUT_LIMITS.nameMin || trimmedName.length > MEMBER_INPUT_LIMITS.nameMax) {
      showError("Validasi Gagal", `Nama anggota harus ${MEMBER_INPUT_LIMITS.nameMin}–${MEMBER_INPUT_LIMITS.nameMax} karakter.`);
      return;
    }
    if (trimmedEmail.length > MEMBER_INPUT_LIMITS.emailMax) {
      showError("Validasi Gagal", `Email maksimal ${MEMBER_INPUT_LIMITS.emailMax} karakter.`);
      return;
    }
    if (trimmedNim) {
      if (!/^\d+$/.test(trimmedNim)) {
        showError("Validasi Gagal", `${identityLabel} hanya boleh berisi angka.`);
        return;
      }
      if (trimmedNim.length < MEMBER_INPUT_LIMITS.nimNidnMin || trimmedNim.length > MEMBER_INPUT_LIMITS.nimNidnMax) {
        showError("Validasi Gagal", `${identityLabel} harus ${MEMBER_INPUT_LIMITS.nimNidnMin}–${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka.`);
        return;
      }
    }
    if (trimmedProdi.length > MEMBER_INPUT_LIMITS.facultyMax) {
      showError("Validasi Gagal", `Prodi / Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter.`);
      return;
    }
    if (trimmedPhone.length > MEMBER_INPUT_LIMITS.phoneMax) {
      showError("Validasi Gagal", `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} karakter.`);
      return;
    }

    setLoading(true);
    try {
      await usersManagementService.createUser({
        name: trimmedName,
        email: trimmedEmail,
        role,
        nimNidn: trimmedNim || undefined,
        faculty: trimmedProdi || undefined,
        phone: trimmedPhone || undefined,
      });

      success("Anggota Ditambahkan", `Anggota ${formData.name} berhasil didaftarkan.`);
      if (onRefresh) onRefresh();
      setFormData({ name: "", nim: "", prodi: "", accountType: "Mahasiswa", phone: "", email: "" });
      onClose();
    } catch (err: unknown) {
      console.error("Error creating member:", err);
      showError(
        "Gagal Menambah Anggota",
        err instanceof Error ? err.message : "Terjadi kesalahan sistem saat mendaftarkan anggota."
      );
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const inputClass =
    "w-full px-4 py-3 bg-card border border-border rounded-[14px] focus:outline-none focus:ring-4 focus:ring-slate-100 dark:focus:ring-slate-800 focus:border-slate-300 dark:focus:border-slate-700 transition-all font-semibold text-foreground placeholder:text-muted-foreground text-sm";
  const labelClass = "block text-[12px] font-extrabold text-foreground mb-2";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-card w-full max-w-[700px] rounded-[24px] overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200 border border-border">
        {/* Modal Header */}
        <div className="bg-card px-6 py-5 flex items-center justify-between border-b border-border">
          <h2 className="text-foreground text-[16px] font-bold tracking-wide">Tambah Anggota Baru</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={20} strokeWidth={2.5} />
          </button>
        </div>

        {/* Modal Body / Form */}
        <form onSubmit={handleSubmit} className="p-6 md:p-8 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[12px] font-extrabold text-foreground">Nama Anggota</label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {formData.name.length}/{MEMBER_INPUT_LIMITS.nameMax}
              </span>
            </div>
            <input
              type="text"
              required
              maxLength={MEMBER_INPUT_LIMITS.nameMax}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className={inputClass}
              placeholder="Contoh: Budi Santoso"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[12px] font-extrabold text-foreground">NIM / NIDN</label>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {formData.nim.length}/{MEMBER_INPUT_LIMITS.nimNidnMax}
                </span>
              </div>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={MEMBER_INPUT_LIMITS.nimNidnMax}
                value={formData.nim}
                onChange={(e) => {
                  const identityLabel = getIdentityNumberLabel(ROLE_MAP[formData.accountType] || "student");
                  const { digits, hadInvalidChars } = sanitizeNumericIdentity(
                    e.target.value,
                    MEMBER_INPUT_LIMITS.nimNidnMax
                  );
                  if (hadInvalidChars) {
                    const msg = getNumericIdentityToast(identityLabel);
                    showError(msg.title, msg.description);
                  }
                  setFormData({ ...formData, nim: digits });
                }}
                className={`${inputClass} font-mono`}
                placeholder="Contoh: 23010001"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[12px] font-extrabold text-foreground">Prodi / Fakultas</label>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {formData.prodi.length}/{MEMBER_INPUT_LIMITS.facultyMax}
                </span>
              </div>
              <input
                type="text"
                maxLength={MEMBER_INPUT_LIMITS.facultyMax}
                value={formData.prodi}
                onChange={(e) => setFormData({ ...formData, prodi: e.target.value })}
                className={inputClass}
                placeholder="Contoh: Teknik Informatika"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className={labelClass}>Tipe Akun</label>
              <Select
                value={formData.accountType}
                onValueChange={(val) => setFormData({ ...formData, accountType: val })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih Tipe Akun" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Mahasiswa">Mahasiswa</SelectItem>
                  <SelectItem value="Dosen">Dosen</SelectItem>
                  <SelectItem value="Pegawai">Pegawai</SelectItem>
                  <SelectItem value="Umum">Umum</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[12px] font-extrabold text-foreground">No Telpon</label>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {formData.phone.length}/{MEMBER_INPUT_LIMITS.phoneMax}
                </span>
              </div>
              <input
                type="text"
                maxLength={MEMBER_INPUT_LIMITS.phoneMax}
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className={inputClass}
                placeholder="Contoh: 081234567890"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[12px] font-extrabold text-foreground">Email Aktif</label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {formData.email.length}/{MEMBER_INPUT_LIMITS.emailMax}
              </span>
            </div>
            <input
              type="email"
              required
              maxLength={MEMBER_INPUT_LIMITS.emailMax}
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className={inputClass}
              placeholder="Contoh: budi@umc.ac.id"
            />
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-6 mt-2 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-3 border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-3 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold shadow-md shadow-red-500/20 transition-all disabled:opacity-50 flex items-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                "Simpan Anggota"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
