import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileSearch,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BUNDLED_QUALIROUTES_URL,
  clearQualiroutesCache,
  fetchAndIndexBundledQualiroutes,
  getQualiroutesCacheStatus,
  getQualiroutesPdfBlobUrl,
  indexQualiroutesArrayBuffer,
  normalizeQualiroutesRef,
  QualiroutesMeta,
  QualiroutesPageRecord,
  searchQualiroutesPages,
} from '../../utils/qualiroutesDb';

interface QualiroutesModalProps {
  open: boolean;
  initialQuery?: string;
  onClose: () => void;
}

export const QualiroutesModal: React.FC<QualiroutesModalProps> = ({
  open,
  initialQuery = '',
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [indexingPct, setIndexingPct] = useState<number | null>(null);
  const [indexingLabel, setIndexingLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<QualiroutesMeta | null>(null);
  const [pages, setPages] = useState<QualiroutesPageRecord[]>([]);
  const [query, setQuery] = useState(initialQuery);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [activePageNum, setActivePageNum] = useState<number>(1);

  useEffect(() => {
    if (open && initialQuery) {
      setQuery(normalizeQualiroutesRef(initialQuery) || initialQuery);
    }
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      setLoadingStatus(true);
      const st = await getQualiroutesCacheStatus();
      if (!alive) return;
      setMeta(st.meta);
      setPages(st.pages);
      if (st.ready) {
        const url = await getQualiroutesPdfBlobUrl();
        if (alive) setPdfUrl(url);
      }
      setLoadingStatus(false);
    })();
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (pdfUrl && pdfUrl.startsWith('blob:')) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, [pdfUrl]);

  const handleLoadBundled = async () => {
    setError(null);
    setIndexingPct(0);
    setIndexingLabel('Téléchargement de Qualiroutes 2026 (CCT SPW)…');
    try {
      const res = await fetchAndIndexBundledQualiroutes((pct, page, total) => {
        setIndexingPct(pct);
        setIndexingLabel(`Indexation des articles : page ${page} / ${total}`);
      });
      setMeta(res.meta);
      setPages(res.pages);
      const url = await getQualiroutesPdfBlobUrl();
      setPdfUrl(url);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Impossible de charger Qualiroutes 2026 automatiquement. Importez le PDF manuellement.'
      );
    } finally {
      setIndexingPct(null);
      setIndexingLabel('');
    }
  };

  const handleUploadLocalPdf = async (file: File) => {
    setError(null);
    setIndexingPct(0);
    setIndexingLabel(`Lecture de ${file.name}…`);
    try {
      const buf = await file.arrayBuffer();
      const res = await indexQualiroutesArrayBuffer(buf, file.name, (pct, page, total) => {
        setIndexingPct(pct);
        setIndexingLabel(`Indexation : page ${page} / ${total}`);
      });
      setMeta(res.meta);
      setPages(res.pages);
      const url = await getQualiroutesPdfBlobUrl();
      setPdfUrl(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PDF Qualiroutes illisible.');
    } finally {
      setIndexingPct(null);
      setIndexingLabel('');
    }
  };

  const handleClearCache = async () => {
    await clearQualiroutesCache();
    setMeta(null);
    setPages([]);
    setPdfUrl(null);
  };

  const hits = useMemo(() => searchQualiroutesPages(pages, query, 40), [pages, query]);

  useEffect(() => {
    if (hits.length > 0 && initialQuery) {
      setActivePageNum(hits[0].pageNum);
    }
  }, [hits, initialQuery]);

  if (!open) return null;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-5 h-5 text-[#0B4499] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                Qualiroutes 2026 — Cahier des Charges Type SPW
              </h3>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {meta
                  ? `Base locale prête : ${meta.sourceName} (${meta.numPages} pages indexées)`
                  : 'Aucune base Qualiroutes en cache local'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadLocalPdf(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={indexingPct !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Importer PDF local
            </button>
            {meta && (
              <button
                type="button"
                onClick={() => void handleClearCache()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Vider cache
              </button>
            )}
            <a
              href={BUNDLED_QUALIROUTES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Source
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        {indexingPct !== null && (
          <div className="mx-5 mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-sky-900 tabular-nums">
              <span className="inline-flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                {indexingLabel}
              </span>
              <span>{indexingPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-sky-200 overflow-hidden">
              <div
                className="h-full bg-[#0B4499] transition-all"
                style={{ width: `${indexingPct}%` }}
              />
            </div>
          </div>
        )}

        {loadingStatus ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
            Vérification du cache Qualiroutes 2026…
          </div>
        ) : pages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-lg mx-auto space-y-4">
            <FileSearch className="w-12 h-12 text-[#0B4499]/70" />
            <div>
              <h4 className="text-base font-extrabold text-slate-900">
                Charger le référentiel Qualiroutes 2026
              </h4>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                Téléchargez et indexez une fois le document officiel Qualiroutes 2026 dans votre navigateur pour rechercher instantanément les articles (ex. C.4.1, G.1.2, enrobés, tuyaux) et ouvrir directement la page correspondante depuis chaque poste du bordereau.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={indexingPct !== null}
                onClick={() => void handleLoadBundled()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B4499] hover:bg-[#083578] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Charger Qualiroutes 2026 (officiel)
              </button>
              <button
                type="button"
                disabled={indexingPct !== null}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Importer un PDF
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
            {/* Liste résultats recherche */}
            <div className="lg:col-span-5 border-r border-slate-200 flex flex-col min-h-0">
              <div className="p-3 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Rechercher un article (A.1.2, C.4, béton, tranchée…)"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0B4499]"
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    {query.trim()
                      ? `${hits.length} résultat(s) trouvé(s)`
                      : 'Saisissez un code article ou un mot-clé'}
                  </span>
                  <span>Page active : {activePageNum} / {meta?.numPages || pages.length}</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {query.trim() && hits.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    Aucun article correspondant à « {query} ».
                  </p>
                ) : (
                  (query.trim() ? hits : pages.slice(0, 30).map((p) => ({
                    pageNum: p.pageNum,
                    snippet: p.text.slice(0, 220),
                    matchedCode: p.codes[0],
                    heading: p.headings[0],
                    score: 1,
                  }))).map((h) => (
                    <button
                      key={`qhit-${h.pageNum}`}
                      type="button"
                      onClick={() => setActivePageNum(h.pageNum)}
                      className={`w-full text-left p-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                        activePageNum === h.pageNum ? 'bg-sky-50 border-l-4 border-[#0B4499]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-mono text-xs font-bold text-[#0B4499] tabular-nums">
                          Page {h.pageNum}
                          {h.matchedCode ? ` · ${h.matchedCode}` : ''}
                        </span>
                        {h.heading && (
                          <span className="text-[10px] text-slate-500 truncate max-w-[60%]">
                            {h.heading}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-700 line-clamp-3 leading-relaxed">
                        {h.snippet}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Aperçu PDF à la page */}
            <div className="lg:col-span-7 bg-slate-100 flex flex-col min-h-0">
              {pdfUrl ? (
                <iframe
                  key={`qr-pdf-${activePageNum}`}
                  src={`${pdfUrl}#page=${activePageNum}`}
                  title={`Qualiroutes 2026 page ${activePageNum}`}
                  className="w-full h-full border-0"
                />
              ) : (
                <div className="p-6 overflow-y-auto text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {pages.find((p) => p.pageNum === activePageNum)?.text || 'Sélectionnez une page.'}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
