import { useEffect, useState } from "react";
import { TablePagination } from "@/components/common/TablePagination";
import {
  Plus, Edit, Trash2, Loader, Building2
} from "lucide-react";
import Modal from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { facultyApi, type Faculty } from "@/api/client";
import { useToast } from "@/hooks/useToast";
import { MEMBER_INPUT_LIMITS } from "@/lib/identityLabel";

export default function FakultasSection() {
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<Faculty | null>(null);
  const [formData, setFormData] = useState({ name: "", code: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { success, error } = useToast();
  const itemsPerPage = 8;

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await facultyApi.list();
      setFaculties(res.data || []);
    } catch (err) {
      error("Gagal memuat data fakultas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const openAdd = () => {
    setEditing(null);
    setFormData({ name: "", code: "" });
    setIsModalOpen(true);
  };

  const openEdit = (fac: Faculty) => {
    setEditing(fac);
    setFormData({ name: fac.name, code: fac.code || "" });
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    const trimmedName = formData.name.trim();
    const trimmedCode = formData.code.trim();
    if (!trimmedName) { error("Nama fakultas wajib diisi"); return; }
    if (trimmedName.length > MEMBER_INPUT_LIMITS.facultyMax) {
      error(`Nama fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter`);
      return;
    }
    if (trimmedCode.length > MEMBER_INPUT_LIMITS.codeMax) {
      error(`Kode fakultas maksimal ${MEMBER_INPUT_LIMITS.codeMax} karakter`);
      return;
    }
    setIsSubmitting(true);
    try {
      if (editing) {
        await facultyApi.update(editing.id, formData);
        success("Fakultas diperbarui");
      } else {
        await facultyApi.create(formData);
        success("Fakultas ditambahkan");
      }
      setIsModalOpen(false);
      await fetchData();
    } catch (err: any) {
      error(err?.message || "Gagal menyimpan");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Hapus fakultas "${name}"?`)) return;
    try {
      await facultyApi.delete(id);
      success("Fakultas dihapus");
      await fetchData();
    } catch (err: any) {
      error(err?.message || "Gagal menghapus");
    }
  };

  const totalPages = Math.max(1, Math.ceil(faculties.length / itemsPerPage));
  const paginated = faculties.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Manajemen Fakultas
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Daftar dan konfigurasi fakultas Universitas Muhammadiyah Cirebon
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Plus className="size-4" />
          <span>Tambah Fakultas</span>
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader className="size-6 animate-spin text-primary" /></div>
      ) : (
        <>
          <div className="border border-border rounded-xl overflow-hidden bg-card">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-muted/50 text-muted-foreground text-xs font-semibold border-b border-border">
                  <th className="px-4 py-3 sm:px-6">Kode</th>
                  <th className="px-4 py-3 sm:px-6">Nama Fakultas</th>
                  <th className="px-4 py-3 text-right sm:px-6">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6">
                      <EmptyState
                        icon={Building2}
                        title="Belum ada data fakultas"
                        description="Daftarkan fakultas baru dengan menekan tombol Tambah Fakultas."
                      />
                    </td>
                  </tr>
                ) : paginated.map((fac) => (
                  <tr key={fac.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground sm:px-6">{fac.code || "-"}</td>
                    <td className="px-4 py-3 font-medium text-foreground sm:px-6">{fac.name}</td>
                    <td className="px-4 py-3 text-right sm:px-6">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(fac)}
                          className="inline-flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Edit fakultas"
                        >
                          <Edit className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(fac.id, fac.name)}
                          className="inline-flex size-8 items-center justify-center rounded-lg border border-border text-destructive hover:bg-destructive/10"
                          title="Hapus fakultas"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={faculties.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            label="fakultas"
          />
        </>
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editing ? "Edit Fakultas" : "Tambah Fakultas"}>
        <div className="space-y-4 p-4">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-semibold text-foreground">Nama Fakultas <span className="text-destructive">*</span></label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {formData.name.length}/{MEMBER_INPUT_LIMITS.facultyMax}
              </span>
            </div>
            <input
              name="name"
              maxLength={MEMBER_INPUT_LIMITS.facultyMax}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Contoh: Fakultas Teknik"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-semibold text-foreground">Kode Fakultas</label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {formData.code.length}/{MEMBER_INPUT_LIMITS.codeMax}
              </span>
            </div>
            <input
              name="code"
              maxLength={MEMBER_INPUT_LIMITS.codeMax}
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              placeholder="Contoh: FT (opsional)"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
              className="h-9 rounded-lg border border-border px-4 text-sm font-medium text-muted-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSubmitting}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {isSubmitting && <Loader className="size-4 animate-spin" />}
              <span>{editing ? "Perbarui" : "Simpan"}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
