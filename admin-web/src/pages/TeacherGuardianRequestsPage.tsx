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
  arrayUnion,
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

  invitationCode: string;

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
  if (
    !value
  ) {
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
  if (
    !status
  ) {
    return "—";
  }

  return (
    status
      .charAt(
        0
      )
      .toUpperCase() +
    status
      .slice(
        1
      )
      .toLowerCase()
  );
}

function normalizeStatus(
  value: unknown
): string {
  return String(
    value ??
      ""
  )
    .trim()
    .toLowerCase();
}

function validExpiration(
  value: unknown
): boolean {
  if (
    !value ||
    typeof value !==
      "object"
  ) {
    return false;
  }

  const timestamp =
    value as {
      toMillis?: () =>
        number;
    };

  if (
    typeof timestamp.toMillis !==
    "function"
  ) {
    return false;
  }

  return (
    timestamp.toMillis() >
    Date.now()
  );
}

function permissionDenied(
  error: unknown
): boolean {
  if (
    !error ||
    typeof error !==
      "object"
  ) {
    return false;
  }

  const code =
    String(
      (
        error as {
          code?: unknown;
        }
      ).code ??
        ""
    );

  return (
    code ===
      "permission-denied" ||
    code ===
      "firestore/permission-denied"
  );
}

function approvalErrorMessage(
  error: unknown
): string {
  if (
    permissionDenied(
      error
    )
  ) {
    return "Approval was blocked by Firebase permissions. No guardian access was granted.";
  }

  if (
    error instanceof
    Error &&
    error.message.trim()
  ) {
    return error.message;
  }

  return "Unable to approve this guardian request. No guardian access was granted.";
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
    useState(
      true
    );

  const [
    error,
    setError,
  ] =
    useState(
      ""
    );

  const [
    processingId,
    setProcessingId,
  ] =
    useState(
      ""
    );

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
           * Load only learners owned by
           * the signed-in teacher.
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

          learnersSnapshot.docs.forEach(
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
                        String(
                          data.learnerId ??
                            ""
                        );

                      return {
                        id:
                          requestDocument.id,

                        guardianId:
                          String(
                            data.guardianId ??
                              ""
                          ),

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

                        invitationCode:
                          String(
                            data.invitationCode ??
                              ""
                          ),

                        relationship:
                          String(
                            data.relationship ??
                              "—"
                          ),

                        status:
                          String(
                            data.status ??
                              "pending"
                          ),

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
                    "Unable to load guardian requests."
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
              "Unable to load guardian requests."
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
   * FILTERS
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
            normalizeStatus(
              request.status
            ) ===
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
            normalizeStatus(
              request.status
            ) ===
            "pending"
        ).length,
      [
        requests,
      ]
    );

  /*
   * =========================
   * APPROVE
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
        !request.guardianId ||
        !request.learnerId ||
        !request.invitationCode
      ) {
        setError(
          "This guardian request is missing required information and cannot be approved."
        );

        return;
      }

      /*
       * Android / shared-data convention:
       *
       * requestId =
       * invitationCode_guardianId
       */
      const expectedRequestId =
        `${request.invitationCode}_${request.guardianId}`;

      if (
        request.id !==
        expectedRequestId
      ) {
        setError(
          "This guardian request has an invalid request ID and cannot be approved."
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

        const learnerReference =
          doc(
            db,
            "learners",
            request.learnerId
          );

        const invitationReference =
          doc(
            db,
            "invitations",
            request.invitationCode
          );

        /*
         * Shared guardian-link convention:
         *
         * guardianId_learnerId
         */
        const linkId =
          `${request.guardianId}_${request.learnerId}`;

        const linkReference =
          doc(
            db,
            "guardianLinks",
            linkId
          );

        await runTransaction(
          db,
          async (
            transaction
          ) => {
            if (
              auth.currentUser?.uid !==
              teacher.uid
            ) {
              throw new Error(
                "Teacher account changed. Reopen this page."
              );
            }

            /*
             * =========================
             * READ CURRENT RECORDS
             * =========================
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

            const currentGuardianId =
              String(
                requestData.guardianId ??
                  ""
              );

            const currentLearnerId =
              String(
                requestData.learnerId ??
                  ""
              );

            const currentTeacherId =
              String(
                requestData.teacherId ??
                  ""
              );

            const currentInvitationCode =
              String(
                requestData.invitationCode ??
                  ""
              );

            /*
             * Re-check the actual request.
             * Never trust only the values
             * rendered on the old screen.
             */

            if (
              currentTeacherId !==
              teacher.uid
            ) {
              throw new Error(
                "You are not allowed to approve this request."
              );
            }

            if (
              currentGuardianId !==
                request.guardianId ||
              currentLearnerId !==
                request.learnerId ||
              currentInvitationCode !==
                request.invitationCode
            ) {
              throw new Error(
                "Guardian request details changed. Refresh this page."
              );
            }

            const currentExpectedRequestId =
              `${currentInvitationCode}_${currentGuardianId}`;

            if (
              requestSnapshot.id !==
              currentExpectedRequestId
            ) {
              throw new Error(
                "Guardian request identity does not match the invitation."
              );
            }

            if (
              normalizeStatus(
                requestData.status
              ) !==
              "pending"
            ) {
              throw new Error(
                "This guardian request has already been reviewed."
              );
            }

            /*
             * Request values are now trusted
             * enough to address the related
             * records.
             */

            const learnerSnapshot =
              await transaction.get(
                learnerReference
              );

            const invitationSnapshot =
              await transaction.get(
                invitationReference
              );

            const linkSnapshot =
              await transaction.get(
                linkReference
              );

            /*
             * =========================
             * LEARNER OWNERSHIP
             * =========================
             */

            if (
              !learnerSnapshot.exists()
            ) {
              throw new Error(
                "The learner linked to this request no longer exists."
              );
            }

            const learnerData =
              learnerSnapshot.data();

            if (
              String(
                learnerData.teacherId ??
                  ""
              ) !==
              teacher.uid
            ) {
              throw new Error(
                "You may approve guardian access only for a learner you own."
              );
            }

            /*
             * =========================
             * INVITATION
             * =========================
             */

            if (
              !invitationSnapshot.exists()
            ) {
              throw new Error(
                "The invitation for this guardian request no longer exists."
              );
            }

            const invitationData =
              invitationSnapshot.data();

            if (
              String(
                invitationData.code ??
                  ""
              ) !==
              currentInvitationCode
            ) {
              throw new Error(
                "Invitation code does not match this guardian request."
              );
            }

            if (
              String(
                invitationData.teacherId ??
                  ""
              ) !==
              teacher.uid
            ) {
              throw new Error(
                "This invitation does not belong to your teacher account."
              );
            }

            if (
              String(
                invitationData.learnerId ??
                  ""
              ) !==
              currentLearnerId
            ) {
              throw new Error(
                "This invitation belongs to a different learner."
              );
            }

            if (
              normalizeStatus(
                invitationData.status
              ) !==
              "active"
            ) {
              throw new Error(
                "This invitation is no longer active."
              );
            }

            if (
              !validExpiration(
                invitationData.expiresAt
              )
            ) {
              throw new Error(
                "This guardian invitation has expired."
              );
            }

            /*
             * =========================
             * EXISTING LINK SAFETY
             * =========================
             *
             * If the document already exists,
             * NEVER change these identities:
             *
             * teacherId
             * guardianId
             * learnerId
             */

            if (
              linkSnapshot.exists()
            ) {
              const linkData =
                linkSnapshot.data();

              if (
                String(
                  linkData.teacherId ??
                    ""
                ) !==
                  teacher.uid ||
                String(
                  linkData.guardianId ??
                    ""
                ) !==
                  currentGuardianId ||
                String(
                  linkData.learnerId ??
                    ""
                ) !==
                  currentLearnerId
              ) {
                throw new Error(
                  "An existing guardian link does not match this request."
                );
              }

              /*
               * Existing identity fields
               * are deliberately untouched.
               */

              transaction.update(
                linkReference,
                {
                  requestId:
                    requestSnapshot.id,

                  status:
                    "active",

                  updatedAt:
                    serverTimestamp(),
                }
              );
            } else {
              transaction.set(
                linkReference,
                {
                  guardianId:
                    currentGuardianId,

                  learnerId:
                    currentLearnerId,

                  teacherId:
                    teacher.uid,

                  requestId:
                    requestSnapshot.id,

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
             * =========================
             * LEARNER GUARDIAN REFERENCE
             * =========================
             *
             * Preserve the existing learner
             * guardian-reference behavior.
             */

            transaction.update(
              learnerReference,
              {
                guardianIds:
                  arrayUnion(
                    currentGuardianId
                  ),

                updatedAt:
                  serverTimestamp(),
              }
            );

            /*
             * =========================
             * CONSUME INVITATION
             * =========================
             *
             * Approval makes this invitation
             * unusable for another request.
             */

            transaction.update(
              invitationReference,
              {
                status:
                  "used",

                updatedAt:
                  serverTimestamp(),
              }
            );

            /*
             * =========================
             * APPROVE REQUEST
             * =========================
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
          "Unable to approve guardian request:",
          approveError
        );

        /*
         * Never display a successful state
         * when any part of the transaction
         * fails.
         */
        setError(
          approvalErrorMessage(
            approveError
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
   * REJECT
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
          "Unable to reject guardian request:",
          rejectError
        );

        if (
          permissionDenied(
            rejectError
          )
        ) {
          setError(
            "Rejection was blocked by Firebase permissions."
          );
        } else {
          setError(
            "Unable to reject this guardian request."
          );
        }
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
            Review guardian requests associated with your learners.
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
              Approve or reject guardian access to your learners.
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
                            className={`teacher-request-status ${normalizeStatus(
                              request.status
                            )}`}
                          >
                            {formatStatus(
                              request.status
                            )}
                          </span>

                        </td>

                        <td>

                          {normalizeStatus(
                            request.status
                          ) ===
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
                                Reject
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