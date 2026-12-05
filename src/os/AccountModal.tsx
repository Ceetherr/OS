import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  GitMerge,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { checkDisplayNameAvailability } from '../engine/cloudSync';
import { useTraceOS } from '../engine/store';

type AuthTab = 'signin' | 'signup' | 'forgot';

function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AccountModal() {
  const {
    authConfigured,
    authUser,
    profile,
    needsDisplayName,
    syncStatus,
    syncMessage,
    lastSyncedAt,
    accountModalOpen,
    setAccountModalOpen,
    passwordResetToken,
    clearPasswordResetToken,
    guestUploadOffer,
    saveConflicts,
    signInAccount,
    signUpAccount,
    signOutAccount,
    saveDisplayName,
    sendPasswordReset,
    confirmPasswordReset,
    deleteMyAccount,
    respondGuestUploadOffer,
    resolveSaveConflict,
    resolveAllSaveConflicts,
    syncNow,
  } = useTraceOS();

  const [tab, setTab] = useState<AuthTab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [handleHint, setHandleHint] = useState<{ text: string; ok: boolean } | null>(null);

  const mustShow =
    accountModalOpen ||
    Boolean(passwordResetToken) ||
    Boolean(guestUploadOffer) ||
    saveConflicts.length > 0 ||
    Boolean(authUser && needsDisplayName);

  useEffect(() => {
    if (profile?.displayName) {
      setDisplayName(profile.displayName);
    }
  }, [profile?.displayName]);

  useEffect(() => {
    setErrorMsg(null);
    setInfoMsg(null);
    setHandleHint(null);
  }, [tab, accountModalOpen]);

  if (!mustShow) return null;

  const canDismiss =
    !passwordResetToken &&
    !guestUploadOffer &&
    saveConflicts.length === 0 &&
    !(authUser && needsDisplayName);

  const handleCheckHandle = async (candidate: string) => {
    const trimmed = candidate.trim();
    if (trimmed.length < 3) {
      setHandleHint(null);
      return;
    }
    const res = await checkDisplayNameAvailability(trimmed);
    if (!res.ok) {
      if (res.offline || res.status === 503) setHandleHint(null);
      return;
    }
    if (!res.data.valid) {
      setHandleHint({ text: res.data.error || 'Invalid handle format.', ok: false });
    } else if (!res.data.available) {
      setHandleHint({ text: 'Handle already taken.', ok: false });
    } else {
      setHandleHint({ text: 'Handle available.', ok: true });
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await signInAccount(email, password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setPassword('');
    setInfoMsg('Signed in and synced.');
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await signUpAccount(email, password, displayName);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setPassword('');
    if (!res.needsDisplayName) {
      setInfoMsg('Account created and ready.');
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await sendPasswordReset(email);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setInfoMsg('If an account exists for that email, a password reset link has been sent.');
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordResetToken) return;
    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const res = await confirmPasswordReset(newPassword, passwordResetToken);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setNewPassword('');
    setConfirmNewPassword('');
    setTab('signin');
    setInfoMsg('Password reset complete. Sign in with your new password.');
  };

  const handleClaimOrUpdateDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await saveDisplayName(displayName);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setInfoMsg('Unique display name saved.');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      setErrorMsg('Enter your password to confirm account deletion.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const res = await deleteMyAccount(deletePassword);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setDeletePassword('');
    setShowDeleteConfirm(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="TraceOS Account and Cloud Save Sync"
      className="fixed inset-0 z-[1080] flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'var(--t-overlay)' }}
    >
      <div className="w-full max-w-xl t-panel overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div
          className="px-4 py-2.5 border-b-2 flex items-center justify-between gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--t-title-active-bg)',
            color: 'var(--t-title-active-text)',
            borderColor: 'var(--t-border-active)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 shrink-0" style={{ color: 'var(--t-title-active-accent)' }} />
            <h2 className="t-heading-sm font-bold uppercase tracking-wider leading-snug">
              {passwordResetToken
                ? 'Reset Account Password'
                : saveConflicts.length > 0
                ? 'Save Sync Conflict'
                : guestUploadOffer
                ? 'Upload Guest Progress?'
                : authUser
                ? `Investigator Profile · @${profile?.displayName || authUser.name || 'operator'}`
                : 'Investigator Account (Optional)'}
            </h2>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              aria-label="Close account dialog"
              className="w-7 h-7 flex items-center justify-center t-btn-alert shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-4 overflow-y-auto" style={{ backgroundColor: 'var(--t-surface)' }}>
          {/* Status Banners */}
          {errorMsg && (
            <div
              className="p-2.5 border-2 t-text-xs font-semibold flex items-start gap-2"
              style={{
                backgroundColor: 'var(--t-alert-bg)',
                borderColor: 'var(--t-alert)',
                color: 'var(--t-alert)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div
              className="p-2.5 border-2 t-text-xs font-semibold flex items-start gap-2"
              style={{
                backgroundColor: 'var(--t-success-bg)',
                borderColor: 'var(--t-success)',
                color: 'var(--t-success)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* 1. Password Reset Completion View */}
          {passwordResetToken && (
            <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
              <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text)' }}>
                Enter a new password for your TraceOS cloud account.
              </p>
              <div className="space-y-1">
                <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                  New Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 t-input t-text-xs outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full px-3 py-2 t-input t-text-xs outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearPasswordResetToken}
                  className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold"
                >
                  {busy ? 'Updating...' : 'Set New Password'}
                </button>
              </div>
            </form>
          )}

          {/* 2. Conflict Resolution View */}
          {!passwordResetToken && saveConflicts.length > 0 && (
            <div className="space-y-3">
              <div
                className="p-3 border-2 t-text-xs flex items-start gap-2"
                style={{
                  backgroundColor: 'var(--t-warning-bg)',
                  borderColor: 'var(--t-warning)',
                  color: 'var(--t-text)',
                }}
              >
                <GitMerge className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--t-warning)' }} />
                <div>
                  <div className="font-bold">Local and cloud saves have diverged.</div>
                  <div className="mt-0.5" style={{ color: 'var(--t-text-muted)' }}>
                    Select which progress snapshot to keep for each case before cloud sync resumes.
                  </div>
                </div>
              </div>

              {saveConflicts.map((conflict) => {
                const localSolved = conflict.localSave.solvedIds.length;
                const localFiles = Object.keys(conflict.localSave.vfsDeltas || {}).length;
                const cloudSolved = conflict.cloudSave.solvedCount;
                const cloudFiles = Object.keys(conflict.cloudSave.payload.vfsDeltas || {}).length;
                return (
                  <div
                    key={conflict.campaignId}
                    className="p-3 border-2 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--t-surface-2)',
                      borderColor: 'var(--t-border)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="t-text-sm font-bold" style={{ color: 'var(--t-text)' }}>
                        {conflict.campaignTitle}
                      </span>
                      <span className="t-text-mono" style={{ color: 'var(--t-text-muted)' }}>
                        Cloud Rev #{conflict.cloudSave.revision}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div
                        className="p-2.5 t-bevel-inset space-y-1"
                        style={{ backgroundColor: 'var(--t-surface-inset)' }}
                      >
                        <div className="t-text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--t-info)' }}>
                          Local Browser Save
                        </div>
                        <div className="t-text-mono font-bold" style={{ color: 'var(--t-text)' }}>
                          {localSolved} objectives solved
                        </div>
                        <div className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                          {localFiles} edited evidence files
                        </div>
                      </div>

                      <div
                        className="p-2.5 t-bevel-inset space-y-1"
                        style={{ backgroundColor: 'var(--t-surface-inset)' }}
                      >
                        <div className="t-text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--t-success)' }}>
                          Cloud Account Save
                        </div>
                        <div className="t-text-mono font-bold" style={{ color: 'var(--t-text)' }}>
                          {cloudSolved} objectives solved
                        </div>
                        <div className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
                          {cloudFiles} edited files · {formatTimestamp(conflict.cloudSave.updatedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void resolveSaveConflict(conflict.campaignId, 'cloud')}
                        className="px-3 py-1.5 t-btn t-text-xs font-bold"
                      >
                        Keep Cloud Save
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void resolveSaveConflict(conflict.campaignId, 'local')}
                        className="px-3 py-1.5 t-btn-primary t-text-xs font-bold"
                      >
                        Upload Local Save
                      </button>
                    </div>
                  </div>
                );
              })}

              {saveConflicts.length > 1 && (
                <div
                  className="flex items-center justify-end gap-2 pt-2 border-t-2"
                  style={{ borderColor: 'var(--t-border)' }}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resolveAllSaveConflicts('cloud')}
                    className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                  >
                    Keep All Cloud
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resolveAllSaveConflicts('local')}
                    className="px-3 py-1.5 t-btn-accent t-text-xs font-bold"
                  >
                    Upload All Local
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3. First-Login Guest Progress Upload Offer */}
          {!passwordResetToken && saveConflicts.length === 0 && guestUploadOffer && (
            <div className="space-y-3">
              <div
                className="p-3 border-2 t-text-xs flex items-start gap-2.5"
                style={{
                  backgroundColor: 'var(--t-info-bg)',
                  borderColor: 'var(--t-info)',
                  color: 'var(--t-text)',
                }}
              >
                <Upload className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--t-info)' }} />
                <div className="space-y-1">
                  <div className="font-bold">Local Guest Progress Detected</div>
                  <p className="leading-relaxed" style={{ color: 'var(--t-text-muted)' }}>
                    Your cloud account has no saved cases yet. Would you like to upload your existing
                    local Guest progress into{' '}
                    <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                      @{profile?.displayName || authUser?.name || 'your account'}
                    </span>
                    ?
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                {guestUploadOffer.campaigns.map((c) => (
                  <div
                    key={c.campaignId}
                    className="px-3 py-2 t-bevel-inset flex items-center justify-between gap-2 t-text-xs"
                    style={{ backgroundColor: 'var(--t-surface-inset)' }}
                  >
                    <span className="font-bold" style={{ color: 'var(--t-text)' }}>
                      {c.campaignTitle}
                    </span>
                    <span className="t-text-mono font-bold" style={{ color: 'var(--t-success)' }}>
                      {c.save.solvedIds.length} solved · {Object.keys(c.save.vfsDeltas || {}).length} edits
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void respondGuestUploadOffer(false)}
                  className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                >
                  Start Fresh on Account
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void respondGuestUploadOffer(true)}
                  className="px-4 py-1.5 t-btn-primary t-text-xs font-bold flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Guest Progress</span>
                </button>
              </div>
            </div>
          )}

          {/* 4. Signed-In Needs Unique Display Name */}
          {!passwordResetToken &&
            saveConflicts.length === 0 &&
            !guestUploadOffer &&
            authUser &&
            needsDisplayName && (
              <form onSubmit={handleClaimOrUpdateDisplayName} className="space-y-3">
                <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text)' }}>
                  Choose a unique investigator display name (3–24 letters, numbers,{' '}
                  <code
                    className="px-1 t-text-mono"
                    style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                  >
                    _
                  </code>
                  , or{' '}
                  <code
                    className="px-1 t-text-mono"
                    style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                  >
                    -
                  </code>
                  ) before syncing cloud saves.
                </p>
                <div className="space-y-1">
                  <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                    Unique Display Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    placeholder="e.g. maren_ops"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    onBlur={(e) => void handleCheckHandle(e.target.value)}
                    className="w-full px-3 py-1.5 t-input t-text-mono outline-none"
                  />
                  {handleHint && (
                    <div
                      className="t-text-xs font-semibold"
                      style={{ color: handleHint.ok ? 'var(--t-success)' : 'var(--t-alert)' }}
                    >
                      {handleHint.text}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void signOutAccount()}
                    className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                  >
                    Return to Guest Mode
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold"
                  >
                    {busy ? 'Saving...' : 'Claim Handle'}
                  </button>
                </div>
              </form>
            )}

          {/* 5. Signed-In Account Dashboard */}
          {!passwordResetToken &&
            saveConflicts.length === 0 &&
            !guestUploadOffer &&
            authUser &&
            !needsDisplayName && (
              <div className="space-y-4">
                <div
                  className="p-3 t-bevel-inset flex items-center justify-between gap-3"
                  style={{ backgroundColor: 'var(--t-surface-inset)' }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {syncStatus === 'offline' ? (
                      <CloudOff className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--t-warning)' }} />
                    ) : (
                      <Cloud
                        className="w-4 h-4 shrink-0 mt-0.5"
                        style={{
                          color:
                            syncStatus === 'error'
                              ? 'var(--t-alert)'
                              : syncStatus === 'syncing'
                              ? 'var(--t-info)'
                              : 'var(--t-success)',
                        }}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        {syncStatus === 'synced'
                          ? 'Cloud Delta Sync Active'
                          : syncStatus === 'syncing'
                          ? 'Syncing Progress...'
                          : syncStatus === 'offline'
                          ? 'Offline Fallback Active'
                          : syncStatus === 'pending'
                          ? 'Sync Queued Locally'
                          : 'Sync Attention Required'}
                      </div>
                      <div className="t-text-xs mt-0.5 break-words" style={{ color: 'var(--t-text-muted)' }}>
                        {syncMessage ||
                          (lastSyncedAt
                            ? `Last synced ${formatTimestamp(lastSyncedAt)}`
                            : 'Signed in as ' + (authUser.email || profile?.displayName))}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || syncStatus === 'syncing'}
                    onClick={() => void syncNow()}
                    className="px-3 py-1 t-btn t-text-xs font-bold flex items-center gap-1 shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                    <span>Sync Now</span>
                  </button>
                </div>

                <form onSubmit={handleClaimOrUpdateDisplayName} className="space-y-2">
                  <label
                    className="block t-text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--t-text-muted)' }}
                  >
                    Unique Display Name
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      onBlur={(e) => void handleCheckHandle(e.target.value)}
                      className="flex-1 px-3 py-1.5 t-input t-text-mono outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy || displayName.trim() === profile?.displayName}
                      className="px-3 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold whitespace-nowrap"
                    >
                      Update Handle
                    </button>
                  </div>
                  {handleHint && (
                    <div
                      className="t-text-xs font-semibold"
                      style={{ color: handleHint.ok ? 'var(--t-success)' : 'var(--t-alert)' }}
                    >
                      {handleHint.text}
                    </div>
                  )}
                </form>

                <div
                  className="pt-3 border-t-2 flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--t-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => void signOutAccount()}
                    className="px-3 py-1.5 t-btn t-text-xs font-semibold flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out (Guest Mode)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm((v) => !v)}
                    className="px-3 py-1.5 t-btn-alert t-text-xs font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Account</span>
                  </button>
                </div>

                {showDeleteConfirm && (
                  <form
                    onSubmit={handleDeleteAccount}
                    className="p-3 border-2 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--t-alert-bg)',
                      borderColor: 'var(--t-alert)',
                    }}
                  >
                    <div className="flex items-start gap-2 t-text-xs" style={{ color: 'var(--t-alert)' }}>
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Permanently deletes your Neon Auth account, unique handle, and all cloud
                        campaign saves. Local browser progress stays intact in Guest Mode.
                      </span>
                    </div>
                    <input
                      type="password"
                      required
                      placeholder="Confirm current password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      className="w-full px-3 py-1.5 t-input t-text-xs outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        className="px-3 py-1 t-btn t-text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-3 py-1 t-btn-alert disabled:opacity-50 t-text-xs font-bold"
                      >
                        {busy ? 'Deleting...' : 'Confirm Permanent Delete'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

          {/* 6. Guest Mode Default: Sign In / Sign Up / Forgot Password */}
          {!passwordResetToken &&
            saveConflicts.length === 0 &&
            !guestUploadOffer &&
            !authUser && (
              <div className="space-y-3">
                <div
                  className="p-2.5 t-bevel-inset t-text-xs leading-relaxed"
                  style={{
                    backgroundColor: 'var(--t-surface-inset)',
                    color: 'var(--t-text)',
                  }}
                >
                  <span className="font-bold" style={{ color: 'var(--t-accent-text)' }}>
                    Guest Mode Active (Default):
                  </span>{' '}
                  All investigations save locally in your browser without an account. Sign in optionally
                  to sync delta saves across devices.
                </div>

                {!authConfigured && (
                  <div
                    className="p-2.5 border-2 t-text-xs"
                    style={{
                      backgroundColor: 'var(--t-warning-bg)',
                      borderColor: 'var(--t-warning)',
                      color: 'var(--t-text)',
                    }}
                  >
                    Cloud authentication is disabled in this environment (
                    <code
                      className="px-1 t-text-mono"
                      style={{ backgroundColor: 'var(--t-code-bg)', color: 'var(--t-code-text)' }}
                    >
                      VITE_NEON_AUTH_URL
                    </code>{' '}
                    is not set). TraceOS continues working offline in Guest Mode.
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTab('signin')}
                    className={`px-2 py-1.5 t-text-xs font-bold whitespace-nowrap ${
                      tab === 'signin' ? 't-btn-primary' : 't-btn'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('signup')}
                    className={`px-2 py-1.5 t-text-xs font-bold whitespace-nowrap ${
                      tab === 'signup' ? 't-btn-primary' : 't-btn'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('forgot')}
                    className={`px-2 py-1.5 t-text-xs font-bold whitespace-nowrap ${
                      tab === 'forgot' ? 't-btn-primary' : 't-btn'
                    }`}
                  >
                    Reset Password
                  </button>
                </div>

                {tab === 'signin' && (
                  <form onSubmit={handleSignIn} className="space-y-3">
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="investigator@example.com"
                        className="w-full px-3 py-2 t-input t-text-xs outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2 t-input t-text-xs outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setAccountModalOpen(false)}
                        className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                      >
                        Continue as Guest
                      </button>
                      <button
                        type="submit"
                        disabled={busy || !authConfigured}
                        className="px-4 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold"
                      >
                        {busy ? 'Signing In...' : 'Sign In'}
                      </button>
                    </div>
                  </form>
                )}

                {tab === 'signup' && (
                  <form onSubmit={handleSignUp} className="space-y-3">
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Unique Display Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={24}
                        placeholder="maren_ops"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        onBlur={(e) => void handleCheckHandle(e.target.value)}
                        className="w-full px-3 py-1.5 t-input t-text-mono outline-none"
                      />
                      {handleHint && (
                        <div
                          className="t-text-xs font-semibold"
                          style={{ color: handleHint.ok ? 'var(--t-success)' : 'var(--t-alert)' }}
                        >
                          {handleHint.text}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="investigator@example.com"
                        className="w-full px-3 py-2 t-input t-text-xs outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Password (min 8 characters)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2 t-input t-text-xs outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setAccountModalOpen(false)}
                        className="px-3 py-1.5 t-btn t-text-xs font-semibold"
                      >
                        Stay in Guest Mode
                      </button>
                      <button
                        type="submit"
                        disabled={busy || !authConfigured}
                        className="px-4 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold flex items-center gap-1.5"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{busy ? 'Creating...' : 'Create Account'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {tab === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="space-y-3">
                    <p className="t-text-xs leading-relaxed" style={{ color: 'var(--t-text-muted)' }}>
                      Enter your account email and Neon Auth will send you a password reset link.
                    </p>
                    <div className="space-y-1">
                      <label className="block t-text-xs font-bold" style={{ color: 'var(--t-text)' }}>
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="investigator@example.com"
                        className="w-full px-3 py-2 t-input t-text-xs outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={busy || !authConfigured}
                        className="px-4 py-1.5 t-btn-primary disabled:opacity-50 t-text-xs font-bold flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{busy ? 'Sending...' : 'Send Reset Email'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
