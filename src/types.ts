export type ModuleTab =
  | 'overview'
  | 'jdt'
  | 'project-controler'
  | 'remarques'
  | 'planning'
  | 'todo'
  | 'calendar'
  | 'notes'
  | 'connector';

export type AccessRole = 'admin' | 'controller';
export type AppPermissionKey = 'jtd' | 'inasep' | 'sitesnap';

export interface AllowedAppsMap {
  jtd: boolean;
  inasep: boolean;
  sitesnap: boolean;
  remarques: boolean;
  suiteprog: boolean;
  planning: boolean;
  todo: boolean;
  calendar: boolean;
  notes: boolean;
}

export interface AccessControlEntry {
  email: string;
  displayName: string;
  role: AccessRole;
  enabled: boolean;
  allowJtd: boolean;
  allowInasep: boolean;
  allowSitesnap: boolean;
  allowRemarques?: boolean;
  allowSuiteprog?: boolean;
  allowPlanning?: boolean;
  allowTodo?: boolean;
  allowCalendar?: boolean;
  allowNotes?: boolean;
  linkedToEmail?: string;
  linkedOwnerUid?: string;
  lastUid?: string;
  updatedByEmail: string;
  isRootAdmin?: boolean;
}

export interface ControllerProfile {
  uid: string;
  email: string;
  displayName: string;
  jtdUrl: string;
  inasepUrl: string;
  sitesnapUrl: string;
  linksLocked: boolean;
  calendarInviteEmails: string[];
}

export interface Project {
  id: string;
  code: string;
  name: string;
  commune: string;
  color: string;
  marcheTotalReviseEur: number;
  cumulEaValidesEur: number;
  eaEnCoursEur: number;
  eaEnCoursCoche: boolean;
  delaiRestantJours: number;
  startDate: string; // YYYY-MM-DD
  contractualEndDate: string; // YYYY-MM-DD (fin de délai selon Project-Controler / JC)
  estimatedEndDate: string; // YYYY-MM-DD (fin estimée par le contrôleur)
  updatedAtMs?: number;
}

export type TodoPriority = 'Haute' | 'Normale' | 'Basse';

export interface TodoItem {
  id: string;
  projectId: string;
  title: string;
  details?: string;
  priority: TodoPriority;
  done: boolean;
  dueDate: string;
  updatedAtMs?: number;
}

export type CalendarEntryType = 'Annotation' | 'Intempérie' | 'JC';
export type CalendarSource = 'boc' | 'project-controler';
export type CalendarViewMode = 'month' | 'week' | 'day' | 'year';

export interface CalendarEntry {
  id: string;
  projectId: string;
  date: string; // YYYY-MM-DD
  title: string;
  details: string;
  startTime: string; // HH:MM (empty string for all-day entries)
  durationMinutes: number;
  allDay?: boolean;
  location: string;
  entryType: CalendarEntryType;
  source: CalendarSource;
}

export interface NotebookItem {
  id: string;
  projectId: string;
  title: string;
  content: string;
  color: string;
  pinned: boolean;
  updatedAt: string;
}

export type PcDelayUnit = 'JO' | 'JC';
export type PcDelayEventKind =
  | 'intemperie'
  | 'conge'
  | 'ferie'
  | 'arret'
  | 'prolongation';

export type JdtChantierStatus = 'active' | 'standby' | 'archived';

export interface JdtStandbyPeriod {
  id: string;
  kind: 'standby' | 'jc';
  startDate: string;
  endDate: string;
  resumeDate: string;
  note: string;
}

