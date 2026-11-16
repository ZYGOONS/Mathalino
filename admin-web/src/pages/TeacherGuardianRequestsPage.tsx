import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
} from "react-router";

import {
  onAuthStateChanged,
  type User,
} from "firebase/auth";

import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type DocumentData,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import "./TeacherGuardianRequestsPage.css";

type RequestStatus =
  | "all"
  | "pending"
  | "approved"
  | "rejected";

interface GuardianRequestRow {
  id: string;

  guardianId: string;
  guardianLabel: string;

  learnerId: string;
  learnerName: string;

  relationship: string;
  status: string;

  requestedAt: string;
}

function getDisplayName(
  data: DocumentData
): string {
  if (
    typeof data.fullName ===
      "string" &&
    data.fullName.trim()
  ) {
    return data.fullName;
  }

  if (
    typeof data.displayName ===
      "string" &&
    data.displayName.trim()
  ) {
    return data.displayName;
  }

  const name = [
    data.firstName,
    data.middleInitial,
    data.lastName,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    name ||
    "Unnamed Learner"
  );
}

function getGuardianLabel(
  data: DocumentData
): string {
  if (
    typeof data.guardianName ===
      "string" &&
    data.guardianName.trim()
  ) {
    return data.guardianName;
  }

  if (
    typeof data.guardianEmail ===
      "string" &&
    data.guardianEmail.trim()
  ) {
    return data.guardianEmail;
  }

  if (
    typeof data.guardianId ===
      "string" &&
    data.guardianId.trim()
  ) {
    return data.guardianId;
  }

  return "Guardian";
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
          year:
            "numeric",

          month:
            "short",

          day:
            "numeric",
        }
      );
  }

  return "—";
}

function formatStatus(
  status: string
): string {
  if (!status) {
    return "—";
  }

  return (
    status
      .charAt(0)
      .toUpperCase() +
    status
      .slice(1)
      .toLowerCase()
  );
}

function getGuardianRequestErrorMessage(
  error: unknown,
  fallback: string
): string {
  if (
    error &&
    typeof error ===
      "object" &&
    "code" in error
  ) {
    const code =
      String(
        (
          error as {
            code?: unknown;
          }
        ).code ??
          ""
      );

    if (
      code ===
        "permission-denied" ||
      code ===
        "firestore/permission-denied"
    ) {
      return "Permission denied. This guardian request may no longer belong to your account, or its link details may not match.";
    }

    if (
      code ===
        "unavailable" ||
      code ===
        "firestore/unavailable"
    ) {
      return "Firebase is temporarily unavailable. Check your connection and try again.";
    }
  }

  if (
    error instanceof
      Error &&
    error.message
  ) {
    return error.message;
  }

  return fallback;
}

