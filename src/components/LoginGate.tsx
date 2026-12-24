import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Mail,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import {
  auth,
  captureGoogleCredentialToken,
  formatFirebaseAuthError,
  googleProvider,
} from '../firebase';
import { PWAInstallButton } from './PWAInstallButton';

type EmailMode = 'signin' | 'signup' | 'reset';

export const LoginGate: React.FC = () => {
  const [loadingProvider, setLoadingProvider] = useState<
    'google' | 'email' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailMode, setEmailMode] = useState<EmailMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const busy = loadingProvider !== null;

  const handleGoogleSignIn = async () => {
    setLoadingProvider('google');
    setError(null);
    setInfo(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      captureGoogleCredentialToken(result);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
      setLoadingProvider(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }

    if (emailMode === 'reset') {
      setLoadingProvider('email');
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfo(
          `Si un compte existe pour ${cleanEmail}, un lien de réinitialisation vient d’être envoyé.`
        );
      } catch (err) {
        setError(formatFirebaseAuthError(err));
      } finally {
        setLoadingProvider(null);
      }
      return;
    }

    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    if (emailMode === 'signup' && password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setLoadingProvider('email');
    try {
      if (emailMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(
          auth,
          cleanEmail,
          password
        );
        await sendEmailVerification(cred.user);
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
      setLoadingProvider(null);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0E275E] to-[#081A42] flex flex-col justify-center px-4 py-12">
      <div className="max-w-md w-full mx-auto bg-white rounded-2xl shadow-2xl border border-white/20 p-8 space-y-5">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl overflow-hidden ring-1 ring-blue-700/25 shadow-lg shadow-blue-950/25 bg-[#0A4AB2] shrink-0">
            <img
              src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
              alt="Logo B.O.C"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              B.O.C
            </h1>
            <p className="text-xs font-semibold text-blue-700">
              Boîte à Outils du Contrôleur
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-sm text-slate-600 leading-relaxed">
            Connectez votre compte pour ouvrir votre espace regroupant vos outils de chantier et de pilotage.
          </p>
          <p className="text-xs font-medium text-slate-500">
            JDT · Project-Controler · Appli-Photo · Planning · To-Do · Calendrier · Notes
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
            {error}
          </div>
        )}

        {info && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
            {info}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogleSignIn()}
            className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-sm font-semibold text-white hover:from-blue-800 hover:to-sky-700 shadow-md shadow-blue-700/25 disabled:opacity-60 transition-all cursor-pointer"
          >
            <span>
              {loadingProvider === 'google'
                ? 'Connexion Google...'
                : 'Continuer avec Google (Gmail)'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setShowEmailForm((v) => !v);
              setError(null);
              setInfo(null);
            }}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Mail className="w-4 h-4 text-slate-500" />
              <span>E-mail et mot de passe</span>
            </span>
            {showEmailForm ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>
        </div>

        {showEmailForm && (
          <form
            onSubmit={handleEmailSubmit}
            className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3"
          >
            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setEmailMode('signin');
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 py-1.5 rounded-md transition-colors cursor-pointer ${
                  emailMode === 'signin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmailMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 py-1.5 rounded-md transition-colors cursor-pointer ${
                  emailMode === 'signup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Créer un compte
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Adresse e-mail professionnelle ou personnelle
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ex. prenom.nom@inasep.be"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {emailMode !== 'reset' && (
                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Mot de passe
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      emailMode === 'signup'
                        ? 'new-password'
                        : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 caractères"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              {emailMode === 'signup' && (
                <div>
                  <label
                    htmlFor="login-password-confirm"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Confirmer le mot de passe
                  </label>
                  <input
                    id="login-password-confirm"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Répétez le mot de passe"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {emailMode === 'signin' ? (
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('reset');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Mot de passe oublié ?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                >
                  Retour à la connexion
                </button>
              )}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-xs font-semibold text-white disabled:opacity-60 transition-colors cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {loadingProvider === 'email'
                    ? 'Patientez...'
                    : emailMode === 'signup'
                    ? 'Créer'
                    : emailMode === 'reset'
                    ? 'Envoyer le lien'
                    : 'Entrer'}
                </span>
              </button>
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-slate-100 flex flex-col items-center gap-3">
          <PWAInstallButton />
          <p className="text-[11px] text-slate-400 text-center font-medium">
            B.O.C By F.Pirquin
          </p>
        </div>
      </div>
    </div>
  );
};
