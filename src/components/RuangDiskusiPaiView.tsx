import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Heart,
  Link2,
  MessageCircle,
  MessageSquareText,
  Radio,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  addPaiDiscussionReply,
  createPaiDiscussionPost,
  deletePaiDiscussionPost,
  subscribePaiDiscussions,
  togglePaiDiscussionLike,
} from '../lib/communityPresensiRepo';
import { extractDisplayError } from '../lib/firestoreRepo';
import { AuthUser, DiscussionCategory, PaiDiscussionPost } from '../types/administrasi';

interface RuangDiskusiPaiViewProps {
  user: AuthUser;
}

const CATEGORIES: DiscussionCategory[] = [
  'Materi Ajar',
  'Tips Mengajar',
  'Praktik Baik',
  'Tanya Jawab',
];

export const RuangDiskusiPaiView: React.FC<RuangDiskusiPaiViewProps> = ({ user }) => {
  const [posts, setPosts] = useState<PaiDiscussionPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [filterCat, setFilterCat] = useState<'Semua' | DiscussionCategory>('Semua');
  const [search, setSearch] = useState('');

  const [kategori, setKategori] = useState<DiscussionCategory>('Materi Ajar');
  const [judul, setJudul] = useState('');
  const [isi, setIsi] = useState('');
  const [tautanMateri, setTautanMateri] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribePaiDiscussions(
      (list) => {
        setPosts(list);
        setError('');
        setLoading(false);
      },
      (msg) => {
        setError(msg);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  function notify(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!judul.trim() || !isi.trim()) {
      notify('error', 'Judul dan isi diskusi wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      await createPaiDiscussionPost(user, {
        kategori,
        judul: judul.trim(),
        isi: isi.trim(),
        tautan_materi: tautanMateri.trim(),
      });
      setJudul('');
      setIsi('');
      setTautanMateri('');
      notify('success', 'Topik diskusi berhasil diterbitkan secara real-time untuk rekan sejawat.');
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal mengirim topik diskusi.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReply(post: PaiDiscussionPost) {
    const draft = (replyDrafts[post.id] || '').trim();
    if (!draft) return;
    setBusyPostId(post.id);
    try {
      await addPaiDiscussionReply(post, user, draft);
      setReplyDrafts((prev) => ({ ...prev, [post.id]: '' }));
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal mengirim balasan.'));
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleToggleLike(post: PaiDiscussionPost) {
    setBusyPostId(post.id);
    try {
      await togglePaiDiscussionLike(post, user.id);
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal memperbarui apresiasi.'));
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleDeletePost(postId: string) {
    setBusyPostId(postId);
    try {
      await deletePaiDiscussionPost(postId);
      setConfirmDeleteId(null);
      notify('success', 'Topik diskusi telah dihapus.');
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal menghapus topik diskusi.'));
    } finally {
      setBusyPostId(null);
    }
  }

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (filterCat !== 'Semua' && p.kategori !== filterCat) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.judul.toLowerCase().includes(q) ||
          p.isi.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [posts, filterCat, search]);

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-5 w-5 text-[#15803D]" />
              <h2 className="text-lg font-bold text-[#0F2417]">Ruang Diskusi Guru PAI (Real-Time)</h2>
            </div>
            <p className="text-xs text-[#4A6B56]">
              Forum kolaborasi antar guru Pendidikan Agama Islam SMK Negeri Karangpucung untuk berbagi materi ajar, tips pembelajaran, dan praktik baik secara langsung.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#14532D] shrink-0 self-start sm:self-auto">
            <Radio className="h-3.5 w-3.5 text-[#15803D]" />
            <span>Sinkron Real-Time</span>
            <span className="font-mono-num">({posts.length} Topik)</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Composer Card */}
        <form
          onSubmit={handleCreatePost}
          className="lg:col-span-4 rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5 lg:sticky lg:top-20"
        >
          <h3 className="text-sm font-bold text-[#0F2417] border-b border-[#E2F0E5] pb-2.5">
            Bagikan Materi atau Tips Baru
          </h3>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kategori Topik</label>
            <select
              value={kategori}
              onChange={(e) => setKategori(e.target.value as DiscussionCategory)}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Judul Topik <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
              placeholder="Contoh: Metode Tutor Sebaya untuk Hafalan QS. Al-Maidah: 48"
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Isi Materi / Tips Pengajaran <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={5}
              maxLength={5000}
              value={isi}
              onChange={(e) => setIsi(e.target.value)}
              placeholder="Tuliskan pengalaman, strategi kelas, atau poin materi yang ingin dibagikan kepada rekan guru PAI..."
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E462B] mb-1">
              Tautan Materi / LKPD / Slide (Opsional)
            </label>
            <input
              type="url"
              maxLength={500}
              value={tautanMateri}
              onChange={(e) => setTautanMateri(e.target.value)}
              placeholder="https://drive.google.com/..."
              className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Menerbitkan...' : 'Kirim ke Ruang Diskusi'}
          </button>
        </form>

        {/* Live Discussion Feed */}
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(['Semua', ...CATEGORIES] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFilterCat(c)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    filterCat === c
                      ? 'bg-[#14532D] text-white'
                      : 'border border-[#CBE3D0] bg-[#F3FAF4] text-[#14532D] hover:bg-[#EAF5EC]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="relative sm:w-60">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#4A6B56]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari diskusi atau penulis..."
                className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-3 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">{error}</div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-32 animate-pulse rounded-xl border border-[#CBE3D0] bg-white" />
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBE3D0] bg-white p-10 text-center">
              <p className="text-sm font-bold text-[#14532D]">Belum Ada Topik Diskusi</p>
              <p className="mt-1 text-xs text-[#4A6B56]">
                Mulai bagikan materi ajar atau tips pembelajaran pertama Anda melalui formulir di samping.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPosts.map((post) => {
                const isExpanded = expandedPostId === post.id;
                const liked = post.likes.includes(user.id);
                const canDelete = user.role === 'admin' || post.authorId === user.id;
                const formattedTime = new Date(post.created_at).toLocaleString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <article
                    key={post.id}
                    className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[#EAF5EC] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                            {post.kategori}
                          </span>
                          <span className="text-xs font-semibold text-[#1E462B]">{post.authorName}</span>
                          <span className="text-[11px] text-[#4A6B56] font-mono-num">{formattedTime}</span>
                        </div>
                        <h4 className="text-sm font-bold text-[#0F2417]">{post.judul}</h4>
                      </div>

                      {canDelete && (
                        <div className="shrink-0">
                          {confirmDeleteId === post.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyPostId === post.id}
                                onClick={() => handleDeletePost(post.id)}
                                className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(post.id)}
                              title="Hapus topik"
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">{post.isi}</p>

                    {post.tautan_materi && /^https?:\/\//i.test(post.tautan_materi) && (
                      <a
                        href={post.tautan_materi}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-semibold text-[#15803D] hover:bg-[#EAF5EC]"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        Buka Tautan Materi
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}

                    <div className="flex items-center gap-3 pt-2 border-t border-[#E2F0E5]">
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => handleToggleLike(post)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          liked
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-[#F3FAF4] text-[#14532D] border border-[#CBE3D0] hover:bg-[#EAF5EC]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-rose-600 text-rose-600' : ''}`} />
                        <span className="font-mono-num">{post.likes.length}</span>
                        <span>Bermanfaat</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedPostId(isExpanded ? null : post.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#F3FAF4]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span className="font-mono-num">{post.replies.length}</span>
                        <span>{isExpanded ? 'Tutup Balasan' : 'Diskusikan'}</span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-2 rounded-xl border border-[#E2F0E5] bg-[#F8FCF9] p-3.5 space-y-3">
                        {post.replies.length === 0 ? (
                          <p className="text-xs text-[#4A6B56]">Belum ada balasan. Jadilah yang pertama menanggapi.</p>
                        ) : (
                          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                            {post.replies.map((rep) => (
                              <div key={rep.id} className="rounded-lg border border-[#CBE3D0] bg-white p-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-[#14532D]">{rep.authorName}</span>
                                  <span className="text-[10px] text-[#4A6B56] font-mono-num">
                                    {new Date(rep.created_at).toLocaleString('id-ID', {
                                      day: 'numeric',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-700 whitespace-pre-line">{rep.isi}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={1200}
                            value={replyDrafts[post.id] || ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            placeholder="Tulis balasan atau masukan untuk rekan sejawat..."
                            className="flex-1 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyPostId === post.id || !(replyDrafts[post.id] || '').trim()}
                            onClick={() => handleSendReply(post)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Balas
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
