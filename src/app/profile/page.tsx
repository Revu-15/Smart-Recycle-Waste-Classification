"use client";

import { FormEvent, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Award, Calendar, CheckCircle2, Leaf, LogIn, Mail, Save, ShieldCheck, UserCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser, setCurrentUser, subscribeToAuth, type UserProfile } from "@/lib/auth";

export default function ProfilePage() {
  const user = useSyncExternalStore(subscribeToAuth, getCurrentUser, () => null);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftAccountType, setDraftAccountType] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const nameInput = draftName ?? user?.name ?? "";
  const accountTypeInput = draftAccountType ?? user?.accountType ?? "Household Recycler";

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setStatusMessage(null);
    setErrorMessage(null);
    setSaving(true);

    try {
      const response = await fetch("/api/auth/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          name: nameInput.trim(),
          accountType: accountTypeInput,
          ...(newPassword ? { currentPassword, newPassword } : {}),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMessage(data.error || "Failed to update profile.");
        setSaving(false);
        return;
      }

      const updatedProfile: UserProfile = {
        ...user,
        name: data.user.name,
        accountType: data.user.accountType || accountTypeInput,
        role: `${data.user.accountType || accountTypeInput} — Member`,
      };
      setCurrentUser(updatedProfile);
      setCurrentPassword("");
      setNewPassword("");
      setStatusMessage(data.message || "Profile updated successfully!");
    } catch {
      setErrorMessage("Unable to update profile right now.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <Link
          href="/dashboard"
          className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-900 transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>

        {!user ? (
          <Card className="border-0 shadow-xl shadow-emerald-100/60 p-8 text-center">
            <UserCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h1 className="mt-4 text-2xl font-bold text-slate-900">Sign in to view your profile</h1>
            <p className="mt-2 text-sm text-slate-500">
              Create an account or sign in to personalize your profile and manage your credentials.
            </p>
            <Link
              href="/login"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
            >
              <LogIn className="h-4 w-4" />
              Go to Sign In / Create Account
            </Link>
          </Card>
        ) : (
          <Card className="border-0 shadow-xl shadow-emerald-100/60 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-800 to-teal-900 p-6 sm:p-8 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/20 text-2xl font-bold text-white border border-white/30 backdrop-blur">
                  {(user.name[0] ?? "U").toUpperCase()}
                </div>
                <div>
                  <h1 className="text-2xl font-bold">{user.name}</h1>
                  <p className="text-sm text-emerald-200 flex items-center gap-1.5 mt-0.5">
                    <Mail className="h-3.5 w-3.5" />
                    {user.email}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-full bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 border border-emerald-400/30">
                <ShieldCheck className="h-4 w-4 text-emerald-300" />
                Verified Account
              </span>
            </div>

            <CardHeader className="pt-6">
              <CardTitle className="flex items-center gap-2 text-xl font-bold text-slate-900">
                <UserCircle2 className="h-5 w-5 text-emerald-600" />
                Account & Recycling Overview
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Calendar className="h-4 w-4 text-emerald-600" />
                    Member Since
                  </div>
                  <p className="mt-2 text-base font-semibold text-slate-900">
                    {user.joinedDate ?? "Active Member"}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Award className="h-4 w-4 text-emerald-600" />
                    Account Type
                  </div>
                  <p className="mt-2 text-base font-semibold text-slate-900">
                    {user.accountType ?? "Household Recycler"}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Leaf className="h-4 w-4 text-emerald-600" />
                    Primary Usage
                  </div>
                  <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                    Image-based waste classification, recycling guidance, and analytics.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Feedback Contributions
                  </div>
                  <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                    Enabled to confirm predictions and submit corrections for YOLO review.
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900">Update Account Details</h2>
                {statusMessage && (
                  <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {statusMessage}
                  </p>
                )}
                {errorMessage && (
                  <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{errorMessage}</p>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-slate-700">
                    Display Name
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500"
                    />
                  </label>
                  <label className="block text-sm font-semibold text-slate-700">
                    Account Role
                    <select
                      value={accountTypeInput}
                      onChange={(e) => setDraftAccountType(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500"
                    >
                      <option value="Household Recycler">Household Recycler</option>
                      <option value="Student / Researcher">Student / Researcher</option>
                      <option value="Volunteer / Green Ambassador">Volunteer / Green Ambassador</option>
                      <option value="Municipal / Facility Operator">Municipal / Facility Operator</option>
                    </select>
                  </label>
                  <label className="block text-sm font-semibold text-slate-700">
                    Current Password (optional)
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Only needed to change password"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500"
                    />
                  </label>
                  <label className="block text-sm font-semibold text-slate-700">
                    New Password (optional)
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
