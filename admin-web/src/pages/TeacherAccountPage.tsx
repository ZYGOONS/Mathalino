import {
  useEffect,
  useState,
} from "react";

import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from "firebase/auth";

import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import "./TeacherAccountPage.css";

interface TeacherProfile {
  uid: string;
  email: string;
  role: string;

  firstName: string;
  middleInitial: string;
  lastName: string;

  title: string;
  school: string;

  createdAt: unknown;
}

const SCHOOL_OPTIONS = [
  "University of Cebu - Banilad",
] as const;

function formatTimestamp(
  value: unknown
): string {
  if (!value) {
    return "—";
  }

  const timestamp =
    value as Timestamp;

  if (
    typeof timestamp?.toDate ===
    "function"
  ) {
    return timestamp
      .toDate()
      .toLocaleDateString(
        "en-US",
        {
          year: "numeric",
          month: "long",
          day: "numeric",
        }
      );
  }

  return "—";
}

function getInitialProfile():
  TeacherProfile {
  return {
    uid: "",
    email: "",
    role: "teacher",

    firstName: "",
    middleInitial: "",
    lastName: "",

    title: "",
    school: "",

    createdAt: null,
  };
}

function getPasswordError(
  error: unknown
): string {
  if (
    typeof error !==
      "object" ||
    error === null ||
    !("code" in error)
  ) {
    return "Unable to change your password.";
  }

  const code =
    String(
      (
        error as {
          code?: unknown;
        }
      ).code ?? ""
    );

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "Your current password is incorrect.";

    case "auth/weak-password":
      return "The new password is too weak.";

    case "auth/too-many-requests":
      return "Too many attempts. Try again later.";

    case "auth/network-request-failed":
      return "Check your internet connection and try again.";

    case "auth/requires-recent-login":
      return "Please sign in again before changing your password.";

    default:
      return "Unable to change your password.";
  }
}

