import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileArchive,
  FileCheck2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { JdtEntry, PcDossierMeta, Project } from '../types';
import {
  computeCanonicalJdtDigest,
  generateSignableBatchJdtPdfBlob,
  generateSignableIndividualJdtZipBlob,
  generateSignableJdtPdfBlob,
  generateSignableWeeklyJdtZipBlob,
  VerifiedEidPdfReport,
  VerifiedPdfSignatureInfo,
  verifyEidSignedPdf,
} from '../utils/eidSigning';
import { downloadBlobFile } from '../utils/pcArchiveExport';
import { formatDateFrShort } from '../utils/jdtHelpers';

interface JdtEidCertificationModalProps {
  open: boolean;
  entries: JdtEntry[];
  project: Project;
  meta?: PcDossierMeta;
  controllerName: string;
  signerRole?: 'controleur' | 'conducteur';
  onClose: () => void;
  onApplyEidCertification: (payload: {
    entries: JdtEntry[];
    controleurSig: VerifiedPdfSignatureInfo;
    entrepreneurSig?: VerifiedPdfSignatureInfo;
    pdfSha256: string;
    canonicalDigests: Record<string, string>;
  }) => Promise<void>;
}

interface MultiFileVerificationItem {
  report: VerifiedEidPdfReport;
  matchedEntries: JdtEntry[];
  exactCount: number;
  validSig: VerifiedPdfSignatureInfo | null;
  secondValidSig?: VerifiedPdfSignatureInfo;
}

const normalizePersonTokens = (raw: string): string[] =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length > 1);

const isSameSignerPerson = (
  a: VerifiedPdfSignatureInfo | null | undefined,
  b: VerifiedPdfSignatureInfo | null | undefined
): boolean => {
  if (!a || !b) return false;
  if (
    a.certThumbprintSha256 &&
    b.certThumbprintSha256 &&
    a.certThumbprintSha256.toLowerCase() === b.certThumbprintSha256.toLowerCase()
  ) {
    return true;
  }
  const tokensA = new Set(normalizePersonTokens(a.signerDisplayName || a.signerCommonName || ''));
  const tokensB = new Set(normalizePersonTokens(b.signerDisplayName || b.signerCommonName || ''));
  if (tokensA.size < 2 || tokensB.size < 2) return false;
  const [smaller, larger] = tokensA.size <= tokensB.size ? [tokensA, tokensB] : [tokensB, tokensA];
  return Array.from(smaller).every((t) => larger.has(t));
};

