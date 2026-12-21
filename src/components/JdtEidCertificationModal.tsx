import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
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
  generateSignableJdtPdfBlob,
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
  onClose: () => void;
  onApplyEidCertification: (payload: {
    entries: JdtEntry[];
    controleurSig: VerifiedPdfSignatureInfo;
    entrepreneurSig?: VerifiedPdfSignatureInfo;
    pdfSha256: string;
    canonicalDigests: Record<string, string>;
  }) => Promise<void>;
}

export const JdtEidCertificationModal: React.FC<JdtEidCertificationModalProps> = ({
  open,
  entries,
  project,
  meta,
  controllerName,
  onClose,
  onApplyEidCertification,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [canonicalDigests, setCanonicalDigests] = useState<Record<string, string>>({});
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfDownloaded, setPdfDownloaded] = useState(false);
  const [verifyingPdf, setVerifyingPdf] = useState(false);
  const [verifyReport, setVerifyReport] = useState<VerifiedEidPdfReport | null>(null);
  const [selectedCtrlIdx, setSelectedCtrlIdx] = useState<number>(0);
  const [applySecondAsEntrepreneur, setApplySecondAsEntrepreneur] = useState<boolean>(true);
  const [savingCert, setSavingCert] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPdfDownloaded(false);
      setVerifyReport(null);
      setErrorMsg(null);
      setSelectedCtrlIdx(0);
      setApplySecondAsEntrepreneur(true);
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
  const userSigs = verifyReport?.userSignatures || [];
  const selectedCtrlSig = userSigs[selectedCtrlIdx] || userSigs[0] || null;
  const secondValidSig =
    userSigs.length > 1
      ? userSigs.find((_, idx) => idx !== selectedCtrlIdx && userSigs[idx].mathValid)
      : undefined;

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

  const handleInspectSignedPdf = async (file: File) => {
    setErrorMsg(null);
    setVerifyReport(null);
    setVerifyingPdf(true);
    try {
      const ab = await file.arrayBuffer();
      const report = await verifyEidSignedPdf(ab, file.name);
      if (report.userSignatures.length === 0) {
        setErrorMsg(
          'Aucune signature numérique PKCS#7 / eID détectée dans ce PDF. Vérifiez que le document a bien été signé via esign.belgium.be ou Adobe Acrobat Reader + lecteur eID avant de l’importer.'
        );
      }
      setVerifyReport(report);
      const firstValidIdx = report.userSignatures.findIndex((s) => s.mathValid);
      setSelectedCtrlIdx(firstValidIdx >= 0 ? firstValidIdx : 0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de l’analyse cryptographique du PDF.'
      );
    } finally {
      setVerifyingPdf(false);
    }
  };

  const handleConfirm = async () => {
    if (!verifyReport || !selectedCtrlSig || !selectedCtrlSig.mathValid) return;
    setErrorMsg(null);
    setSavingCert(true);
    try {
      await onApplyEidCertification({
        entries,
        controleurSig: selectedCtrlSig,
        entrepreneurSig:
          applySecondAsEntrepreneur && secondValidSig ? secondValidSig : undefined,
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
    }
  };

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
                Certification officielle par eID belge (PAdES PDF)
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {project.code} ·{' '}
                {isBatch
                  ? `${entries.length} journaux sélectionnés`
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
                1. Télécharger le PDF officiel B.O.C à signer
              </div>
              {pdfDownloaded && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                  <CheckCircle2 className="w-3 h-3" />
                  Téléchargé
                </span>
              )}
            </div>
            <p className="text-slate-600 leading-relaxed">
              Le PDF généré intègre l’empreinte SHA-256 canonique {isBatch ? 'des journaux' : 'du journal'} pour garantir qu’aucune donnée n’a été altérée avant la signature.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={generatingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {generatingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {isBatch
                  ? `Télécharger le lot PDF (${entries.length} JDT)`
                  : `Télécharger le PDF JDT N° ${entries[0].journalNum}`}
              </button>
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
              2. Signer le PDF avec votre carte eID + code PIN
            </div>
            <p className="text-slate-600 leading-relaxed">
              Signez le fichier PDF téléchargé avec votre lecteur de carte d’identité belge via le portail fédéral <strong>eSign (SPF BOSA)</strong> ou dans <strong>Adobe Acrobat Reader</strong> (Outils → Certificats → Signer numériquement).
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
                Votre code PIN eID reste strictement sur votre carte / lecteur matériel.
              </span>
            </div>
          </div>

          {/* Étape 3 */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
              3. Importer le PDF signé eID pour vérification cryptographique
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleInspectSignedPdf(file);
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
                    Vérification cryptographique CMS / PKCS#7 en cours…
                  </span>
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5 text-[#0a5b9c]" />
                  <span className="font-bold text-slate-900">
                    Sélectionner le PDF signé avec votre eID
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Contrôle WebCrypto du bloc PKCS#7 (/ByteRange) et extraction du certificat X.509
                  </span>
                </>
              )}
            </button>

            {/* Rapport de vérification */}
            {verifyReport && (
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

                {userSigs.map((sig, idx) => {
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
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                            {sig.subFilter}
                          </span>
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

                {secondValidSig && (
                  <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-semibold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applySecondAsEntrepreneur}
                      onChange={(e) => setApplySecondAsEntrepreneur(e.target.checked)}
                    />
                    <span>
                      Enregistrer aussi la contre-signature de{' '}
                      <strong>{secondValidSig.signerDisplayName}</strong> côté Entrepreneur / Délégué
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
              disabled={!selectedCtrlSig?.mathValid || savingCert}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              {savingCert ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              {isBatch
                ? `Certifier eID (${entries.length} JDT)`
                : 'Enregistrer la certification eID'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