function TeacherGuardianRequestsPage() {
  const navigate =
    useNavigate();

  const [
    requests,
    setRequests,
  ] =
    useState<
      GuardianRequestRow[]
    >([]);

  const [
    activeStatus,
    setActiveStatus,
  ] =
    useState<RequestStatus>(
      "pending"
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    processingId,
    setProcessingId,
  ] =
    useState("");

  /*
   * =========================
   * LOAD REQUESTS
   * =========================
   */

  useEffect(() => {
    let active =
      true;

    let unsubscribeRequests:
      | (() => void)
      | undefined;

    const loadRequests =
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

          /*
           * Load only learners owned
           * by the current teacher.
           */
          const learnersQuery =
            query(
              collection(
                db,
                "learners"
              ),

              where(
                "teacherId",
                "==",
                user.uid
              )
            );

          const learnersSnapshot =
            await getDocs(
              learnersQuery
            );

          const learnerNames =
            new Map<
              string,
              string
            >();

          learnersSnapshot
            .docs
            .forEach(
              (
                learnerDocument
              ) => {
                learnerNames.set(
                  learnerDocument.id,

                  getDisplayName(
                    learnerDocument.data()
                  )
                );
              }
            );

          /*
           * Load only requests whose
           * teacherId belongs to the
           * signed-in teacher.
           */
          const requestsQuery =
            query(
              collection(
                db,
                "guardianRequests"
              ),

              where(
                "teacherId",
                "==",
                user.uid
              )
            );

          unsubscribeRequests =
            onSnapshot(
              requestsQuery,

              (
                snapshot
              ) => {
                if (
                  !active
                ) {
                  return;
                }

                const requestList =
                  snapshot.docs.map(
                    (
                      requestDocument
                    ): GuardianRequestRow => {
                      const data =
                        requestDocument.data();

                      const learnerId =
                        typeof data.learnerId ===
                        "string"
                          ? data.learnerId
                          : "";

                      return {
                        id:
                          requestDocument.id,

                        guardianId:
                          typeof data.guardianId ===
                          "string"
                            ? data.guardianId
                            : "",

                        guardianLabel:
                          getGuardianLabel(
                            data
                          ),

                        learnerId,

                        learnerName:
                          learnerNames.get(
                            learnerId
                          ) ??
                          learnerId ??
                          "Unknown Learner",

                        relationship:
                          typeof data.relationship ===
                          "string"
                            ? data.relationship
                            : "—",

                        status:
                          typeof data.status ===
                          "string"
                            ? data.status
                            : "pending",

                        requestedAt:
                          formatTimestamp(
                            data.requestedAt ??
                              data.createdAt
                          ),
                      };
                    }
                  );

                setRequests(
                  requestList
                );

                setLoading(
                  false
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Guardian requests listener error:",
                  snapshotError
                );

                if (
                  active
                ) {
                  setError(
                    getGuardianRequestErrorMessage(
                      snapshotError,
                      "Unable to load guardian requests."
                    )
                  );

                  setLoading(
                    false
                  );
                }
              }
            );
        } catch (
          loadError
        ) {
          console.error(
            "Unable to load guardian requests:",
            loadError
          );

          if (
            active
          ) {
            setError(
              getGuardianRequestErrorMessage(
                loadError,
                "Unable to load guardian requests."
              )
            );

            setLoading(
              false
            );
          }
        }
      };

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,

        (
          user
        ) => {
          if (
            !user
          ) {
            navigate(
              "/"
            );

            return;
          }

          void loadRequests(
            user
          );
        }
      );

    return () => {
      active =
        false;

      unsubscribeAuth();

      unsubscribeRequests?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * FILTERING
   * =========================
   */

  const filteredRequests =
    useMemo(
      () => {
        if (
          activeStatus ===
          "all"
        ) {
          return requests;
        }

        return requests.filter(
          (
            request
          ) =>
            request.status
              .trim()
              .toLowerCase() ===
            activeStatus
        );
      },
      [
        requests,
        activeStatus,
      ]
    );

  const pendingCount =
    useMemo(
      () =>
        requests.filter(
          (
            request
          ) =>
            request.status
              .trim()
              .toLowerCase() ===
            "pending"
        ).length,
      [
        requests,
      ]
    );

  /*
   * =========================
   * APPROVE REQUEST
   * =========================
   */

  const handleApprove =
    async (
      request:
        GuardianRequestRow
    ) => {
      const teacher =
        auth.currentUser;

      if (
        !teacher
      ) {
        navigate(
          "/"
        );

        return;
      }

      if (
        !request.id ||
        !request.guardianId ||
        !request.learnerId
      ) {
        setError(
          "This guardian request is missing required information."
        );

        return;
      }

      try {
        setProcessingId(
          request.id
        );

        setError(
          ""
        );

        const requestReference =
          doc(
            db,
            "guardianRequests",
            request.id
          );

        /*
         * Approval is atomic.
         *
         * The request, learner, and
         * guardian link are verified
         * before either approval write
         * is committed.
         */
        await runTransaction(
          db,

          async (
            transaction
          ) => {
            /*
             * =====================
             * READ REQUEST
             * =====================
             */

            const requestSnapshot =
              await transaction.get(
                requestReference
              );

            if (
              !requestSnapshot.exists()
            ) {
              throw new Error(
                "This guardian request no longer exists."
              );
            }

            const requestData =
              requestSnapshot.data();

            const teacherId =
              typeof requestData.teacherId ===
              "string"
                ? requestData.teacherId
                : "";

            const guardianId =
              typeof requestData.guardianId ===
              "string"
                ? requestData.guardianId
                : "";

            const learnerId =
              typeof requestData.learnerId ===
              "string"
                ? requestData.learnerId
                : "";

            const requestStatus =
              typeof requestData.status ===
              "string"
                ? requestData.status
                    .trim()
                    .toLowerCase()
                : "";

            /*
             * =====================
             * VERIFY REQUEST
             * =====================
             */

            if (
              teacherId !==
              teacher.uid
            ) {
              throw new Error(
                "You cannot approve a guardian request for another teacher."
              );
            }

            if (
              guardianId !==
              request.guardianId
            ) {
              throw new Error(
                "The guardian on this request has changed. Reload the page and review it again."
              );
            }

            if (
              learnerId !==
              request.learnerId
            ) {
              throw new Error(
                "The learner on this request has changed. Reload the page and review it again."
              );
            }

            if (
              requestStatus !==
              "pending"
            ) {
              throw new Error(
                "This guardian request has already been reviewed."
              );
            }

            if (
              !guardianId ||
              !learnerId
            ) {
              throw new Error(
                "This guardian request is missing required information."
              );
            }

            /*
             * =====================
             * VERIFY LEARNER
             * =====================
             */

            const learnerReference =
              doc(
                db,
                "learners",
                learnerId
              );

            const learnerSnapshot =
              await transaction.get(
                learnerReference
              );

            if (
              !learnerSnapshot.exists()
            ) {
              throw new Error(
                "The learner for this guardian request no longer exists."
              );
            }

            const learnerData =
              learnerSnapshot.data();

            if (
              learnerData.teacherId !==
              teacher.uid
            ) {
              throw new Error(
                "You can approve guardian access only for learners that belong to your account."
              );
            }

            /*
             * =====================
             * GUARDIAN LINK
             * =====================
             *
             * Required document ID:
             *
             * guardianId_learnerId
             */

            const linkId =
              `${guardianId}_${learnerId}`;

            const linkReference =
              doc(
                db,
                "guardianLinks",
                linkId
              );

            const linkSnapshot =
              await transaction.get(
                linkReference
              );

            /*
             * If the link already exists,
             * its identity fields must
             * remain unchanged.
             */
            if (
              linkSnapshot.exists()
            ) {
              const linkData =
                linkSnapshot.data();

              if (
                linkData.teacherId !==
                  teacher.uid ||
                linkData.guardianId !==
                  guardianId ||
                linkData.learnerId !==
                  learnerId
              ) {
                throw new Error(
                  "An existing guardian link does not match this request."
                );
              }

              /*
               * Update only mutable link
               * fields. Do not rewrite
               * teacherId, guardianId,
               * learnerId, or createdAt.
               */
              transaction.set(
                linkReference,
                {
                  requestId:
                    request.id,

                  status:
                    "active",

                  updatedAt:
                    serverTimestamp(),
                },
                {
                  merge:
                    true,
                }
              );
            } else {
              /*
               * New link.
               */
              transaction.set(
                linkReference,
                {
                  requestId:
                    request.id,

                  teacherId:
                    teacher.uid,

                  guardianId,

                  learnerId,

                  status:
                    "active",

                  createdAt:
                    serverTimestamp(),

                  updatedAt:
                    serverTimestamp(),
                }
              );
            }

            /*
             * =====================
             * APPROVE REQUEST
             * =====================
             *
             * This happens in the same
             * transaction as the link.
             *
             * Existing invitation and
             * learner data are otherwise
             * left unchanged.
             */
            transaction.update(
              requestReference,
              {
                status:
                  "approved",

                updatedAt:
                  serverTimestamp(),
              }
            );
          }
        );
      } catch (
        approveError
      ) {
        console.error(
          "Unable to approve request:",
          approveError
        );

        /*
         * No success state is set here.
         * The request will remain pending
         * in the UI when the transaction
         * fails.
         */
        setError(
          getGuardianRequestErrorMessage(
            approveError,
            "Unable to approve this guardian request."
          )
        );
      } finally {
        setProcessingId(
          ""
        );
      }
    };

  /*
   * =========================
   * REJECT REQUEST
   * =========================
   */

  const handleReject =
    async (
      request:
        GuardianRequestRow
    ) => {
      const teacher =
        auth.currentUser;

      if (
        !teacher
      ) {
        navigate(
          "/"
        );

        return;
      }

      try {
        setProcessingId(
          request.id
        );

        setError(
          ""
        );

        await updateDoc(
          doc(
            db,
            "guardianRequests",
            request.id
          ),
          {
            status:
              "rejected",

            updatedAt:
              serverTimestamp(),
          }
        );
      } catch (
        rejectError
      ) {
        console.error(
          "Unable to reject request:",
          rejectError
        );

        setError(
          getGuardianRequestErrorMessage(
            rejectError,
            "Unable to reject this guardian request."
          )
        );
      } finally {
        setProcessingId(
          ""
        );
      }
    };

  /*
   * =========================
   * UI
   * =========================
   */

  return (
    <TeacherLayout>

      <div className="teacher-requests-heading">

        <div>

          <span className="teacher-requests-eyebrow">
            GUARDIAN ACCESS
          </span>

          <h2>
            Guardian Requests
          </h2>

          <p>
            Review guardian requests
            associated with your learners.
          </p>

        </div>

        <div className="teacher-requests-total">

          <span>
            PENDING REQUESTS
          </span>

          <strong>
            {loading
              ? "—"
              : pendingCount}
          </strong>

        </div>

      </div>

      <section className="teacher-requests-card">

        <div className="teacher-requests-toolbar">

          <div>

            <h3>
              Access Requests
            </h3>

            <p>
              Approve or reject guardian
              access to your learners.
            </p>

          </div>

          <div className="teacher-request-tabs">

            {(
              [
                "pending",
                "approved",
                "rejected",
                "all",
              ] as RequestStatus[]
            ).map(
              (
                status
              ) => (
                <button
                  key={
                    status
                  }
                  type="button"
                  className={
                    activeStatus ===
                    status
                      ? "teacher-request-tab active"
                      : "teacher-request-tab"
                  }
                  onClick={() =>
                    setActiveStatus(
                      status
                    )
                  }
                >
                  {formatStatus(
                    status
                  )}
                </button>
              )
            )}

          </div>

        </div>

        {error && (
          <div
            className="teacher-requests-error"
            role="alert"
          >
            {error}
          </div>
        )}

        {loading && (
          <div className="teacher-requests-message">
            Loading guardian requests...
          </div>
        )}

        {!loading &&
          filteredRequests.length ===
            0 && (
            <div className="teacher-requests-message">

              No{" "}

              {activeStatus ===
              "all"
                ? ""
                : `${activeStatus} `}

              guardian requests found.

            </div>
          )}

        {!loading &&
          filteredRequests.length >
            0 && (
            <div className="teacher-requests-table-wrapper">

              <table className="teacher-requests-table">

                <thead>

                  <tr>

                    <th>
                      Guardian
                    </th>

                    <th>
                      Learner
                    </th>

                    <th>
                      Relationship
                    </th>

                    <th>
                      Requested
                    </th>

                    <th>
                      Status
                    </th>

                    <th>
                      Action
                    </th>

                  </tr>

                </thead>

                <tbody>

                  {filteredRequests.map(
                    (
                      request
                    ) => (
                      <tr
                        key={
                          request.id
                        }
                      >

                        <td className="teacher-request-guardian">
                          {
                            request.guardianLabel
                          }
                        </td>

                        <td>
                          {
                            request.learnerName
                          }
                        </td>

                        <td>
                          {
                            request.relationship
                          }
                        </td>

                        <td>
                          {
                            request.requestedAt
                          }
                        </td>

                        <td>

                          <span
                            className={`teacher-request-status ${request.status
                              .trim()
                              .toLowerCase()}`}
                          >
                            {formatStatus(
                              request.status
                            )}
                          </span>

                        </td>

                        <td>

                          {request.status
                            .trim()
                            .toLowerCase() ===
                          "pending" ? (
                            <div className="teacher-request-actions">

                              <button
                                type="button"
                                className="teacher-request-approve"
                                disabled={
                                  processingId ===
                                  request.id
                                }
                                onClick={() => {
                                  void handleApprove(
                                    request
                                  );
                                }}
                              >
                                {processingId ===
                                request.id
                                  ? "Processing..."
                                  : "Approve"}
                              </button>

                              <button
                                type="button"
                                className="teacher-request-reject"
                                disabled={
                                  processingId ===
                                  request.id
                                }
                                onClick={() => {
                                  void handleReject(
                                    request
                                  );
                                }}
                              >
                                {processingId ===
                                request.id
                                  ? "Processing..."
                                  : "Reject"}
                              </button>

                            </div>
                          ) : (
                            <span className="teacher-request-complete">
                              Completed
                            </span>
                          )}

                        </td>

                      </tr>
                    )
                  )}

                </tbody>

              </table>

            </div>
          )}

      </section>

    </TeacherLayout>
  );
}

export default TeacherGuardianRequestsPage;