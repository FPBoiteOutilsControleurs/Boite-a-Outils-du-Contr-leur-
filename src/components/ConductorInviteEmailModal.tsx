import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Mail,
  X,
} from 'lucide-react';
import { ConductorGrant } from '../types';
import {
  buildConductorInviteEmail,
  buildConductorInviteHtmlFromText,
  getBocShareUrl,
  getDefaultConductorLinkLabel,
  toPublicShareUrl,
} from '../utils/conductorInviteEmail';
import { formatDateFrShort, msToIsoDate } from '../utils/siteRemarks';

interface ConductorInviteEmailModalProps {
  grant: ConductorGrant | null;
  onClose: () => void;
  shareUrl?: string;
  senderName?: string;
  senderEmail?: string;
}

export const ConductorInviteEmailModal: React.FC<
  ConductorInviteEmailModalProps
> = ({ grant, onClose, shareUrl, senderName, senderEmail }) => {
  const effectiveShareUrl = useMemo(
    () => toPublicShareUrl(shareUrl || getBocShareUrl()),
    [shareUrl]
  );

  const [linkLabel, setLinkLabel] = useState('');

  useEffect(() => {
    if (grant) {
      setLinkLabel(getDefaultConductorLinkLabel(grant));
    }
  }, [grant]);

  const generated = useMemo(() => {
    if (!grant) return null;
    return buildConductorInviteEmail({
      grant,
      shareUrl: effectiveShareUrl,
      linkLabel,
      senderName,
      senderEmail,
    });
  }, [grant, effectiveShareUrl, linkLabel, senderName, senderEmail]);

  const [subject, setSubject] = useState('');
  const [copiedKey, setCopiedKey] = useState<'subject' | 'rich' | 'plain' | null>(
    null
  );

  useEffect(() => {
    if (!generated) return;
    setSubject(generated.subject);
    setCopiedKey(null);
  }, [grant, senderName, senderEmail]);

  if (!grant || !generated) return null;

  const effectiveLinkLabel =
    linkLabel.trim() || getDefaultConductorLinkLabel(grant);
  const bodyWithToken = generated.bodyWithToken;
  const plainBody = bodyWithToken.replace(
    /\{\{LIEN_BOC\}\}/g,
    `${effectiveLinkLabel}\n   ${effectiveShareUrl}`
  );

  const recipientEmail = grant.conductorEmail.trim().toLowerCase();
  const mailtoHref = `mailto:${encodeURIComponent(
    recipientEmail
  )}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plainBody)}`;

  const showCopied = (key: 'subject' | 'rich' | 'plain') => {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2600);
  };

  const handleCopySubject = async () => {
    try {
      await navigator.clipboard.writeText(subject);
      showCopied('subject');
    } catch {
      setCopiedKey(null);
    }
  };

  const handleCopyRichEmail = async () => {
    const html = buildConductorInviteHtmlFromText({
      body: bodyWithToken,
      shareUrl: effectiveShareUrl,
      linkLabel: effectiveLinkLabel,
    });
    const plainFallback = bodyWithToken.replace(
      /\{\{LIEN_BOC\}\}/g,
      `${effectiveLinkLabel} : ${effectiveShareUrl}`
    );

    try {
      if (
        typeof ClipboardItem !== 'undefined' &&
        typeof navigator.clipboard?.write === 'function'
      ) {
        const item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plainFallback], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
        showCopied('rich');
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      await navigator.clipboard.writeText(plainFallback);
      showCopied('plain');
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-gradient-to-r from-sky-50/90 via-teal-50/45 to-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Mail className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Mail d’invitation conducteur prêt à envoyer
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-600 truncate">
                À : <span className="font-mono font-semibold">{recipientEmail}</span>
                {grant.projectCode ? ` · ${grant.projectCode}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {generated.roleLabels.map((label) => (
              <span
                key={label}
                className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-semibold"
              >
                {label}
              </span>
            ))}
            {grant.expiresAtMs > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-medium">
                Valable jusqu’au {formatDateFrShort(msToIsoDate(grant.expiresAtMs))}
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="invite-email-subject"
                className="text-xs font-bold text-slate-700"
              >
                Objet
              </label>
              <button
                type="button"
                onClick={() => void handleCopySubject()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                {copiedKey === 'subject' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Objet copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier l’objet</span>
                  </>
                )}
              </button>
            </div>
            <input
              id="invite-email-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="invite-email-link-label"
              className="block text-xs font-bold text-slate-700"
            >
              Texte du lien cliquable
            </label>
            <input
              id="invite-email-link-label"
              type="text"
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Ex. Accéder à mon espace conducteur B.O.C"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-slate-700">Message</span>
            <div className="rounded-xl border border-slate-300 bg-slate-50/60 px-4 py-3 text-xs leading-relaxed text-slate-900 max-h-72 overflow-y-auto space-y-0.5">
              {bodyWithToken.split('\n').map((line, idx) => {
                if (!line.trim()) {
                  return <div key={idx} className="h-2.5" />;
                }
                if (line.includes('{{LIEN_BOC}}')) {
                  const [before, ...rest] = line.split('{{LIEN_BOC}}');
                  const after = rest.join('{{LIEN_BOC}}');
                  return (
                    <div key={idx}>
                      {before}
                      <a
                        href={effectiveShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 font-semibold underline decoration-blue-400 hover:text-blue-900"
                      >
                        {effectiveLinkLabel}
                      </a>
                      {after}
                    </div>
                  );
                }
                return <div key={idx}>{line}</div>;
              })}
            </div>
            <p className="text-[10.5px] text-slate-500 leading-snug pt-0.5">
              Les messageries bloquent les liens masqués lors de l’ouverture automatique (« Ouvrir dans ma messagerie »). Pour garder uniquement le texte cliquable dans Outlook / Gmail, utilisez <strong>Copier avec lien cliquable</strong> puis collez (<kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-sans text-[10px]">Ctrl+V</kbd>).
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleCopyRichEmail()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            {copiedKey === 'rich' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Copié avec lien cliquable</span>
              </>
            ) : copiedKey === 'plain' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Message copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copier avec lien cliquable</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Fermer
            </button>
            <a
              href={mailtoHref}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-xs font-bold text-white shadow-xs transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Ouvrir dans ma messagerie</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
