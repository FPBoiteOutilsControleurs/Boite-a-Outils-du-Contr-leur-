import React from 'react';
import { JdtEntry, PcDossierMeta, Project } from '../types';
import { formatDateFrShort, parseOuvriersFromEntry } from '../utils/jdtHelpers';

interface JdtA4SheetProps {
  project: Project;
  meta?: PcDossierMeta;
  entry: JdtEntry;
  controllerName?: string;
  className?: string;
}

const cleanLines = (raw: string | undefined): string[] =>
  (raw || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

const normalizeLegacyIntemperieLine = (line: string): string => {
  const m = /^intemp[eé]rie\s*\(feuille de d[eé]lai project-controler\)(?:\s*:\s*(.*))?$/i.exec(
    line.trim()
  );
  if (!m) return line;
  const rest = (m[1] || '').trim();
  const norm = rest
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (
    !rest ||
    norm === 'intemperie' ||
    norm === 'intemperie (feuille de delai)' ||
    norm === 'intemperie (feuille de delai project-controler)' ||
    norm === 'intemperie (arret chantier)'
  ) {
    return 'Intempérie';
  }
  return `Intempérie : ${rest}`;
};

const splitQtyText = (line: string): { qty: string; text: string } => {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*[x×]?\s+(.+)$/i.exec(line);
  return m ? { qty: m[1], text: m[2].trim() } : { qty: '', text: line };
};

const formatHeure = (hhmm: string | undefined): string => {
  if (!hhmm) return '';
  return hhmm.replace(':', 'h');
};

interface GroupedWorkerRow {
  firme: string;
  metier: string;
  nbre: number | string;
  firmeRowSpan: number;
}

const groupWorkersForA4 = (entry: JdtEntry): { rows: GroupedWorkerRow[]; total: number } => {
  const raw = parseOuvriersFromEntry(entry).filter(
    (r) => r.firme.trim() || r.metier.trim() || (r.nbre && r.nbre > 0)
  );
  const rows: GroupedWorkerRow[] = raw.map((r) => ({
    firme: r.firme.trim(),
    metier: r.metier.trim(),
    nbre: r.nbre || '',
    firmeRowSpan: 1,
  }));

  let i = 0;
  while (i < rows.length) {
    const firm = rows[i].firme;
    if (!firm) {
      i += 1;
      continue;
    }
    let span = 1;
    while (
      i + span < rows.length &&
      rows[i + span].firme.toLowerCase() === firm.toLowerCase()
    ) {
      rows[i + span].firmeRowSpan = 0;
      span += 1;
    }
    rows[i].firmeRowSpan = span;
    i += span;
  }

  const total =
    raw.length > 0
      ? raw.reduce((s, r) => s + (Number(r.nbre) || 0), 0)
      : entry.ouvriersCount || 0;

  return { rows, total };
};

export const JdtA4Sheet: React.FC<JdtA4SheetProps> = ({
  project,
  meta,
  entry,
  controllerName = '',
  className = '',
}) => {
  const { rows: workerRows, total: workerTotal } = groupWorkersForA4(entry);
  const travauxLines = cleanLines(entry.travaux).map(normalizeLegacyIntemperieLine);
  const materielRows = cleanLines(entry.materiel).map(splitQtyText);
  const materiauxLines = cleanLines(entry.materiaux);
  const essaisLines = cleanLines(entry.essais);
  const evenementsLines = cleanLines(entry.evenements);
  const decisionsLines = cleanLines(entry.decisions);
  const visitesLines = cleanLines(entry.visites);

  const abRowsCount = Math.max(18, workerRows.length + 1, travauxLines.length - 1);
  const ceRowsCount = Math.max(8, materielRows.length, materiauxLines.length);
  const fRowsCount = Math.max(5, essaisLines.length);
  const hRowsCount = Math.max(5, evenementsLines.length);
  const jkRowsCount = Math.max(4, decisionsLines.length, visitesLines.length);

  const atmoTags = (entry.etatAtmo || []).map((x) => x.trim()).filter(Boolean);
  const meteoExtra = (entry.meteo || '').trim();
  const atmoCombined = Array.from(
    new Set([
      ...atmoTags,
      ...(meteoExtra
        ? meteoExtra
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
        : []),
    ])
  ).join(', ');

  const hDeb = formatHeure(entry.horaireDebut || meta?.horaireDebut || '07:30');
  const hFin = formatHeure(entry.horaireFin || meta?.horaireFin || '16:00');
  const preposeName =
    entry.signedControleurName ||
    entry.prepose ||
    meta?.preposeSurveillance ||
    meta?.controleur ||
    controllerName ||
    '';
  const dateDisplay =
    entry.periodStart && entry.periodEnd && entry.periodEnd > entry.periodStart
      ? `${formatDateFrShort(entry.periodStart)} → ${formatDateFrShort(entry.periodEnd)}`
      : formatDateFrShort(entry.date);

  return (
    <div className={`a4-sheet ${className}`}>
      <table className="a4-master-table">
        <colgroup>
          <col style={{ width: '9%' }} />
          <col style={{ width: '3.5%' }} />
          <col style={{ width: '9.5%' }} />
          <col style={{ width: '5.5%' }} />
          <col style={{ width: '11%' }} />
          <col style={{ width: '5.5%' }} />
          <col style={{ width: '19%' }} />
          <col style={{ width: '7.5%' }} />
          <col style={{ width: '29.5%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td colSpan={4} className="a4-left-header-wrap">
              <table className="a4-inner-table">
                <tbody>
                  <tr>
                    <td className="a4-logo-box">
                      <img
                        className="a4-logo"
                        src={`${import.meta.env.BASE_URL}assets/inasep-jdt-logo.jpg`}
                        alt="INASEP"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="a4-project-box">{project.name || '—'}</td>
                  </tr>
                  <tr>
                    <td className="a4-company-box">
                      <div style={{ marginBottom: '7px' }}>{meta?.entrepriseNom || ''}</div>
                      <div style={{ whiteSpace: 'pre-line' }}>
                        {meta?.entrepriseAdresse || ''}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>

            <td colSpan={5} className="a4-right-header-wrap">
              <table className="a4-inner-table a4-inner-right">
                <colgroup>
                  <col style={{ width: '15.2%' }} />
                  <col style={{ width: '27.6%' }} />
                  <col style={{ width: '21.5%' }} />
                  <col style={{ width: '9.5%' }} />
                  <col style={{ width: '9.2%' }} />
                  <col style={{ width: '17%' }} />
                </colgroup>
                <tbody>
                  <tr style={{ height: '19px' }}>
                    <td className="a4-hdr-lbl">N° de chantier</td>
                    <td className="a4-hdr-val">{project.code || ''}</td>
                    <td className="a4-hdr-lbl">Journal n° :</td>
                    <td className="a4-hdr-val">{entry.journalNum ?? ''}</td>
                    <td className="a4-hdr-lbl">Date:</td>
                    <td className="a4-hdr-val">{dateDisplay}</td>
                  </tr>
                  <tr style={{ height: '19px' }}>
                    <td className="a4-hdr-lbl" />
                    <td className="a4-hdr-val" />
                    <td className="a4-hdr-lbl" style={{ textAlign: 'right' }}>
                      Horaires de travail de:
                    </td>
                    <td className="a4-hdr-val">{hDeb}</td>
                    <td className="a4-hdr-lbl">à:</td>
                    <td className="a4-hdr-val">{hFin}</td>
                  </tr>
                  <tr style={{ height: '19px' }}>
                    <td className="a4-hdr-lbl">Références :</td>
                    <td className="a4-hdr-val">{meta?.references || ''}</td>
                    <td className="a4-hdr-lbl">Température (en°C) à 8h00:</td>
                    <td className="a4-hdr-val">{entry.tempMatin || ''}</td>
                    <td className="a4-hdr-lbl">à 16h15 :</td>
                    <td className="a4-hdr-val">{entry.tempApresMidi || ''}</td>
                  </tr>
                  <tr style={{ height: '19px' }}>
                    <td className="a4-hdr-lbl">Adresse chantier:</td>
                    <td colSpan={5} className="a4-hdr-val">
                      {(meta?.adresseChantier || project.commune || '').replace(/\n/g, ', ')}
                    </td>
                  </tr>
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        verticalAlign: 'top',
                        padding: '5px 8px',
                        height: '78px',
                        fontSize: '7.5pt',
                        lineHeight: 1.35,
                      }}
                    >
                      <span>Etat atmosphérique :</span>
                      {atmoCombined ? (
                        <span style={{ marginLeft: '4px' }}>{atmoCombined}</span>
                      ) : null}
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>

          {/* Sections A & B */}
          <tr className="a4-sec-bar">
            <td colSpan={1} className="a4-sec-letter">
              A
            </td>
            <td colSpan={3} className="a4-divider-ab">
              OUVRIERS
            </td>
            <td colSpan={1} className="a4-sec-letter">
              B
            </td>
            <td colSpan={4} className="a4-sec-title-left">
              TRAVAUX EXECUTES
            </td>
          </tr>

          <tr className="a4-grid-row">
            <td colSpan={1} className="a4-subhead-cell">
              Firme
            </td>
            <td colSpan={2} className="a4-subhead-cell">
              Métiers
            </td>
            <td colSpan={1} className="a4-subhead-cell a4-divider-ab">
              Nbre
            </td>
            <td colSpan={5}>{travauxLines[0] || ''}</td>
          </tr>

          {Array.from({ length: abRowsCount - 1 }).map((_, idx) => {
            const w = workerRows[idx];
            const bLine = travauxLines[idx + 1] || '';
            return (
              <tr key={`ab-${idx}`} className="a4-grid-row">
                {w ? (
                  <>
                    {w.firmeRowSpan > 0 && (
                      <td
                        colSpan={1}
                        rowSpan={w.firmeRowSpan}
                        style={{ textAlign: 'center', fontSize: '6.8pt' }}
                      >
                        {w.firme}
                      </td>
                    )}
                    <td colSpan={2}>{w.metier}</td>
                    <td colSpan={1} className="a4-divider-ab" style={{ textAlign: 'center' }}>
                      {w.nbre}
                    </td>
                  </>
                ) : (
                  <>
                    <td colSpan={1} />
                    <td colSpan={2} />
                    <td colSpan={1} className="a4-divider-ab" />
                  </>
                )}
                <td colSpan={5}>{bLine}</td>
              </tr>
            );
          })}

          <tr className="a4-grid-row">
            <td colSpan={1} />
            <td colSpan={2} className="a4-total-cell">
              TOTAL
            </td>
            <td colSpan={1} className="a4-total-cell a4-divider-ab">
              {workerTotal || ''}
            </td>
            <td colSpan={5}>{travauxLines[abRowsCount] || ''}</td>
          </tr>

          {/* Sections C & E */}
          <tr className="a4-sec-bar">
            <td colSpan={2} className="a4-sec-letter">
              C
            </td>
            <td colSpan={5} className="a4-divider-ce">
              MATERIEL EN SERVICE
            </td>
            <td colSpan={1} className="a4-sec-letter">
              E
            </td>
            <td colSpan={1}>MATERIAUX ENTRES CE JOUR</td>
          </tr>

          {Array.from({ length: ceRowsCount }).map((_, idx) => {
            const m = materielRows[idx];
            const eLine = materiauxLines[idx] || '';
            return (
              <tr key={`ce-${idx}`} className="a4-grid-row">
                <td colSpan={2} style={{ textAlign: 'right', paddingRight: '5px' }}>
                  {m?.qty || ''}
                </td>
                <td colSpan={5} className="a4-divider-ce">
                  {m?.text || ''}
                </td>
                <td colSpan={2}>{eLine}</td>
              </tr>
            );
          })}

          {/* Section F */}
          <tr className="a4-sec-bar">
            <td colSpan={2} className="a4-sec-letter">
              F
            </td>
            <td colSpan={5} className="a4-divider-ce">
              ESSAIS SUR CHANTIER
            </td>
            <td colSpan={2} />
          </tr>
          {Array.from({ length: fRowsCount }).map((_, idx) => (
            <tr key={`f-${idx}`} className="a4-grid-row">
              <td colSpan={7} className="a4-divider-ce">
                {essaisLines[idx] || ''}
              </td>
              <td colSpan={2} />
            </tr>
          ))}

          {/* Section H */}
          <tr className="a4-sec-bar">
            <td colSpan={2} className="a4-sec-letter">
              H
            </td>
            <td colSpan={5} className="a4-divider-ce">
              EVENEMENTS IMPREVUS
            </td>
            <td colSpan={2} />
          </tr>
          {Array.from({ length: hRowsCount }).map((_, idx) => (
            <tr key={`h-${idx}`} className="a4-grid-row">
              <td colSpan={7} className="a4-divider-ce">
                {evenementsLines[idx] || ''}
              </td>
              <td colSpan={2} />
            </tr>
          ))}

          {/* Sections J & K */}
          <tr className="a4-sec-bar">
            <td colSpan={2} className="a4-sec-letter">
              J
            </td>
            <td colSpan={3} className="a4-divider-ce">
              DECISION PRISES
            </td>
            <td colSpan={1} className="a4-sec-letter">
              K
            </td>
            <td colSpan={3}>VISITE DIVERS</td>
          </tr>
          {Array.from({ length: jkRowsCount }).map((_, idx) => (
            <tr key={`jk-${idx}`} className="a4-grid-row">
              <td colSpan={5} className="a4-divider-ce">
                {decisionsLines[idx] || ''}
              </td>
              <td colSpan={4}>{visitesLines[idx] || ''}</td>
            </tr>
          ))}

          {/* Signatures */}
          <tr className="a4-sign-head">
            <td colSpan={6} className="a4-divider-ce">
              Le préposé à la surveillance :
            </td>
            <td colSpan={3}>L&apos;entrepreneur ou son délégué :</td>
          </tr>
          <tr className="a4-sign-body">
            <td colSpan={6} className="a4-divider-ce">
              <div className="a4-stamp-row">
                <div className="a4-stamp-card">
                  <div style={{ fontWeight: 700, color: '#0a5b9c' }}>
                    {preposeName || 'INASEP'}
                  </div>
                  <div style={{ color: '#0a5b9c', fontStyle: 'italic' }}>
                    // Contrôleur de chantier
                  </div>
                  <div>Bureau d&apos;études Distribution</div>
                  <div>Et assainissement des eaux</div>
                  <img
                    className="a4-stamp-logo"
                    src={`${import.meta.env.BASE_URL}assets/inasep-jdt-logo.jpg`}
                    alt="INASEP"
                  />
                </div>
                <div className="a4-sign-display">
                  <div className="a4-sign-name">
                    {entry.signedControleurCertSubject ||
                      entry.signedControleurName ||
                      preposeName}
                  </div>
                  {entry.signedControleurEidVerified ? (
                    <div className="a4-sign-meta">
                      <div style={{ fontWeight: 700, color: '#047857' }}>
                        Signature certifiée eID (PAdES)
                      </div>
                      {entry.signedControleurCertIssuer && (
                        <div>Émetteur : {entry.signedControleurCertIssuer}</div>
                      )}
                      {entry.signedControleurCertSerial && (
                        <div>N° cert. : {entry.signedControleurCertSerial}</div>
                      )}
                      {entry.signedControleurAt && (
                        <div>
                          Le {new Date(entry.signedControleurAt).toLocaleString('fr-BE')}
                        </div>
                      )}
                      {entry.signedControleurPdfSha256 && (
                        <div className="a4-sign-hash">
                          PDF SHA-256 : {entry.signedControleurPdfSha256.slice(0, 20)}…
                        </div>
                      )}
                    </div>
                  ) : (
                    entry.signedControleurAt && (
                      <div className="a4-sign-meta">
                        <div>Cachet interne SHA-256 (non eID)</div>
                        <div>
                          Le {new Date(entry.signedControleurAt).toLocaleString('fr-BE')}
                        </div>
                        {entry.signedControleurHash && (
                          <div className="a4-sign-hash">
                            SHA-256 : {entry.signedControleurHash}
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              </div>
            </td>
            <td colSpan={3}>
              <div className="a4-sign-display">
                {entry.signedLecteurCertSubject ||
                entry.signedLecteurName ||
                entry.sigEntrepreneur ? (
                  <>
                    <div className="a4-sign-name">
                      {entry.signedLecteurCertSubject ||
                        entry.signedLecteurName ||
                        entry.sigEntrepreneur}
                    </div>
                    {entry.signedLecteurEidVerified ? (
                      <div className="a4-sign-meta">
                        <div style={{ fontWeight: 700, color: '#047857' }}>
                          Contre-signature certifiée eID
                        </div>
                        {entry.signedLecteurCertIssuer && (
                          <div>Émetteur : {entry.signedLecteurCertIssuer}</div>
                        )}
                        {entry.signedLecteurAt && (
                          <div>
                            Le {new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}
                          </div>
                        )}
                      </div>
                    ) : (
                      entry.signedLecteurAt && (
                        <div className="a4-sign-meta">
                          <div>Contre-signature enregistrée</div>
                          <div>
                            Le {new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}
                          </div>
                          {entry.signedLecteurHash && (
                            <div className="a4-sign-hash">
                              SHA-256 : {entry.signedLecteurHash}
                            </div>
                          )}
                        </div>
                      )
                    )}
                  </>
                ) : null}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
