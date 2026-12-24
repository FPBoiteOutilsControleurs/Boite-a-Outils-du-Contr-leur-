import { ConductorGrant } from '../types';
import { formatDateFrShort, msToIsoDate } from './siteRemarks';

export const BOC_SHARE_URL_STORAGE_KEY = 'boc_public_share_url';

export function isPrivateDevPreviewUrl(rawUrl: string): boolean {
  return /^https?:\/\/ais-dev-[^/?#]+\.run\.app/i.test(rawUrl.trim());
}

export function isAiStudioPreUrl(rawUrl: string): boolean {
  return /^https?:\/\/ais-pre-[^/?#]+\.run\.app/i.test(rawUrl.trim());
}

export function toPublicShareUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  if (!clean) return '';
  return clean.replace(
    /^(https?:\/\/)ais-dev-([^/?#]+\.run\.app)/i,
    '$1ais-pre-$2'
  );
}

export function getCustomBocShareUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = (
      window.localStorage.getItem(BOC_SHARE_URL_STORAGE_KEY) ?? ''
    ).trim();
    if (saved && /^https?:\/\/.+/i.test(saved)) {
      return toPublicShareUrl(saved);
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

export function setCustomBocShareUrl(rawUrl: string): void {
  if (typeof window === 'undefined') return;
  const clean = rawUrl.trim();
  try {
    if (!clean) {
      window.localStorage.removeItem(BOC_SHARE_URL_STORAGE_KEY);
    } else if (/^https?:\/\/.+/i.test(clean)) {
      window.localStorage.setItem(
        BOC_SHARE_URL_STORAGE_KEY,
        toPublicShareUrl(clean)
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function getBocShareUrl(): string {
  const custom = getCustomBocShareUrl();
  if (custom) return custom;
  if (typeof window === 'undefined') return '';
  return toPublicShareUrl(`${window.location.origin}${window.location.pathname}`);
}

export function getDefaultConductorLinkLabel(grant: ConductorGrant): string {
  const code = grant.projectCode?.trim();
  const suffix = code ? ` (${code})` : '';
  if (grant.allowJdt && grant.allowRemarks) {
    return `Accéder à mon espace JDT et suivi de remarques${suffix}`;
  }
  if (grant.allowJdt) {
    return `Accéder à mon espace JDT${suffix}`;
  }
  if (grant.allowRemarks) {
    return `Accéder à mon espace suivi de remarques${suffix}`;
  }
  return `Accéder à mon espace conducteur${suffix}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  return '';
}

export function buildConductorInviteHtmlFromText(params: {
  body: string;
  shareUrl: string;
  linkLabel: string;
}): string {
  const safeUrl = sanitizeHttpUrl(toPublicShareUrl(params.shareUrl));
  const label = params.linkLabel.trim() || 'Accéder à mon espace conducteur B.O.C';
  const safeHref = escapeHtml(safeUrl);
  const safeLabel = escapeHtml(label);
  const linkAnchor = safeUrl
    ? `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:600;text-decoration:underline;">${safeLabel}</a>`
    : safeLabel;

  const lines = params.body.split('\n');
  const htmlLines = lines.map((line) => {
    if (!line.trim()) {
      return '<div style="height:10px;line-height:10px;">&nbsp;</div>';
    }
    const rawTrimmed = line.trim();
    // Replace either the exact URL or the exact linkLabel token inside the line
    let replaced = escapeHtml(line);
    const escRawUrl = escapeHtml(params.shareUrl.trim());
    const escPubUrl = escapeHtml(safeUrl);
    let insertedAnchor = false;
    if (escRawUrl && replaced.includes(escRawUrl)) {
      replaced = replaced.replace(escRawUrl, linkAnchor);
      insertedAnchor = true;
    } else if (escPubUrl && replaced.includes(escPubUrl)) {
      replaced = replaced.replace(escPubUrl, linkAnchor);
      insertedAnchor = true;
    } else if (rawTrimmed.includes('{{LIEN_BOC}}')) {
      replaced = replaced.replace('{{LIEN_BOC}}', linkAnchor);
      insertedAnchor = true;
    } else if (safeLabel && line.includes(label) && !insertedAnchor) {
      replaced = replaced.replace(safeLabel, linkAnchor);
    }
    return `<div style="margin:0;line-height:1.55;">${replaced}</div>`;
  });

  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px;color:#0f172a;">${htmlLines.join(
    ''
  )}</div>`;
}

export interface ConductorInviteEmailContent {
  subject: string;
  body: string;
  bodyWithToken: string;
  linkLabel: string;
  mailtoHref: string;
  roleLabels: string[];
}

export function buildConductorInviteEmail(params: {
  grant: ConductorGrant;
  shareUrl?: string;
  linkLabel?: string;
  senderName?: string;
  senderEmail?: string;
}): ConductorInviteEmailContent {
  const { grant } = params;
  const shareUrl = toPublicShareUrl(params.shareUrl || getBocShareUrl());
  const linkLabel =
    (params.linkLabel ?? '').trim() || getDefaultConductorLinkLabel(grant);
  const senderName = (params.senderName || grant.controllerName || '').trim();
  const senderEmail = (params.senderEmail || '').trim();
  const recipientEmail = grant.conductorEmail.trim().toLowerCase();
  const recipientName =
    grant.conductorName &&
    grant.conductorName.trim().toLowerCase() !== recipientEmail.split('@')[0]
      ? grant.conductorName.trim()
      : '';

  const projectLabel = [grant.projectCode?.trim(), grant.projectName?.trim()]
    .filter(Boolean)
    .join(' — ');

  const validUntil =
    grant.expiresAtMs > 0 ? formatDateFrShort(msToIsoDate(grant.expiresAtMs)) : '';

  const roleLines: string[] = [];
  const roleLabels: string[] = [];

  if (grant.allowJdt) {
    if (grant.jdtRole === 'co-redacteur') {
      roleLabels.push('JDT · Co-rédacteur (brouillons)');
      roleLines.push(
        '• Journal des Travaux (JDT) — Co-rédacteur : vous pouvez consulter les journaux des travaux du chantier et compléter les brouillons avant la validation finale par le contrôleur.'
      );
    } else {
      roleLabels.push('JDT · Lecture / visa');
      roleLines.push(
        '• Journal des Travaux (JDT) — Lecture / visa : vous pouvez consulter les journaux des travaux du chantier et apposer votre lecture / visa.'
      );
    }
  }

  if (grant.allowRemarks) {
    roleLabels.push('Remarques · Levées');
    roleLines.push(
      '• Remarques de chantier : vous pouvez consulter les remarques enregistrées pour ce chantier et signaler leur levée (date et commentaire de résolution). Le contrôleur vérifie ensuite la clôture.'
    );
  }

  if (roleLines.length === 0) {
    roleLines.push('• Consultation ciblée du dossier de chantier.');
  }

  const subjectPrefix = grant.allowJdt && grant.allowRemarks
    ? 'Accès conducteur JDT & Remarques'
    : grant.allowJdt
    ? 'Accès conducteur JDT'
    : 'Accès conducteur Remarques';

  const subject = projectLabel
    ? `${subjectPrefix} — Chantier ${projectLabel}`
    : subjectPrefix;

  const greeting = recipientName ? `Bonjour ${recipientName},` : 'Bonjour,';

  const validityLine = validUntil
    ? `Cet accès temporaire est valable jusqu’au ${validUntil} et sera automatiquement clôturé lors de l’archivage du chantier.`
    : 'Cet accès temporaire sera automatiquement clôturé lors de l’archivage du chantier.';

  const signatureLines = [
    'Cordialement,',
    senderName || 'Votre contrôleur de chantier',
    senderEmail ? senderEmail : null,
  ].filter(Boolean) as string[];

  const baseLines = [
    greeting,
    '',
    'Un accès conducteur temporaire vous a été ouvert pour le chantier :',
    projectLabel ? `→ ${projectLabel}` : '→ Dossier de chantier concerné',
    '',
    'Ce que comprend votre accès :',
    ...roleLines,
    '',
    'Important : votre accès est strictement limité à ce chantier et ne donne pas accès aux autres dossiers.',
    validityLine,
    '',
    'Comment vous connecter (en 1 minute) :',
    '1. Cliquez ici : {{LIEN_BOC}}',
    `2. Connectez-vous impérativement avec cette adresse e-mail : ${recipientEmail}`,
    '   • Si cette adresse est un compte Google (Gmail), cliquez sur « Continuer avec Google ».',
    '   • Sinon, cliquez sur « E-mail et mot de passe » → onglet « Créer un compte », choisissez un mot de passe, puis validez le lien de confirmation reçu par e-mail.',
    '',
    'N’hésitez pas à revenir vers moi si vous rencontrez le moindre souci lors de la première connexion.',
    '',
    ...signatureLines,
  ];

  const bodyWithToken = baseLines.join('\n');
  const body = bodyWithToken.replace(
    '{{LIEN_BOC}}',
    `${linkLabel}\n   ${shareUrl}`
  );

  const mailtoHref = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;

  return {
    subject,
    body,
    bodyWithToken,
    linkLabel,
    mailtoHref,
    roleLabels,
  };
}
