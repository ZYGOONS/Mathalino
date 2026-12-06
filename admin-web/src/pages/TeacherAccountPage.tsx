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
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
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
  suffix: string;

  title: string;
  school: string;
  schoolId: string;

  createdAt: unknown;
}

interface SchoolOption {
  id: string;
  name: string;
}

function validSuffix(
  value: string
): boolean {
  const suffix =
    value.trim();

  return suffix.length <= 20 &&
    !/[\u0000-\u001F\u007F]/.test(
      suffix
    );
}

function normalizeMiddleInitial(
  value: string
): string {
  const normalized =
    value
      .trim()
      .replace(/\.+$/, "")
      .slice(0, 1)
      .toUpperCase();

  return normalized
    ? `${normalized}.`
    : "";
}

function composeFullName(
  firstName: string,
  middleInitial: string,
  lastName: string,
  suffix: string
): string {
  return [
    firstName.trim(),
    normalizeMiddleInitial(
      middleInitial
    ),
    lastName.trim(),
    suffix.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}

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
    suffix: "",

    title: "",
    school: "",
    schoolId: "",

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
      return "Use at least 8 characters with at least one letter and one number.";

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

function PasswordEyeIcon({
  visible,
}: {
  visible: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle
        cx="12"
        cy="12"
        r="2.5"
      />
      {!visible && (
        <path d="M4 4l16 16" />
      )}
    </svg>
  );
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
    schoolOptions,
    setSchoolOptions,
  ] =
    useState<SchoolOption[]>([]);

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

  const [
    showCurrentPassword,
    setShowCurrentPassword,
  ] =
    useState(false);

  const [
    showNewPassword,
    setShowNewPassword,
  ] =
    useState(false);

  const [
    showConfirmPassword,
    setShowConfirmPassword,
  ] =
    useState(false);

  useEffect(() => {
    let active = true;

    const loadProfile =
      async (
        user: User
      ) => {
        try {
          setLoading(true);
          setError("");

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

            suffix:
              String(
                data.suffix ??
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

            schoolId:
              String(
                data.schoolId ??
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
            setLoading(false);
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

  useEffect(() => {
    let active = true;

    const loadSchools =
      async () => {
        try {
          const snapshot =
            await getDocs(
              query(
                collection(
                  db,
                  "schools"
                ),
                where(
                  "active",
                  "==",
                  true
                )
              )
            );

          if (!active) {
            return;
          }

          setSchoolOptions(
            snapshot.docs
              .map((schoolDocument) => ({
                id:
                  schoolDocument.id,
                name:
                  String(
                    schoolDocument.data().name ??
                      ""
                  ).trim(),
              }))
              .filter((school) =>
                Boolean(
                  school.name
                )
              )
              .sort((a, b) =>
                a.name.localeCompare(
                  b.name
                )
              )
          );
        } catch (schoolError) {
          console.error(
            "Unable to load active schools:",
            schoolError
          );
        }
      };

    void loadSchools();

    return () => {
      active = false;
    };
  }, []);

  const handleInputChange = (
    field:
      | "firstName"
      | "middleInitial"
      | "lastName"
      | "suffix"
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

    setError("");
    setSuccess("");
  };

  const handleStartEdit =
    () => {
      setEditing(true);
      setError("");
      setSuccess("");
    };

  const handleCancelEdit =
    () => {
      setProfile(
        savedProfile
      );

      setEditing(false);
      setError("");
      setSuccess("");
    };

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

      const suffix =
        profile.suffix.trim();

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

      if (
        !validSuffix(
          suffix
        )
      ) {
        setError(
          "Suffix must be 20 characters or less and cannot contain control characters."
        );

        return;
      }

      if (!school) {
        setError(
          "Select your school or organization."
        );

        return;
      }

      const selectedSchool =
        schoolOptions.find(
          (option) =>
            option.name ===
            school
        );

      const schoolId =
        selectedSchool?.id ??
        (
          school ===
          savedProfile.school
            ? savedProfile.schoolId
            : ""
        );

      try {
        setSaving(true);
        setError("");
        setSuccess("");

        const userReference =
          doc(
            db,
            "users",
            user.uid
          );

        const fullName =
          composeFullName(
            firstName,
            middleInitial,
            lastName,
            suffix
          );

        await updateDoc(
          userReference,
          {
            firstName,
            middleInitial,
            lastName,
            suffix,
            fullName,
            displayName:
              title ===
              "No title"
                ? firstName
                : `${title} ${lastName}`,
            title,
            school,
            schoolId,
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
          suffix,
          title,
          school,
          schoolId,
        };

        setProfile(
          updatedProfile
        );

        setSavedProfile(
          updatedProfile
        );

        setEditing(false);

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
        setSaving(false);
      }
    };

  const resetPasswordForm =
    () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError("");

      setShowCurrentPassword(
        false
      );

      setShowNewPassword(
        false
      );

      setShowConfirmPassword(
        false
      );
    };

  const openPasswordDialog =
    () => {
      resetPasswordForm();

      setError("");
      setSuccess("");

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
        !/[A-Za-z]/.test(
          newPassword
        )
      ) {
        setPasswordError(
          "Your new password must contain at least one letter."
        );

        return;
      }

      if (
        !/[0-9]/.test(
          newPassword
        )
      ) {
        setPasswordError(
          "Your new password must contain at least one number."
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

  const fullName =
    composeFullName(
      profile.firstName,
      profile.middleInitial,
      profile.lastName,
      profile.suffix
    );

  const hasLegacySchool =
    Boolean(
      profile.school &&
      !schoolOptions.some(
        (option) =>
          option.name ===
          profile.school
      )
    );

  return (
    <TeacherLayout>

      <div className="teacher-account-main">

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

        {loading && (
          <div className="teacher-account-card">

            <div className="teacher-account-message">
              Loading account...
            </div>

          </div>
        )}

        {!loading &&
          error && (
            <div
              className="teacher-account-alert error"
              role="alert"
            >
              {error}
            </div>
          )}

        {!loading &&
          success && (
            <div
              className="teacher-account-alert success"
              role="status"
            >
              {success}
            </div>
          )}

        {!loading && (
          <section className="teacher-account-card">

            <div className="teacher-account-profile">

              <div className="teacher-account-avatar">

                {profile.firstName
                  .charAt(0)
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
                  maxLength={3}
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

                <label htmlFor="teacher-suffix">
                  Suffix
                </label>

                <input
                  id="teacher-suffix"
                  type="text"
                  maxLength={20}
                  placeholder="e.g. Jr., Sr., II, III"
                  value={
                    profile.suffix
                  }
                  disabled={
                    !editing ||
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleInputChange(
                      "suffix",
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

                    {schoolOptions.map(
                      (
                        school
                      ) => (
                        <option
                          key={
                            school.id
                          }
                          value={
                            school.name
                          }
                        >
                          {school.name}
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

                <div className="teacher-account-password-input-wrap">

                  <input
                    id="teacher-current-password"
                    type={
                      showCurrentPassword
                        ? "text"
                        : "password"
                    }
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

                  <button
                    type="button"
                    className="teacher-account-password-visibility"
                    aria-label={
                      showCurrentPassword
                        ? "Hide current password"
                        : "Show current password"
                    }
                    title={
                      showCurrentPassword
                        ? "Hide password"
                        : "Show password"
                    }
                    disabled={
                      savingPassword
                    }
                    onClick={() =>
                      setShowCurrentPassword(
                        (
                          current
                        ) =>
                          !current
                      )
                    }
                  >
                    <PasswordEyeIcon
                      visible={
                        showCurrentPassword
                      }
                    />
                  </button>

                </div>

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-new-password">
                  NEW PASSWORD
                </label>

                <div className="teacher-account-password-input-wrap">

                  <input
                    id="teacher-new-password"
                    type={
                      showNewPassword
                        ? "text"
                        : "password"
                    }
                    autoComplete="current-password"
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

                  <button
                    type="button"
                    className="teacher-account-password-visibility"
                    aria-label={
                      showNewPassword
                        ? "Hide new password"
                        : "Show new password"
                    }
                    title={
                      showNewPassword
                        ? "Hide password"
                        : "Show password"
                    }
                    disabled={
                      savingPassword
                    }
                    onClick={() =>
                      setShowNewPassword(
                        (
                          current
                        ) =>
                          !current
                      )
                    }
                  >
                    <PasswordEyeIcon
                      visible={
                        showNewPassword
                      }
                    />
                  </button>

                </div>

              </div>

              <div className="teacher-account-field">

                <label htmlFor="teacher-confirm-password">
                  CONFIRM NEW PASSWORD
                </label>

                <div className="teacher-account-password-input-wrap">

                  <input
                    id="teacher-confirm-password"
                    type={
                      showConfirmPassword
                        ? "text"
                        : "password"
                    }
                    autoComplete="current-password"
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

                  <button
                    type="button"
                    className="teacher-account-password-visibility"
                    aria-label={
                      showConfirmPassword
                        ? "Hide confirmation password"
                        : "Show confirmation password"
                    }
                    title={
                      showConfirmPassword
                        ? "Hide password"
                        : "Show password"
                    }
                    disabled={
                      savingPassword
                    }
                    onClick={() =>
                      setShowConfirmPassword(
                        (
                          current
                        ) =>
                          !current
                      )
                    }
                  >
                    <PasswordEyeIcon
                      visible={
                        showConfirmPassword
                      }
                    />
                  </button>

                </div>

              </div>

            </div>

            <div className="teacher-account-password-note">
              Use at least 8 characters with at least one letter and one number.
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