export interface PcDossierMeta {
  id: string; // == projectId
  projectId: string;
  entrepriseNom: string;
  entrepriseAdresse: string;
  adresseChantier: string;
  preposeSurveillance: string;
  horaireDebut: string; // HH:MM
  horaireFin: string; // HH:MM
  osDate: string; // YYYY-MM-DD
  baseDelai: number;
  uniteDelai: PcDelayUnit;
  dateMes: string; // YYYY-MM-DD or ''
  tvaRate: number;
  notesAdmin: string;
  // Champs complets Project-Controler V2 & Mes JDT
  references?: string;
  pseudo?: string;
  mo?: string;
  auteur?: string;
  controleur?: string;
  jdtStatus?: JdtChantierStatus;
  standbySince?: string;
  closedAt?: string;
  mesDuree?: number;
  mesUnite?: PcDelayUnit;
  finCalendrier?: string;
  compteurTroncons?: number;
  ordreTroncons?: number;
  standbyPeriods?: JdtStandbyPeriod[];
  updatedAtMs?: number;
}

export type PcBudgetKind = '3p' | 'avenant';

export interface PcBudgetLine {
  id: string;
  projectId: string;
  kind: PcBudgetKind;
  poste: string;
  libelle: string;
  unite: string;
  qtePrevue: number;
  pu: number;
  qteRealisee: number;
  sortOrder: number;
  ref?: string;
  code?: string;
  remarques?: string;
  avenantType?: string;
}

export interface PcTroncon {
  id: string;
  projectId: string;
  ref: string;
  ordreEncodage: number;
  de: string;
  a: string;
  long: number;
  p_amo: number;
  p_ava: number;
  sf: number;
  fond: number;
  rev: number;
  epExist: number;
  natureTuyau: string;
  dn: number;
  diamExt: number;
  milieu: string;
  remblaiType: string;
  chauxPourcent: number;
  d9000Type: string;
  fait: boolean;
  lt_force: number | null;
  insp_porter: boolean;
  insp_qte: number | null;
  cet_porter: boolean;
  cet_qte: number | null;
  cet_porteeA: string;
  hasRocheux: boolean;
  rocheuxL: number;
  rocheuxP: number;
  hasCompact: boolean;
  compactL: number;
  compactP: number;
  hasRemplacement: boolean;
  remplacementL: number;
  remplacementP: number;
  hasBlindage: boolean;
  blindageL: number;
  blindageP: number;
  avecEnrobage: boolean;
  cvAmoDint: number;
  cvAmoH: number;
  cvAvaDint: number;
  cvAvaH: number;
}

export type PcCarnetStateType =
  | 'manual_line'
  | 'statut_ligne'
  | 'override'
  | 'cv_auto'
  | 'voirie_config'
  | 'demolition_config'
  | 'observation_override'
  | 'justif_cumul'
  | 'ea_detail'
  | 'check_cv';

export interface PcCarnetState {
  id: string;
  projectId: string;
  stateType: PcCarnetStateType;
  key: string;
  posteId: string;
  libelle: string;
  unite: string;
  formuleTxt: string;
  quantite: number;
  qteSnapshot: number;
  valNum: number;
  valNum2: number;
  porteeA: string;
  coche: boolean;
  deverrouille: boolean;
  ignored: boolean;
  posteIdSnapshot: string;
  annotation: string;
  formuleSupplement: string;
  textValue: string;
  layerKey: string;
  lExpr: string;
  wExpr: string;
  eExpr: string;
  l: number;
  w: number;
  e: number;
  sortOrder: number;
}

export interface PcMeasurement {
  id: string;
  projectId: string;
  lineId: string;
  poste: string;
  troncon: string;
  longueur: number;
  largeur: number;
  hauteur: number;
  quantite: number;
  date: string; // YYYY-MM-DD
  note: string;
}

export type PcEaStatus = 'valide' | 'en_cours';

export interface PcEaDetailItem {
  posteId: string;
  posteLabel?: string;
  qte: number;
  qteOrigine?: number;
  pu: number;
  montant: number;
}

export interface PcEaStatement {
  id: string;
  projectId: string;
  numero: number;
  indice?: string;
  date: string; // YYYY-MM-DD
  montant: number;
  statut: PcEaStatus;
  note: string;
  detailParPoste?: PcEaDetailItem[];
}

