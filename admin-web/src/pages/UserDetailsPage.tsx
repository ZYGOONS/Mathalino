import {
  useEffect,
  useState,
} from "react";

import {
  useNavigate,
  useParams,
} from "react-router";

import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import {
  getTeacherApplication,
  type TeacherApplication,
} from "../services/teacherVerification";

import "./UserDetailsPage.css";

interface UserDetails {
  id: string;
  name: string;
  role: string;
  emailOrUsername: string;
  school: string;
  status: string;
  title: string;
  teacherId: string;
  createdAt: unknown;
  lastLogin: unknown;
}

function getDisplayName(
  data: DocumentData
): string {
  if (data.fullName) {
    return data.fullName;
  }

  if (data.displayName) {
    return data.displayName;
  }

  const name = [
    data.firstName,
    data.middleInitial,
    data.lastName,
    data.suffix,
  ]
    .filter(Boolean)
    .join(" ");

  return name || "Unnamed User";
}

function formatRole(
  role: string
): string {
  if (!role) {
    return "—";
  }

  return (
    role.charAt(0).toUpperCase() +
    role.slice(1).toLowerCase()
  );
}

function formatTimestamp(
  value: unknown
): string {
  if (!value) {
    return "—";
  }

  if (typeof value === "string") {
    return value;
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
          day: "2-digit",
        }
      );
  }

  return "—";
}