export const JdtEidCertificationModal: React.FC<JdtEidCertificationModalProps> = ({
  open,
  entries,
  project,
  meta,
  controllerName,
  signerRole = 'controleur',
  onClose,
  onApplyEidCertification,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [canonicalDigests, setCanonicalDigests] = useState<Record<string, string>>({});
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatingZipMode, setGeneratingZipMode] = useState<'week' | 'unit' | null>(null);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [pdfDownloaded, setPdfDownloaded] = useState(false);
  const [verifyingPdf, setVerifyingPdf] = useState(false);
  const [verifyProgress, setVerifyProgress] = useState<{ done: number; total: number } | null>(null);
  const [verifyReport, setVerifyReport] = useState<VerifiedEidPdfReport | null>(null);
  const [multiReports, setMultiReports] = useState<MultiFileVerificationItem[]>([]);
  const [showAllSigs, setShowAllSigs] = useState(false);
  const [selectedCtrlIdx, setSelectedCtrlIdx] = useState<number>(0);
  const [applySecondAsEntrepreneur, setApplySecondAsEntrepreneur] = useState<boolean>(false);
  const [savingCert, setSavingCert] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPdfDownloaded(false);
      setVerifyReport(null);
      setMultiReports([]);
      setShowAllSigs(false);
      setErrorMsg(null);
      setSelectedCtrlIdx(0);
      setApplySecondAsEntrepreneur(false);
      setZipProgress(null);
      setVerifyProgress(null);
      setSaveProgress(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const out: Record<string, string> = {};
        for (const e of entries) {
          const { fullHex } = await computeCanonicalJdtDigest(e, project.code);
          out[e.id] = fullHex;
        }
        if (!cancelled) setCanonicalDigests(out);
      } catch {
        // handled on export/verify
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, entries, project.code]);

  const refMatchInfo = useMemo(() => {
    if (!verifyReport) return null;
    const refMap = new Map(
      verifyReport.embeddedRefs.map((r) => [r.entryId, r.shortDigest.toUpperCase()])
    );
    let matchedCount = 0;
    let exactDigestCount = 0;
    let tamperedCount = 0;

    for (const e of entries) {
      const foundShort = refMap.get(e.id);
      if (foundShort) {
        matchedCount += 1;
        const expected = (canonicalDigests[e.id] || '').slice(0, foundShort.length).toUpperCase();
        if (expected && foundShort === expected) {
          exactDigestCount += 1;
        } else if (expected) {
          tamperedCount += 1;
        }
      }
    }
    return {
      hasEmbeddedRefs: verifyReport.embeddedRefs.length > 0,
      matchedCount,
      exactDigestCount,
      tamperedCount,
      totalTarget: entries.length,
    };
  }, [verifyReport, entries, canonicalDigests]);

  if (!open || entries.length === 0) return null;

  const isBatch = entries.length > 1;
  const isMultiMode = multiReports.length > 0;
  const readyMultiItems = multiReports.filter(
    (item) => item.matchedEntries.length > 0 && item.validSig?.mathValid
  );
  const readyMultiEntryCount = readyMultiItems.reduce(
    (sum, item) => sum + item.matchedEntries.length,
    0
  );
  const invalidOrUnmatchedMulti = multiReports.filter(
    (item) => item.matchedEntries.length === 0 || !item.validSig?.mathValid
  );

  const userSigs = verifyReport?.userSignatures || [];
  const validUserSigsCount = userSigs.filter((s) => s.mathValid).length;
  const selectedCtrlSig = userSigs[selectedCtrlIdx] || userSigs[0] || null;
  const secondValidSig =
    userSigs.length > 1
      ? userSigs.find((_, idx) => idx !== selectedCtrlIdx && userSigs[idx].mathValid)
      : undefined;
  const eligibleEntrepreneurSig =
    selectedCtrlSig && userSigs.length > 1
      ? userSigs.find(
          (s, idx) =>
            idx !== selectedCtrlIdx &&
            s.mathValid &&
            !isSameSignerPerson(selectedCtrlSig, s)
        )
      : undefined;
  const isSecondSamePerson = Boolean(secondValidSig && !eligibleEntrepreneurSig);

  const handleDownloadPdf = async () => {
    setErrorMsg(null);
    setGeneratingPdf(true);
    try {
      if (isBatch) {
        const res = await generateSignableBatchJdtPdfBlob({
          entries,
          project,
          meta,
          controllerName,
        });
        setCanonicalDigests(res.digestsByEntryId);
        downloadBlobFile(res.blob, res.fileName);
      } else {
        const res = await generateSignableJdtPdfBlob({
          entry: entries[0],
          project,
          meta,
          controllerName,
        });
        setCanonicalDigests({ [entries[0].id]: res.canonicalDigest });
        downloadBlobFile(res.blob, res.fileName);
      }
      setPdfDownloaded(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de générer le PDF JDT à signer.'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadWeeklyZip = async () => {
    setErrorMsg(null);
    setGeneratingZipMode('week');
    setZipProgress(null);
    try {
      const res = await generateSignableWeeklyJdtZipBlob({
        entries,
        project,
        meta,
        controllerName,
        onProgress: (done, total) => setZipProgress({ done, total }),
      });
      setCanonicalDigests(res.digestsByEntryId);
      downloadBlobFile(res.blob, res.fileName);
      setPdfDownloaded(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de générer le ZIP par semaine.'
      );
    } finally {
      setGeneratingZipMode(null);
      setZipProgress(null);
    }
  };

  const handleDownloadIndividualZip = async () => {
    setErrorMsg(null);
    setGeneratingZipMode('unit');
    setZipProgress({ done: 0, total: entries.length });
    try {
      const res = await generateSignableIndividualJdtZipBlob({
        entries,
        project,
        meta,
        controllerName,
        onProgress: (done, total) => setZipProgress({ done, total }),
      });
      setCanonicalDigests(res.digestsByEntryId);
      downloadBlobFile(res.blob, res.fileName);
      setPdfDownloaded(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de générer le ZIP de PDF individuels.'
      );
    } finally {
      setGeneratingZipMode(null);
      setZipProgress(null);
    }
  };

  const handleInspectSignedFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    setVerifyReport(null);
    setMultiReports([]);
    setShowAllSigs(false);
    setVerifyingPdf(true);

    try {
      if (files.length === 1) {
        const file = files[0];
        const ab = await file.arrayBuffer();
        const report = await verifyEidSignedPdf(ab, file.name);
        if (report.userSignatures.length === 0) {
          setErrorMsg(
            'Aucune signature numérique PKCS#7 / eID détectée dans ce PDF. Vérifiez que le document a bien été signé via Adobe Acrobat Reader, PDF-XChange ou esign.belgium.be avant de l’importer.'
          );
        }
        setVerifyReport(report);
        const firstValidIdx = report.userSignatures.findIndex((s) => s.mathValid);
        setSelectedCtrlIdx(firstValidIdx >= 0 ? firstValidIdx : 0);
        return;
      }

      // Mode multi-fichiers : associer chaque PDF individuel signé à sa fiche JDT via BOC-JDT-REF
      const entryById = new Map(entries.map((e) => [e.id, e]));
      const results: MultiFileVerificationItem[] = [];
      setVerifyProgress({ done: 0, total: files.length });

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const ab = await file.arrayBuffer();
        const report = await verifyEidSignedPdf(ab, file.name);
        const matchedMap = new Map<string, JdtEntry>();
        let exactCount = 0;

        for (const ref of report.embeddedRefs) {
          const found = entryById.get(ref.entryId);
          if (found) {
            matchedMap.set(found.id, found);
            const expected = (canonicalDigests[found.id] || '')
              .slice(0, ref.shortDigest.length)
              .toUpperCase();
            if (expected && ref.shortDigest.toUpperCase() === expected) {
              exactCount += 1;
            }
          }
        }

        const validSig = report.userSignatures.find((s) => s.mathValid) || null;
        const secondSig = validSig
          ? report.userSignatures.find(
              (s) => s !== validSig && s.mathValid && !isSameSignerPerson(validSig, s)
            )
          : undefined;

        results.push({
          report,
          matchedEntries: Array.from(matchedMap.values()),
          exactCount,
          validSig,
          secondValidSig: secondSig,
        });
        setVerifyProgress({ done: i + 1, total: files.length });
      }

      setMultiReports(results);
      if (results.every((r) => !r.validSig)) {
        setErrorMsg('Aucune signature numérique PKCS#7 / eID valide détectée dans les fichiers importés.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de l’analyse cryptographique du ou des PDF.'
      );
    } finally {
      setVerifyingPdf(false);
      setVerifyProgress(null);
    }
  };

  const handleConfirm = async () => {
    setErrorMsg(null);
    setSavingCert(true);
    try {
      if (isMultiMode) {
        if (readyMultiItems.length === 0) return;
        setSaveProgress({ done: 0, total: readyMultiItems.length });
        for (let i = 0; i < readyMultiItems.length; i++) {
          const item = readyMultiItems[i];
          const itemDigests: Record<string, string> = {};
          for (const e of item.matchedEntries) {
            itemDigests[e.id] = canonicalDigests[e.id] || '';
          }
          await onApplyEidCertification({
            entries: item.matchedEntries,
            controleurSig: item.validSig!,
            entrepreneurSig:
              applySecondAsEntrepreneur && item.secondValidSig ? item.secondValidSig : undefined,
            pdfSha256: item.report.pdfSha256,
            canonicalDigests: itemDigests,
          });
          setSaveProgress({ done: i + 1, total: readyMultiItems.length });
        }
        onClose();
        return;
      }

      if (!verifyReport || !selectedCtrlSig || !selectedCtrlSig.mathValid) return;
      await onApplyEidCertification({
        entries,
        controleurSig: selectedCtrlSig,
        entrepreneurSig:
          applySecondAsEntrepreneur && eligibleEntrepreneurSig
            ? eligibleEntrepreneurSig
            : undefined,
        pdfSha256: verifyReport.pdfSha256,
        canonicalDigests,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer la certification eID.'
      );
    } finally {
      setSavingCert(false);
      setSaveProgress(null);
    }
  };

  const canConfirm = isMultiMode
    ? readyMultiItems.length > 0 && !savingCert
    : Boolean(selectedCtrlSig?.mathValid && !savingCert);

  const visibleSigs =
    userSigs.length > 5 && !showAllSigs ? userSigs.slice(0, 3) : userSigs;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0a5b9c] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {signerRole === 'conducteur'
                  ? 'Contre-signature conducteur par eID belge (PAdES PDF)'
                  : 'Certification officielle par eID belge (PAdES PDF)'}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {project.code} ·{' '}
                {isBatch
                  ? `${entries.length} journaux sélectionnés (2 champs eID par page)`
                  : `Journal N° ${entries[0].journalNum} du ${formatDateFrShort(entries[0].date)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {errorMsg && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-rose-900 font-semibold flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Étape 1 */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                1. Télécharger les fichiers prêts à signer (champ eID pré-placé)
              </div>
              {pdfDownloaded && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                  <CheckCircle2 className="w-3 h-3" />
                  Téléchargé
                </span>
              )}
            </div>
            <p className="text-slate-600 leading-relaxed">
              Chaque page intègre <strong>2 champs de signature eID pré-positionnés</strong> : 1 dans <em>Le préposé à la surveillance</em> (<code>Sig_Ctrl_JDT_…</code>) puis 1 dans <em>L’entrepreneur / Conducteur</em> (<code>Sig_Ent_JDT_…</code>).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={generatingPdf || Boolean(generatingZipMode)}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {generatingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {isBatch
                  ? `PDF groupé (${entries.length} × 2 champs)`
                  : `Télécharger le PDF JDT N° ${entries[0].journalNum}`}
              </button>
              {isBatch && (
                <>
                  <button
                    type="button"
                    disabled={generatingPdf || Boolean(generatingZipMode)}
                    onClick={() => void handleDownloadWeeklyZip()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-600/40 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold cursor-pointer disabled:opacity-50"
                  >
                    {generatingZipMode === 'week' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileArchive className="w-4 h-4" />
                    )}
                    {generatingZipMode === 'week' && zipProgress
                      ? `Semaines (${zipProgress.done}/${zipProgress.total})…`
                      : 'ZIP par semaine (1 PDF/sem.)'}
                  </button>
                  <button
                    type="button"
                    disabled={generatingPdf || Boolean(generatingZipMode)}
                    onClick={() => void handleDownloadIndividualZip()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0a5b9c]/35 bg-white hover:bg-[#0a5b9c]/5 text-[#0a5b9c] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {generatingZipMode === 'unit' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileArchive className="w-4 h-4" />
                    )}
                    {generatingZipMode === 'unit' && zipProgress
                      ? `ZIP (${zipProgress.done}/${zipProgress.total})…`
                      : `ZIP individuels (${entries.length} PDF)`}
                  </button>
                </>
              )}
              {!isBatch && canonicalDigests[entries[0].id] && (
                <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-2 py-1 rounded">
                  SHA-256 : {canonicalDigests[entries[0].id].slice(0, 20)}…
                </span>
              )}
            </div>
          </div>

          {/* Étape 2 */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/70">
            <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
              2. Signer sans rouvrir le fichier (Préposé puis Conducteur)
            </div>
            <p className="text-slate-600 leading-relaxed">
              Ouvrez le PDF (groupé ou d’une semaine) dans <strong>Adobe Acrobat Reader</strong> (100 % gratuit, recommandé avec le logiciel eID belge) ou <strong>Foxit PDF Reader</strong>. Dans le panneau <em>Signatures</em>, tous les champs <strong>Préposé</strong> (<code>Sig_Ctrl_…</code>) sont regroupés en premier, suivis des champs <strong>Conducteur</strong> (<code>Sig_Ent_…</code>) : enchaînez vos signatures (PIN demandé 1 fois par signature) sans fermer ni rouvrir le PDF.
            </p>
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
              Important : dans Acrobat Reader, <strong>ne cochez pas</strong> « Verrouiller le document après la signature » tant qu’il reste des champs à signer (y compris ceux du Conducteur), et écrasez simplement le même fichier à l’enregistrement pour rester sur le document ouvert.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="https://esign.belgium.be"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0a5b9c]/35 bg-white hover:bg-[#0a5b9c]/5 text-[#0a5b9c] font-bold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Ouvrir esign.belgium.be (SPF BOSA)
              </a>
              <span className="text-[11px] text-slate-500">
                Votre code PIN eID reste strictement sur votre lecteur matériel.
              </span>
            </div>
          </div>

          {/* Étape 3 */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
              3. Importer le PDF groupé signé (ou plusieurs PDF individuels signés)
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                if (list.length > 0) {
                  void handleInspectSignedFiles(list);
                  e.target.value = '';
                }
              }}
            />

            <button
              type="button"
              disabled={verifyingPdf}
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-xl border-2 border-dashed border-[#0a5b9c]/40 hover:border-[#0a5b9c] bg-[#0a5b9c]/[0.03] hover:bg-[#0a5b9c]/[0.06] py-4 px-4 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              {verifyingPdf ? (
                <>
                  <Loader2 className="w-5 h-5 text-[#0a5b9c] animate-spin" />
                  <span className="font-bold text-slate-800">
                    {verifyProgress
                      ? `Vérification cryptographique (${verifyProgress.done}/${verifyProgress.total})…`
                      : 'Vérification cryptographique CMS / PKCS#7 en cours…'}
                  </span>
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5 text-[#0a5b9c]" />
                  <span className="font-bold text-slate-900">
                    Sélectionner le PDF signé (ou un lot de PDF individuels signés)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Contrôle WebCrypto de chaque bloc PKCS#7 (/ByteRange) et extraction des certificats X.509
                  </span>
                </>
              )}
            </button>

            {/* Rapport multi-fichiers */}
            {isMultiMode && (
              <div className="space-y-2 pt-1">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-[#0a5b9c]" />
                      {multiReports.length} PDF analysé(s)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                      {readyMultiEntryCount} JDT prêt(s) à certifier
                    </span>
                  </div>
                  {invalidOrUnmatchedMulti.length > 0 && (
                    <div className="rounded-lg bg-amber-100 text-amber-950 px-2.5 py-1.5 text-[11px] font-semibold flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                      <span>
                        {invalidOrUnmatchedMulti.length} fichier(s) ignoré(s) (non associé à une fiche de ce lot ou sans signature valide).
                      </span>
                    </div>
                  )}
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                  {multiReports.map((item, idx) => {
                    const ok = Boolean(item.matchedEntries.length > 0 && item.validSig?.mathValid);
                    const label =
                      item.matchedEntries.length === 1
                        ? `JDT N° ${item.matchedEntries[0].journalNum} (${formatDateFrShort(item.matchedEntries[0].date)})`
                        : item.matchedEntries.length > 1
                        ? `${item.report.fileName} (${item.matchedEntries.length} JDT)`
                        : item.report.fileName;
                    return (
                      <div
                        key={`multi-${item.report.pdfSha256}-${idx}`}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{label}</div>
                          <div className="text-slate-500 truncate">
                            {item.validSig
                              ? `${item.validSig.signerDisplayName}${item.validSig.belgianEidDetected ? ' · eID' : ''}`
                              : 'Aucune signature valide'}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-bold shrink-0 ${
                            ok
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {ok
                            ? item.exactCount === item.matchedEntries.length
                              ? 'Exact'
                              : 'Valide'
                            : 'Ignoré'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Rapport de vérification mono-fichier */}
            {verifyReport && !isMultiMode && (
              <div className="space-y-2.5 pt-1">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-[#0a5b9c]" />
                      {verifyReport.fileName}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      SHA-256 PDF : {verifyReport.pdfSha256.slice(0, 18)}…
                    </span>
                  </div>

                  {userSigs.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span>
                        {validUserSigsCount}/{userSigs.length} signature(s) PKCS#7 valide(s) détectée(s)
                        {isBatch && userSigs.length >= entries.length
                          ? ' — couverture complète des JDT.'
                          : ''}
                      </span>
                      {userSigs.length > 5 && (
                        <button
                          type="button"
                          onClick={() => setShowAllSigs((v) => !v)}
                          className="inline-flex items-center gap-1 text-[#0a5b9c] font-bold cursor-pointer"
                        >
                          {showAllSigs ? (
                            <>
                              Réduire <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              Tout afficher ({userSigs.length}) <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {refMatchInfo && (
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold flex items-start gap-1.5 ${
                        refMatchInfo.tamperedCount > 0
                          ? 'bg-amber-100 text-amber-950'
                          : refMatchInfo.exactDigestCount === refMatchInfo.totalTarget
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-sky-50 text-sky-900'
                      }`}
                    >
                      {refMatchInfo.exactDigestCount === refMatchInfo.totalTarget ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
                          <span>
                            Empreinte B.O.C vérifiée : {refMatchInfo.exactDigestCount}/
                            {refMatchInfo.totalTarget} fiche(s) exactement concordante(s).
                          </span>
                        </>
                      ) : refMatchInfo.tamperedCount > 0 ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                          <span>
                            Le JDT a été modifié dans B.O.C depuis l’export de ce PDF ({refMatchInfo.matchedCount} réf. trouvée(s), {refMatchInfo.exactDigestCount} exacte(s)). Ré-exportez le PDF si les données ont changé.
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-700" />
                          <span>
                            PDF externe ou sans balise B.O.C détectée ({verifyReport.userSignatures.length} signature(s) PKCS#7 trouvée(s)). Vérifiez qu’il s’agit bien du bon JDT.
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {visibleSigs.map((sig, idx) => {
                  const isSelectedCtrl = idx === selectedCtrlIdx;
                  return (
                    <div
                      key={`sig-${sig.index}-${idx}`}
                      className={`rounded-xl border p-3 space-y-2 ${
                        sig.mathValid
                          ? isSelectedCtrl
                            ? 'border-emerald-400 bg-emerald-50/60'
                            : 'border-slate-200 bg-white'
                          : 'border-rose-300 bg-rose-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {sig.mathValid ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[11px]">
                              <ShieldCheck className="w-3 h-3" />
                              Signature #{idx + 1} valide
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[11px]">
                              <ShieldAlert className="w-3 h-3" />
                              Signature #{idx + 1} invalide
                            </span>
                          )}
                          {sig.belgianEidDetected && (
                            <span className="px-2 py-0.5 rounded bg-[#0a5b9c] text-white font-bold text-[11px]">
                              eID belge détectée
                            </span>
                          )}
                          {sig.subFilter && sig.subFilter !== 'unknown' && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                              {sig.subFilter}
                            </span>
                          )}
                        </div>

                        {userSigs.length > 1 && sig.mathValid && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-700">
                            <input
                              type="radio"
                              name="ctrl-sig-select"
                              checked={isSelectedCtrl}
                              onChange={() => setSelectedCtrlIdx(idx)}
                            />
                            Signature Contrôleur
                          </label>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                        <div>
                          <span className="font-semibold text-slate-500">Titulaire : </span>
                          <span className="font-bold text-slate-900">{sig.signerDisplayName}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-500">Émetteur : </span>
                          <span className="font-semibold">{sig.issuerDisplay || '—'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-500">N° certificat : </span>
                          <span className="font-mono">{sig.certSerialHex || '—'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-500">Date signature : </span>
                          <span>
                            {sig.signingTimeIso
                              ? new Date(sig.signingTimeIso).toLocaleString('fr-BE')
                              : '—'}
                          </span>
                        </div>
                        {sig.certThumbprintSha256 && (
                          <div className="sm:col-span-2">
                            <span className="font-semibold text-slate-500">Empreinte cert. SHA-256 : </span>
                            <span className="font-mono text-[10px]">
                              {sig.certThumbprintSha256.slice(0, 32)}…
                            </span>
                          </div>
                        )}
                      </div>

                      {sig.belgianEidIndicators.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {sig.belgianEidIndicators.map((ind, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600"
                            >
                              {ind}
                            </span>
                          ))}
                        </div>
                      )}

                      {!sig.mathValid && (
                        <p className="text-[11px] font-semibold text-rose-800">
                          {sig.verificationMessage}
                        </p>
                      )}
                    </div>
                  );
                })}

                {verifyReport.timestampSignatures.length > 0 && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
                    <strong>Horodatage officiel détecté :</strong>{' '}
                    {verifyReport.timestampSignatures[0].signerDisplayName}
                    {verifyReport.timestampSignatures[0].signingTimeIso
                      ? ` (${new Date(verifyReport.timestampSignatures[0].signingTimeIso).toLocaleString('fr-BE')})`
                      : ''}
                    {' — '}ajouté automatiquement par l’autorité de certification pour dater votre signature (ce n’est pas une contre-signature d’entrepreneur).
                  </div>
                )}

                {isSecondSamePerson && userSigs.length <= 5 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-3 py-2 text-[11px] font-semibold text-amber-950">
                    Contre-signature Entrepreneur bloquée : la 2ᵉ signature appartient à la même identité que le Contrôleur. Seul l’entrepreneur ou son délégué (autre carte eID) peut contre-signer.
                  </div>
                )}

                {eligibleEntrepreneurSig && userSigs.length <= 5 && (
                  <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-semibold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applySecondAsEntrepreneur}
                      onChange={(e) => setApplySecondAsEntrepreneur(e.target.checked)}
                    />
                    <span>
                      Enregistrer aussi la contre-signature de l’entrepreneur / délégué{' '}
                      <strong>{eligibleEntrepreneurSig.signerDisplayName}</strong>{' '}
                      (identité eID distincte — laisser décoché si l’entrepreneur n’a pas encore signé)
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Seule une signature cryptographique PKCS#7 / eID valide est marquée « Certifié eID ».
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              {savingCert ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              {saveProgress
                ? `Enregistrement (${saveProgress.done}/${saveProgress.total})…`
                : isMultiMode
                ? signerRole === 'conducteur'
                  ? `Contre-signer eID (${readyMultiEntryCount} JDT)`
                  : `Certifier eID (${readyMultiEntryCount} JDT)`
                : isBatch
                ? signerRole === 'conducteur'
                  ? `Contre-signer eID (${entries.length} JDT)`
                  : `Certifier eID (${entries.length} JDT)`
                : signerRole === 'conducteur'
                ? 'Enregistrer ma contre-signature eID'
                : 'Enregistrer la certification eID'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