export interface PcDelayEvent {
  id: string;
  projectId: string;
  kind: PcDelayEventKind;
  startDate: string; // YYYY-MM-DD or ''
  endDate: string; // YYYY-MM-DD or ''
  durationDays: number;
  unite: PcDelayUnit;
  motif: string;
  observation: string;
}

export type JdtSpecialType =
  | 'normal'
  | 'intemperie'
  | 'conge'
  | 'statage'
  | 'ferie';

export type JdtPrioritySource = 'manual' | 'feuille-delai';
export type JdtStatus = 'draft' | 'completed' | 'signed';
export type JdtSignatureMethod = 'internal-sha256' | 'eid-pdf';

export interface JdtOuvrierRow {
  firme: string;
  metier: string;
  nbre: number;
}

export interface JdtEntry {
  id: string;
  projectId: string;
  date: string; // YYYY-MM-DD
  periodStart?: string; // YYYY-MM-DD or ''
  periodEnd: string; // YYYY-MM-DD or ''
  journalNum: number;
  horaireDebut: string;
  horaireFin: string;
  prepose: string;
  tempMatin: string;
  tempApresMidi: string;
  meteo: string;
  etatAtmo?: string[];
  specialType: JdtSpecialType;
  prioritySource: JdtPrioritySource;
  ouvriersCount: number;
  ouvriersSummary: string;
  ouvriersList?: JdtOuvrierRow[];
  travaux: string;
  materiel: string;
  materiaux: string;
  essais: string;
  evenements: string;
  decisions: string;
  visites: string;
  status: JdtStatus;
  sigEntrepreneur: string;
  sigSurveillant: string;
  signedControleurAt?: string;
  signedControleurName?: string;
  signedControleurHash?: string;
  signedControleurMethod?: JdtSignatureMethod | '';
  signedControleurEidVerified?: boolean;
  signedControleurCertSubject?: string;
  signedControleurCertIssuer?: string;
  signedControleurCertSerial?: string;
  signedControleurCertThumbprint?: string;
  signedControleurCertValidTo?: string;
  signedControleurPdfSha256?: string;
  signedLecteurAt?: string;
  signedLecteurName?: string;
  signedLecteurHash?: string;
  signedLecteurMethod?: JdtSignatureMethod | '';
  signedLecteurEidVerified?: boolean;
  signedLecteurCertSubject?: string;
  signedLecteurCertIssuer?: string;
  signedLecteurCertSerial?: string;
  signedLecteurCertThumbprint?: string;
  signedLecteurCertValidTo?: string;
}

export type SiteRemarkStatus = 'a_corriger' | 'levee' | 'cloturee';
export type SiteRemarkActorRole = 'controleur' | 'conducteur';

export interface SiteRemark {
  id: string;
  ownerUid: string;
  projectId: string;
  chainId: string;
  chainNumber: number;
  chainOrder: number;
  parentRemarkId: string;
  status: SiteRemarkStatus;
  location: string;
  createdDate: string; // YYYY-MM-DD
  createdText: string;
  createdPhotoId: string;
  createdByName: string;
  createdByEmail: string;
  resolutionDate: string; // YYYY-MM-DD or ''
  resolutionText: string;
  resolutionPhotoId: string;
  resolvedByRole: '' | SiteRemarkActorRole;
  resolvedByName: string;
  resolvedByEmail: string;
  closedDate: string; // YYYY-MM-DD or ''
  closedByName: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SiteRemarkPhoto {
  id: string;
  ownerUid: string;
  projectId: string;
  remarkId: string;
  stage: 'creation' | 'resolution';
  dataUrl: string;
  uploadedByRole: SiteRemarkActorRole;
  uploadedByEmail: string;
}

export type ConductorJdtRole = 'none' | 'co-redacteur' | 'controleur';

export interface ConductorGrant {
  id: string;
  ownerUid: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  controllerName: string;
  conductorEmail: string;
  conductorName: string;
  allowRemarks: boolean;
  allowJdt: boolean;
  jdtRole?: ConductorJdtRole;
  enabled: boolean;
  expiresAtMs: number;
}