function UserDetailsPage() {
  const navigate =
    useNavigate();

  const { userId } =
    useParams();

  const [user, setUser] =
    useState<UserDetails | null>(
      null
    );

  const [application, setApplication] =
    useState<TeacherApplication | null>(
      null
    );

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [processingApproval, setProcessingApproval] =
    useState(false);

  const [approvalMessage, setApprovalMessage] =
    useState("");

  const [rejectionReason, setRejectionReason] =
    useState("");

  const loadUserDetails =
    async () => {
      if (!userId) {
        setError(
          "User ID was not provided."
        );
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");

        const userReference =
          doc(
            db,
            "users",
            userId
          );

        const userSnapshot =
          await getDoc(
            userReference
          );

        if (userSnapshot.exists()) {
          const data =
            userSnapshot.data();

          const role =
            String(
              data.role ??
                "user"
            )
              .trim()
              .toLowerCase();

          setUser({
            id:
              userSnapshot.id,
            name:
              getDisplayName(data),
            role,
            emailOrUsername:
              data.email ??
              data.username ??
              "",
            school:
              data.school ??
              "",
            status:
              data.status ??
              data.accountStatus ??
              "",
            title:
              data.title ??
              "",
            teacherId:
              data.teacherId ??
              "",
            createdAt:
              data.createdAt,
            lastLogin:
              data.lastLogin,
          });

          if (role === "teacher") {
            const teacherApplication =
              await getTeacherApplication(
                userSnapshot.id
              );

            setApplication(
              teacherApplication
            );

            setRejectionReason(
              teacherApplication?.rejectionReason ??
                ""
            );
          } else {
            setApplication(null);
            setRejectionReason("");
          }

          return;
        }

        const learnerReference =
          doc(
            db,
            "learners",
            userId
          );

        const learnerSnapshot =
          await getDoc(
            learnerReference
          );

        if (learnerSnapshot.exists()) {
          const data =
            learnerSnapshot.data();

          setUser({
            id:
              learnerSnapshot.id,
            name:
              getDisplayName(data),
            role:
              "learner",
            emailOrUsername:
              data.email ??
              data.username ??
              "",
            school:
              data.school ??
              "",
            status:
              data.status ??
              data.accountStatus ??
              "",
            title:
              "",
            teacherId:
              data.teacherId ??
              "",
            createdAt:
              data.createdAt,
            lastLogin:
              data.lastLogin,
          });

          setApplication(null);
          setRejectionReason("");
          return;
        }

        setError(
          "User account could not be found."
        );
      } catch (loadError) {
        console.error(
          "Error loading user details:",
          loadError
        );

        setError(
          "Unable to load the user account."
        );
      } finally {
        setLoading(false);
      }
    };

  useEffect(() => {
    void loadUserDetails();
  }, [userId]);

  const handleApproval =
    async (
      nextStatus:
        | "approved"
        | "rejected"
    ) => {
      if (
        !user ||
        user.role !== "teacher" ||
        !application ||
        !auth.currentUser
      ) {
        return;
      }

      const reviewerId =
        auth.currentUser.uid;

      const reason =
        rejectionReason.trim();

      if (
        nextStatus === "rejected" &&
        !reason
      ) {
        setApprovalMessage(
          "Enter a rejection reason before rejecting the application."
        );
        return;
      }

      try {
        setProcessingApproval(true);
        setApprovalMessage("");
        setError("");

        const applicationReference =
          doc(
            db,
            "teacherApplications",
            user.id
          );

        await runTransaction(
          db,
          async (transaction) => {
            const latest =
              await transaction.get(
                applicationReference
              );

            if (!latest.exists()) {
              throw new Error(
                "APPLICATION_NOT_FOUND"
              );
            }

            const latestData =
              latest.data();

            const latestStatus =
              String(
                latestData.status ??
                  ""
              )
                .trim()
                .toLowerCase();

            const latestSubmissionNumber =
              Number(
                latestData.submissionNumber ??
                  0
              );

            if (
              latestStatus !== "pending" ||
              latestSubmissionNumber !==
                application.submissionNumber
            ) {
              throw new Error(
                "STALE_APPLICATION"
              );
            }

            transaction.update(
              applicationReference,
              {
                status:
                  nextStatus,
                reviewedAt:
                  serverTimestamp(),
                reviewedBy:
                  reviewerId,
                rejectionReason:
                  nextStatus === "rejected"
                    ? reason
                    : "",
              }
            );
          }
        );

        setApprovalMessage(
          nextStatus === "approved"
            ? "Teacher application approved."
            : "Teacher application rejected."
        );

        await loadUserDetails();
      } catch (approvalError) {
        console.error(
          "Unable to update teacher application:",
          approvalError
        );

        const message =
          approvalError instanceof Error
            ? approvalError.message
            : "";

        if (
          message ===
          "STALE_APPLICATION"
        ) {
          setApprovalMessage(
            "This application changed while you were reviewing it. The latest submission has been reloaded."
          );
          await loadUserDetails();
        } else {
          setApprovalMessage(
            "Unable to update teacher application."
          );
        }
      } finally {
        setProcessingApproval(false);
      }
    };

  if (loading) {
    return (
      <div className="details-page">
        <div className="details-shell">
          <div className="details-card">
            <div className="details-message">
              Loading user details...
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="details-page">
        <div className="details-shell">
          <div className="details-card">
            <button
              type="button"
              className="details-back"
              onClick={() =>
                navigate("/users")
              }
            >
              ← Back to user accounts
            </button>

            <div className="details-error">
              {error ||
                "User account could not be found."}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const applicationStatus =
    application?.status ||
    "not submitted";

  return (
    <div className="details-page">
      <div className="details-shell">
        <div className="details-card">
          <button
            type="button"
            className="details-back"
            onClick={() =>
              navigate("/users")
            }
          >
            ← Back to user accounts
          </button>

          <div className="details-heading">
            <span className="details-eyebrow">
              ACCOUNT DETAILS
            </span>
            <h1>{user.name}</h1>
          </div>

          {user.role === "teacher" && (
            <section className="details-approval">
              <div className="details-approval-summary">
                <span className="details-label">
                  TEACHER APPLICATION
                </span>
                <strong>
                  {application
                    ? formatRole(
                        application.status
                      )
                    : "No application"}
                </strong>

                {application && (
                  <div className="details-application-meta">
                    <span>
                      Submission #{application.submissionNumber}
                    </span>
                    <span>
                      {application.documentType ||
                        "Document type unavailable"}
                    </span>
                    <span>
                      Public ID: {application.publicId || "—"}
                    </span>
                    <span>
                      Asset ID: {application.assetId || "—"}
                    </span>
                  </div>
                )}

                {application?.status ===
                  "rejected" &&
                  application.rejectionReason && (
                    <p className="details-rejection-reason">
                      Previous reason: {application.rejectionReason}
                    </p>
                  )}

                {approvalMessage && (
                  <p className="details-success">
                    {approvalMessage}
                  </p>
                )}
              </div>

              {application?.status ===
                "pending" && (
                <div className="details-approval-review">
                  <p className="details-review-note">
                    Review the protected proof asset in Cloudinary Console using the Public ID or Asset ID above before deciding.
                  </p>

                  <label className="details-rejection-field">
                    Rejection reason
                    <textarea
                      value={rejectionReason}
                      disabled={processingApproval}
                      placeholder="Required only when rejecting"
                      onChange={(event) =>
                        setRejectionReason(
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <div className="details-approval-actions">
                    <button
                      type="button"
                      disabled={processingApproval}
                      onClick={() =>
                        void handleApproval(
                          "approved"
                        )
                      }
                    >
                      Approve
                    </button>

                    <button
                      type="button"
                      className="reject"
                      disabled={processingApproval}
                      onClick={() =>
                        void handleApproval(
                          "rejected"
                        )
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="details-grid">
            <div className="details-field">
              <span className="details-label">
                ROLE
              </span>
              <span className="details-value">
                {formatRole(user.role)}
              </span>
            </div>

            {user.emailOrUsername && (
              <div className="details-field">
                <span className="details-label">
                  EMAIL OR USERNAME
                </span>
                <span className="details-value">
                  {user.emailOrUsername}
                </span>
              </div>
            )}

            {user.role === "teacher" && (
              <div className="details-field">
                <span className="details-label">
                  APPLICATION STATUS
                </span>
                <span className="details-value">
                  {applicationStatus ===
                  "not submitted"
                    ? "No application"
                    : formatRole(
                        applicationStatus
                      )}
                </span>
              </div>
            )}

            {user.status && (
              <div className="details-field">
                <span className="details-label">
                  ACCOUNT STATUS
                </span>
                <span className="details-value">
                  {formatRole(user.status)}
                </span>
              </div>
            )}

            {user.school && (
              <div className="details-field">
                <span className="details-label">
                  SCHOOL
                </span>
                <span className="details-value">
                  {user.school}
                </span>
              </div>
            )}

            {user.title && (
              <div className="details-field">
                <span className="details-label">
                  TITLE
                </span>
                <span className="details-value">
                  {user.title}
                </span>
              </div>
            )}

            {user.teacherId && (
              <div className="details-field">
                <span className="details-label">
                  TEACHER ID
                </span>
                <span className="details-value">
                  {user.teacherId}
                </span>
              </div>
            )}

            {Boolean(user.createdAt) && (
              <div className="details-field">
                <span className="details-label">
                  DATE CREATED
                </span>
                <span className="details-value">
                  {formatTimestamp(
                    user.createdAt
                  )}
                </span>
              </div>
            )}

            {Boolean(user.lastLogin) && (
              <div className="details-field">
                <span className="details-label">
                  LAST LOGIN
                </span>
                <span className="details-value">
                  {formatTimestamp(
                    user.lastLogin
                  )}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default UserDetailsPage;