function TeacherAccountPage() {
  const [
    profile,
    setProfile,
  ] =
    useState<TeacherProfile>(
      getInitialProfile()
    );

  const [
    savedProfile,
    setSavedProfile,
  ] =
    useState<TeacherProfile>(
      getInitialProfile()
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    saving,
    setSaving,
  ] =
    useState(false);

  const [
    editing,
    setEditing,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    success,
    setSuccess,
  ] =
    useState("");

  /*
   * =========================
   * PASSWORD
   * =========================
   */

  const [
    passwordDialogOpen,
    setPasswordDialogOpen,
  ] =
    useState(false);

  const [
    currentPassword,
    setCurrentPassword,
  ] =
    useState("");

  const [
    newPassword,
    setNewPassword,
  ] =
    useState("");

  const [
    confirmPassword,
    setConfirmPassword,
  ] =
    useState("");

  const [
    savingPassword,
    setSavingPassword,
  ] =
    useState(false);

  const [
    passwordError,
    setPasswordError,
  ] =
    useState("");

  /*
   * =========================
   * LOAD TEACHER PROFILE
   * =========================
   */

  useEffect(() => {
    let active = true;

    const loadProfile =
      async (
        user: User
      ) => {
        try {
          setLoading(
            true
          );

          setError(
            ""
          );

          const userReference =
            doc(
              db,
              "users",
              user.uid
            );

          const userSnapshot =
            await getDoc(
              userReference
            );

          if (
            !userSnapshot.exists()
          ) {
            throw new Error(
              "Teacher profile was not found."
            );
          }

          const data =
            userSnapshot.data();

          if (
            data.role !==
            "teacher"
          ) {
            throw new Error(
              "This account is not a teacher account."
            );
          }

          if (!active) {
            return;
          }

          const loadedProfile:
            TeacherProfile = {
            uid:
              user.uid,

            email:
              String(
                data.email ??
                  user.email ??
                  ""
              ),

            role:
              String(
                data.role ??
                  "teacher"
              ),

            firstName:
              String(
                data.firstName ??
                  ""
              ),

            middleInitial:
              String(
                data.middleInitial ??
                  ""
              ),

            lastName:
              String(
                data.lastName ??
                  ""
              ),

            title:
              String(
                data.title ??
                  ""
              ),

            school:
              String(
                data.school ??
                  ""
              ),

            createdAt:
              data.createdAt ??
              null,
          };

          setProfile(
            loadedProfile
          );

          setSavedProfile(
            loadedProfile
          );
        } catch (
          profileError
        ) {
          console.error(
            "Unable to load teacher profile:",
            profileError
          );

          if (active) {
            setError(
              "Unable to load your account information."
            );
          }
        } finally {
          if (active) {
            setLoading(
              false
            );
          }
        }
      };

    const unsubscribe =
      onAuthStateChanged(
        auth,
        (
          user
        ) => {
          if (!user) {
            return;
          }

          void loadProfile(
            user
          );
        }
      );

    return () => {
      active = false;

      unsubscribe();
    };
  }, []);

  /*
   * =========================
   * EDIT PROFILE
   * =========================
   */

  const handleInputChange = (
    field:
      | "firstName"
      | "middleInitial"
      | "lastName"
      | "title"
      | "school",
    value: string
  ) => {
    setProfile(
      (
        currentProfile
      ) => ({
        ...currentProfile,

        [field]:
          value,
      })
    );

    setError(
      ""
    );

    setSuccess(
      ""
    );
  };

  const handleStartEdit =
    () => {
      setEditing(
        true
      );

      setError(
        ""
      );

      setSuccess(
        ""
      );
    };

  const handleCancelEdit =
    () => {
      setProfile(
        savedProfile
      );

      setEditing(
        false
      );

      setError(
        ""
      );

      setSuccess(
        ""
      );
    };

  /*
   * =========================
   * SAVE PROFILE
   * =========================
   */

  const handleSave =
    async () => {
      const user =
        auth.currentUser;

      if (!user) {
        setError(
          "Your session has expired. Please sign in again."
        );

        return;
      }

      const firstName =
        profile.firstName.trim();

      const middleInitial =
        profile.middleInitial.trim();

      const lastName =
        profile.lastName.trim();

      const title =
        profile.title.trim();

      const school =
        profile.school.trim();

      if (
        !firstName ||
        !lastName
      ) {
        setError(
          "First name and last name are required."
        );

        return;
      }

      if (!school) {
        setError(
          "Select your school or organization."
        );

        return;
      }

      try {
        setSaving(
          true
        );

        setError(
          ""
        );

        setSuccess(
          ""
        );

        const userReference =
          doc(
            db,
            "users",
            user.uid
          );

        const fullName =
          [
            firstName,
            middleInitial,
            lastName,
          ]
            .filter(
              Boolean
            )
            .join(
              " "
            );

        await updateDoc(
          userReference,
          {
            firstName,

            middleInitial,

            lastName,

            fullName,

            displayName:
              fullName,

            title,

            school,

            updatedAt:
              serverTimestamp(),
          }
        );

        const updatedProfile:
          TeacherProfile = {
          ...profile,

          firstName,
          middleInitial,
          lastName,
          title,
          school,
        };

        setProfile(
          updatedProfile
        );

        setSavedProfile(
          updatedProfile
        );

        setEditing(
          false
        );

        setSuccess(
          "Account information updated successfully."
        );
      } catch (
        saveError
      ) {
        console.error(
          "Unable to update teacher profile:",
          saveError
        );

        setError(
          "Unable to update your account information."
        );
      } finally {
        setSaving(
          false
        );
      }
    };

  /*
   * =========================
   * PASSWORD DIALOG
   * =========================
   */

  const resetPasswordForm =
    () => {
      setCurrentPassword(
        ""
      );

      setNewPassword(
        ""
      );

      setConfirmPassword(
        ""
      );

      setPasswordError(
        ""
      );
    };

  const openPasswordDialog =
    () => {
      resetPasswordForm();

      setError(
        ""
      );

      setSuccess(
        ""
      );

      setPasswordDialogOpen(
        true
      );
    };

  const closePasswordDialog =
    () => {
      if (
        savingPassword
      ) {
        return;
      }

      resetPasswordForm();

      setPasswordDialogOpen(
        false
      );
    };

  /*
   * =========================
   * CHANGE PASSWORD
   * =========================
   */

  const handleChangePassword =
    async () => {
      const user =
        auth.currentUser;

      if (
        !user ||
        !user.email
      ) {
        setPasswordError(
          "Your session has expired. Please sign in again."
        );

        return;
      }

      if (
        !currentPassword
      ) {
        setPasswordError(
          "Enter your current password."
        );

        return;
      }

      if (
        newPassword.length <
        8
      ) {
        setPasswordError(
          "Your new password must contain at least 8 characters."
        );

        return;
      }

      if (
        newPassword !==
        confirmPassword
      ) {
        setPasswordError(
          "The new passwords do not match."
        );

        return;
      }

      if (
        currentPassword ===
        newPassword
      ) {
        setPasswordError(
          "Choose a new password that is different from your current password."
        );

        return;
      }

      try {
        setSavingPassword(
          true
        );

        setPasswordError(
          ""
        );

        const credential =
          EmailAuthProvider
            .credential(
              user.email,
              currentPassword
            );

        await reauthenticateWithCredential(
          user,
          credential
        );

        await updatePassword(
          user,
          newPassword
        );

        resetPasswordForm();

        setPasswordDialogOpen(
          false
        );

        setSuccess(
          "Password changed successfully."
        );
      } catch (
        changePasswordError
      ) {
        console.error(
          "Unable to change password:",
          changePasswordError
        );

        setPasswordError(
          getPasswordError(
            changePasswordError
          )
        );
      } finally {
        setSavingPassword(
          false
        );
      }
    };

  /*
   * =========================
   * DISPLAY VALUES
   * =========================
   */

  const fullName =
    [
      profile.firstName,
      profile.middleInitial,
      profile.lastName,
    ]
      .filter(
        Boolean
      )
      .join(
        " "
      );

  const hasLegacySchool =
    Boolean(
      profile.school &&
      !SCHOOL_OPTIONS.includes(
        profile.school as
          typeof SCHOOL_OPTIONS[number]
      )
    );

  return (
    <TeacherLayout>

      <div className="teacher-account-main">

        {/* =========================
            PAGE HEADING
            ========================= */}

        <div className="teacher-account-heading">

          <div>

            <span className="teacher-account-eyebrow">
              TEACHER ACCOUNT
            </span>

            <h2>
              Account
            </h2>

            <p>
              View and update your Mathalino teacher information.
            </p>

          </div>

          {!loading && (
            <button
              type="button"
              className={
                editing
                  ? "teacher-account-edit cancel"
                  : "teacher-account-edit"
              }
              disabled={
                saving
              }
              onClick={
                editing
                  ? handleCancelEdit
                  : handleStartEdit
              }
            >
              {editing
                ? "Cancel"
                : "Edit Profile"}
            </button>
          )}

        </div>

        {/* =========================
            LOADING
            ========================= */}

        {loading && (
          <div className="teacher-account-card">

            <div className="teacher-account-message">
              Loading account...
            </div>

          </div>
        )}

        {/* =========================
            ERROR
            ========================= */}

        {!loading &&
          error && (
            <div
              className="teacher-account-alert error"
              role="alert"
            >
              {error}
            </div>
          )}

        {/* =========================
            SUCCESS
            ========================= */}

        {!loading &&
          success && (
            <div
              className="teacher-account-alert success"
              role="status"
            >
              {success}
            </div>
          )}

        {/* =========================
            ACCOUNT CARD
            ========================= */}

        {!loading && (
          <section className="teacher-account-card">

            {/* PROFILE HEADER */}

            <div className="teacher-account-profile">

              <div className="teacher-account-avatar">

                {profile.firstName
                  .charAt(
                    0
                  )
                  .toUpperCase() ||
                  "T"}

              </div>

              <div>

                <h3>
                  {fullName ||
                    "Teacher"}
                </h3>

                <p>
                  {profile.title ||
                    "Teacher"}
                </p>

              </div>

            </div>

            {/* =========================
                PERSONAL INFORMATION
                ========================= */}

            <div className="teacher-account-section-title">

              <span>
                PERSONAL INFORMATION
              </span>

              <h4>
                Teacher Profile
              </h4>

            </div>

            <div className="teacher-account-grid">

              <div className="teacher-account-field">

                <label htmlFor="teacher-first-name">
                  FIRST NAME
                </label>

                <input
                  id="teacher-first-name"
                  type="text"
                  value={
                    profile.firstName
                  }
                  disabled={
                    !editing ||
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleInputChange(
                      "firstName",
                      event.target.value
                    )
                  }
                />

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-middle-initial">
                  MIDDLE INITIAL
                </label>

                <input
                  id="teacher-middle-initial"
                  type="text"
                  maxLength={
                    3
                  }
                  value={
                    profile.middleInitial
                  }
                  disabled={
                    !editing ||
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleInputChange(
                      "middleInitial",
                      event.target.value
                    )
                  }
                />

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-last-name">
                  LAST NAME
                </label>

                <input
                  id="teacher-last-name"
                  type="text"
                  value={
                    profile.lastName
                  }
                  disabled={
                    !editing ||
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleInputChange(
                      "lastName",
                      event.target.value
                    )
                  }
                />

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-title">
                  TITLE
                </label>

                <input
                  id="teacher-title"
                  type="text"
                  value={
                    profile.title
                  }
                  disabled={
                    !editing ||
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleInputChange(
                      "title",
                      event.target.value
                    )
                  }
                />

              </div>

              <div className="teacher-account-field full">

                <label htmlFor="teacher-school">
                  SCHOOL / ORGANIZATION
                </label>

                {editing ? (
                  <select
                    id="teacher-school"
                    value={
                      profile.school
                    }
                    disabled={
                      saving
                    }
                    onChange={(
                      event
                    ) =>
                      handleInputChange(
                        "school",
                        event.target.value
                      )
                    }
                  >

                    <option value="">
                      Select school or organization
                    </option>

                    {hasLegacySchool && (
                      <option
                        value={
                          profile.school
                        }
                      >
                        {profile.school}
                      </option>
                    )}

                    {SCHOOL_OPTIONS.map(
                      (
                        school
                      ) => (
                        <option
                          key={
                            school
                          }
                          value={
                            school
                          }
                        >
                          {school}
                        </option>
                      )
                    )}

                  </select>
                ) : (
                  <input
                    id="teacher-school"
                    type="text"
                    value={
                      profile.school ||
                      "—"
                    }
                    disabled
                    readOnly
                  />
                )}

              </div>

            </div>

            {/* =========================
                SAVE
                ========================= */}

            {editing && (
              <div className="teacher-account-save-area">

                <button
                  type="button"
                  className="teacher-account-save"
                  disabled={
                    saving
                  }
                  onClick={() => {
                    void handleSave();
                  }}
                >
                  {saving
                    ? "Saving..."
                    : "Save Changes"}
                </button>

              </div>
            )}

            {/* =========================
                ACCOUNT INFORMATION
                ========================= */}

            <div className="teacher-account-section-title account-section-space">

              <span>
                ACCOUNT INFORMATION
              </span>

              <h4>
                Login & Access
              </h4>

            </div>

            <div className="teacher-account-grid">

              <div className="teacher-account-info-box">

                <span>
                  EMAIL
                </span>

                <strong>
                  {profile.email ||
                    "—"}
                </strong>

              </div>

              <div className="teacher-account-info-box">

                <span>
                  ROLE
                </span>

                <strong>
                  Teacher
                </strong>

              </div>

              <div className="teacher-account-info-box">

                <span>
                  DATE CREATED
                </span>

                <strong>
                  {formatTimestamp(
                    profile.createdAt
                  )}
                </strong>

              </div>

              <div className="teacher-account-info-box">

                <span>
                  USER ID
                </span>

                <strong className="teacher-account-uid">
                  {profile.uid}
                </strong>

              </div>

            </div>

            {/* =========================
                SECURITY
                ========================= */}

            <div className="teacher-account-section-title account-section-space">

              <span>
                SECURITY
              </span>

              <h4>
                Password
              </h4>

            </div>

            <div className="teacher-account-security">

              <div>

                <strong>
                  Change your password
                </strong>

                <p>
                  Verify your current password before creating a new one.
                </p>

              </div>

              <button
                type="button"
                className="teacher-account-password-button"
                disabled={
                  saving ||
                  editing
                }
                onClick={
                  openPasswordDialog
                }
              >
                Change Password
              </button>

            </div>

          </section>
        )}

      </div>

      {/* =========================
          CHANGE PASSWORD MODAL
          ========================= */}

      {passwordDialogOpen && (
        <div
          className="teacher-account-modal-backdrop"
          role="presentation"
        >

          <div
            className="teacher-account-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="teacher-password-title"
          >

            <div className="teacher-account-modal-heading">

              <div>

                <span>
                  SECURITY
                </span>

                <h3 id="teacher-password-title">
                  Change Password
                </h3>

                <p>
                  Enter your current password before setting a new one.
                </p>

              </div>

              <button
                type="button"
                className="teacher-account-modal-close"
                aria-label="Close"
                disabled={
                  savingPassword
                }
                onClick={
                  closePasswordDialog
                }
              >
                ×
              </button>

            </div>

            {passwordError && (
              <div
                className="teacher-account-password-error"
                role="alert"
              >
                {passwordError}
              </div>
            )}

            <div className="teacher-account-password-fields">

              <div className="teacher-account-field">

                <label htmlFor="teacher-current-password">
                  CURRENT PASSWORD
                </label>

                <input
                  id="teacher-current-password"
                  type="password"
                  autoComplete="current-password"
                  value={
                    currentPassword
                  }
                  disabled={
                    savingPassword
                  }
                  onChange={(
                    event
                  ) => {
                    setCurrentPassword(
                      event.target.value
                    );

                    setPasswordError(
                      ""
                    );
                  }}
                />

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-new-password">
                  NEW PASSWORD
                </label>

                <input
                  id="teacher-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={
                    newPassword
                  }
                  disabled={
                    savingPassword
                  }
                  onChange={(
                    event
                  ) => {
                    setNewPassword(
                      event.target.value
                    );

                    setPasswordError(
                      ""
                    );
                  }}
                />

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-confirm-password">
                  CONFIRM NEW PASSWORD
                </label>

                <input
                  id="teacher-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={
                    confirmPassword
                  }
                  disabled={
                    savingPassword
                  }
                  onChange={(
                    event
                  ) => {
                    setConfirmPassword(
                      event.target.value
                    );

                    setPasswordError(
                      ""
                    );
                  }}
                />

              </div>

            </div>

            <div className="teacher-account-password-note">
              Use at least 8 characters for your new password.
            </div>

            <div className="teacher-account-modal-actions">

              <button
                type="button"
                className="teacher-account-modal-cancel"
                disabled={
                  savingPassword
                }
                onClick={
                  closePasswordDialog
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="teacher-account-modal-confirm"
                disabled={
                  savingPassword
                }
                onClick={() => {
                  void handleChangePassword();
                }}
              >
                {savingPassword
                  ? "Saving..."
                  : "Save Password"}
              </button>

            </div>

          </div>

        </div>
      )}

    </TeacherLayout>
  );
}

export default TeacherAccountPage;