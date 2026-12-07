import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  useNavigate,
} from "react-router";

import {
  onAuthStateChanged,
  signOut,
} from "firebase/auth";

import {
  doc,
  getDoc,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import {
  TEACHER_DOCUMENT_TYPES,
  TEACHER_PROOF_MAX_BYTES,
  createInitialTeacherApplication,
  getTeacherApplication,
  replaceRejectedTeacherProof,
  uploadTeacherProof,
  validateTeacherProofFile,
  type TeacherApplication,
  type TeacherDocumentType,
} from "../services/teacherVerification";

import mathalinoLogo from "../assets/mathalino-logo.png";

import "./TeacherVerificationPage.css";

type VerificationState =
  | "loading"
  | "missing"
  | "pending"
  | "rejected"
  | "error";

function TeacherVerificationPage() {
  const navigate =
    useNavigate();

  const [state, setState] =
    useState<VerificationState>(
      "loading"
    );

  const [application, setApplication] =
    useState<TeacherApplication | null>(
      null
    );

  const [schoolName, setSchoolName] =
    useState("");

  const [documentType, setDocumentType] =
    useState<TeacherDocumentType>(
      "Teacher ID"
    );

  const [proofFile, setProofFile] =
    useState<File | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  const [privacyOpen, setPrivacyOpen] =
    useState(false);

  const loadVerification =
    useCallback(
      async () => {
        const currentUser =
          auth.currentUser;

        if (!currentUser) {
          navigate("/", {
            replace: true,
          });
          return;
        }

        try {
          setState("loading");
          setError("");

          const userSnapshot =
            await getDoc(
              doc(
                db,
                "users",
                currentUser.uid
              )
            );

          if (!userSnapshot.exists()) {
            await signOut(auth);
            navigate("/", {
              replace: true,
            });
            return;
          }

          const userData =
            userSnapshot.data();

          const role =
            String(userData.role ?? "")
              .trim()
              .toLowerCase();

          if (role !== "teacher") {
            navigate("/", {
              replace: true,
            });
            return;
          }

          setSchoolName(
            String(
              userData.school ?? ""
            ).trim()
          );

          const currentApplication =
            await getTeacherApplication(
              currentUser.uid
            );

          setApplication(
            currentApplication
          );

          if (!currentApplication) {
            setState("missing");
            return;
          }

          if (
            currentApplication.status ===
            "approved"
          ) {
            navigate(
              "/teacher-dashboard",
              {
                replace: true,
              }
            );
            return;
          }

          if (
            currentApplication.status ===
            "rejected"
          ) {
            setDocumentType(
              TEACHER_DOCUMENT_TYPES.includes(
                currentApplication.documentType as TeacherDocumentType
              )
                ? (currentApplication.documentType as TeacherDocumentType)
                : "Teacher ID"
            );
            setState("rejected");
            return;
          }

          setState("pending");
        } catch (loadError) {
          console.error(
            "Unable to load teacher verification:",
            loadError
          );

          setError(
            "Unable to load your teacher verification status. Please try again."
          );
          setState("error");
        }
      },
      [navigate]
    );

  useEffect(() => {
    const unsubscribe =
      onAuthStateChanged(
        auth,
        (user) => {
          if (!user) {
            navigate("/", {
              replace: true,
            });
            return;
          }

          void loadVerification();
        }
      );

    return unsubscribe;
  }, [loadVerification, navigate]);

  const handleProofSubmit =
    async (
      event: FormEvent<HTMLFormElement>
    ) => {
      event.preventDefault();

      const currentUser =
        auth.currentUser;

      if (!currentUser) {
        navigate("/", {
          replace: true,
        });
        return;
      }

      if (!proofFile) {
        setError(
          "Choose your proof of teaching document."
        );
        return;
      }

      const validationError =
        await validateTeacherProofFile(
          proofFile
        );

      if (validationError) {
        setError(validationError);
        return;
      }

      try {
        setBusy(true);
        setError("");

        const asset =
          await uploadTeacherProof(
            proofFile
          );

        if (state === "rejected") {
          await replaceRejectedTeacherProof(
            currentUser.uid,
            documentType,
            asset
          );
        } else {
          if (!schoolName) {
            throw new Error(
              "Your teacher profile does not contain a school. Contact the administrator."
            );
          }

          await createInitialTeacherApplication(
            currentUser.uid,
            schoolName,
            documentType,
            asset
          );
        }

        setProofFile(null);
        await loadVerification();
      } catch (submitError) {
        console.error(
          "Teacher proof submission failed:",
          submitError
        );

        const message =
          submitError instanceof Error
            ? submitError.message
            : "";

        if (
          message ===
          "APPLICATION_ALREADY_EXISTS"
        ) {
          await loadVerification();
          return;
        }

        if (
          message ===
            "APPLICATION_NOT_REJECTED" ||
          message ===
            "APPLICATION_NOT_FOUND"
        ) {
          await loadVerification();
          return;
        }

        setError(
          message ||
            "Unable to submit the proof document. Please try again."
        );
      } finally {
        setBusy(false);
      }
    };

  const handleSignOut =
    async () => {
      await signOut(auth);
      navigate("/", {
        replace: true,
      });
    };

  return (
    <div className="teacher-verification-page">
      <main className="teacher-verification-card">
        <div className="teacher-verification-brand">
          <img
            src={mathalinoLogo}
            alt="Mathalino"
          />
        </div>

        {state === "loading" && (
          <div className="teacher-verification-centered">
            <span className="teacher-verification-eyebrow">
              TEACHER VERIFICATION
            </span>
            <h1>Checking your registration</h1>
            <p>
              Loading your teacher application status...
            </p>
          </div>
        )}

        {state === "pending" && (
          <div className="teacher-verification-centered">
            <div className="teacher-verification-status pending">
              Pending review
            </div>
            <span className="teacher-verification-eyebrow">
              REGISTRATION SUBMITTED
            </span>
            <h1>Your application is being reviewed</h1>
            <p>
              An administrator will review your proof of teaching. Refresh this page to check the decision.
            </p>

            <div className="teacher-verification-actions">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void loadVerification()
                }
              >
                Refresh status
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void handleSignOut()
                }
              >
                Sign out
              </button>
            </div>
          </div>
        )}

        {(state === "missing" ||
          state === "rejected") && (
          <div>
            <span className="teacher-verification-eyebrow">
              TEACHER VERIFICATION
            </span>

            <h1>
              {state === "rejected"
                ? "Replace your proof document"
                : "Finish your teacher registration"}
            </h1>

            {state === "rejected" ? (
              <div className="teacher-verification-rejection">
                <strong>
                  Application rejected
                </strong>
                <p>
                  {application?.rejectionReason ||
                    "The administrator requested a replacement document."}
                </p>
              </div>
            ) : (
              <p className="teacher-verification-intro">
                Your teacher profile exists, but no verification application has been submitted yet. Upload your proof to continue.
              </p>
            )}

            <form
              className="teacher-verification-form"
              onSubmit={handleProofSubmit}
            >
              <label>
                Document type
                <select
                  value={documentType}
                  disabled={busy}
                  onChange={(event) =>
                    setDocumentType(
                      event.target.value as TeacherDocumentType
                    )
                  }
                >
                  {TEACHER_DOCUMENT_TYPES.map(
                    (type) => (
                      <option
                        key={type}
                        value={type}
                      >
                        {type}
                      </option>
                    )
                  )}
                </select>
              </label>

              <label>
                Choose document
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                  disabled={busy}
                  onChange={(event) => {
                    setProofFile(
                      event.target.files?.[0] ??
                        null
                    );
                    setError("");
                  }}
                />
              </label>

              <p className="teacher-verification-help">
                Upload a document showing your name, school and teaching role. JPG, JPEG, PNG or PDF only, up to 5 MB.
              </p>

              <button
                type="button"
                className="teacher-verification-privacy-link"
                onClick={() =>
                  setPrivacyOpen(true)
                }
              >
                Document privacy
              </button>

              {proofFile && (
                <div className="teacher-verification-file">
                  <strong>{proofFile.name}</strong>
                  <span>
                    {(proofFile.size / 1024 / 1024).toFixed(2)} MB / {(TEACHER_PROOF_MAX_BYTES / 1024 / 1024).toFixed(0)} MB max
                  </span>
                </div>
              )}

              {error && (
                <div
                  className="teacher-verification-error"
                  role="alert"
                >
                  {error}
                </div>
              )}

              <div className="teacher-verification-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={busy}
                >
                  {busy
                    ? "Submitting document..."
                    : state === "rejected"
                      ? "Submit replacement"
                      : "Submit registration"}
                </button>

                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void handleSignOut()
                  }
                >
                  Sign out
                </button>
              </div>
            </form>
          </div>
        )}

        {state === "error" && (
          <div className="teacher-verification-centered">
            <span className="teacher-verification-eyebrow">
              TEACHER VERIFICATION
            </span>
            <h1>Unable to check your application</h1>
            <p>{error}</p>
            <div className="teacher-verification-actions">
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void loadVerification()
                }
              >
                Try again
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void handleSignOut()
                }
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </main>

      {privacyOpen && (
        <div
          className="teacher-verification-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target ===
              event.currentTarget
            ) {
              setPrivacyOpen(false);
            }
          }}
        >
          <section
            className="teacher-verification-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="teacher-proof-privacy-title"
          >
            <h2 id="teacher-proof-privacy-title">
              Document privacy
            </h2>
            <p>
              Your proof document is uploaded to Mathalino's protected Cloudinary storage for authorized administrator review. Upload only your own proof and avoid unrelated personal details when possible.
            </p>
            <p>
              Contact the Mathalino administrator if you need to request deletion of a submitted document.
            </p>
            <button
              type="button"
              className="primary"
              onClick={() =>
                setPrivacyOpen(false)
              }
            >
              Close
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export default TeacherVerificationPage;
