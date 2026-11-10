import {
  useEffect,
} from "react";

import {
  onAuthStateChanged,
} from "firebase/auth";

import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import {
  synchronizeCompletedSession,
} from "../services/resultSynchronization";

const RETRY_DELAY_MS =
  15_000;

function validResult(
  assignmentId:
    unknown,
  score:
    unknown,
  total:
    unknown
): assignmentId is string {
  if (
    typeof assignmentId !==
      "string" ||
    !assignmentId.trim()
  ) {
    return false;
  }

  const scoreNumber =
    Number(
      score
    );

  const totalNumber =
    Number(
      total
    );

  return (
    Number.isInteger(
      scoreNumber
    ) &&
    Number.isInteger(
      totalNumber
    ) &&
    totalNumber >
      0 &&
    scoreNumber >=
      0 &&
    scoreNumber <=
      totalNumber
  );
}

/*
 * =========================
 * CLEAR STALE LEARNER SESSION
 * =========================
 *
 * A completed session must no longer
 * remain as learner.activeSessionId.
 *
 * This also repairs old records where
 * resultSynced is already true but the
 * learner still points to the session.
 */
async function clearCompletedLearnerSession(
  sessionId: string,
  learnerId: string,
  teacherId: string
): Promise<void> {
  if (
    !sessionId ||
    !learnerId ||
    !teacherId
  ) {
    return;
  }

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      const sessionReference =
        doc(
          db,
          "liveSessions",
          sessionId
        );

      const learnerReference =
        doc(
          db,
          "learners",
          learnerId
        );

      const [
        sessionSnapshot,
        learnerSnapshot,
      ] =
        await Promise.all([
          transaction.get(
            sessionReference
          ),

          transaction.get(
            learnerReference
          ),
        ]);

      if (
        !sessionSnapshot.exists() ||
        !learnerSnapshot.exists()
      ) {
        return;
      }

      const sessionData =
        sessionSnapshot.data();

      const learnerData =
        learnerSnapshot.data();

      /*
       * Safety:
       * only the owning teacher may
       * repair the learner.
       */
      if (
        sessionData.teacherId !==
          teacherId ||
        learnerData.teacherId !==
          teacherId
      ) {
        return;
      }

      /*
       * Never clear a truly active
       * learning session.
       */
      if (
        sessionData.status ===
        "active"
      ) {
        return;
      }

      /*
       * Only clear if this learner is
       * still pointing to this exact
       * completed session.
       *
       * This prevents an old session
       * from clearing a newer session.
       */
      if (
        learnerData.activeSessionId !==
        sessionId
      ) {
        return;
      }

      transaction.update(
        learnerReference,
        {
          activeSessionId:
            null,

          updatedAt:
            serverTimestamp(),
        }
      );
    }
  );
}

export function useResultSynchronization() {
  useEffect(
    () => {
      let unsubscribeSessions:
        | (() => void)
        | undefined;

      let retryTimer:
        | number
        | undefined;

      let generation =
        0;

      let currentTeacherId:
        | string
        | null =
        null;

      const syncing =
        new Set<string>();

      const cleaning =
        new Set<string>();

      const clearRetry =
        () => {
          if (
            retryTimer !==
            undefined
          ) {
            window.clearTimeout(
              retryTimer
            );

            retryTimer =
              undefined;
          }
        };

      const stopListener =
        () => {
          if (
            unsubscribeSessions
          ) {
            unsubscribeSessions();

            unsubscribeSessions =
              undefined;
          }
        };

      const scheduleRetry =
        (
          token: number
        ) => {
          clearRetry();

          retryTimer =
            window.setTimeout(
              () => {
                if (
                  token !==
                    generation ||
                  !currentTeacherId
                ) {
                  return;
                }

                startListener(
                  currentTeacherId,
                  token
                );
              },
              RETRY_DELAY_MS
            );
        };

      const repairCompletedSession =
        (
          sessionId: string,
          learnerId: unknown,
          teacherId: string,
          token: number
        ) => {
          if (
            typeof learnerId !==
              "string" ||
            !learnerId.trim()
          ) {
            return;
          }

          if (
            cleaning.has(
              sessionId
            )
          ) {
            return;
          }

          cleaning.add(
            sessionId
          );

          void clearCompletedLearnerSession(
            sessionId,
            learnerId,
            teacherId
          )
            .then(
              () => {
                if (
                  token !==
                    generation
                ) {
                  return;
                }

                cleaning.delete(
                  sessionId
                );
              }
            )
            .catch(
              (
                cleanupError
              ) => {
                if (
                  token !==
                    generation
                ) {
                  return;
                }

                console.error(
                  `Mathalino session cleanup failed for ${sessionId}:`,
                  cleanupError
                );

                cleaning.delete(
                  sessionId
                );

                scheduleRetry(
                  token
                );
              }
            );
        };

      const startListener = (
        teacherId: string,
        token: number
      ) => {
        stopListener();

        const sessionsQuery =
          query(
            collection(
              db,
              "liveSessions"
            ),

            where(
              "teacherId",
              "==",
              teacherId
            )
          );

        unsubscribeSessions =
          onSnapshot(
            sessionsQuery,

            (
              snapshot
            ) => {
              if (
                token !==
                  generation ||
                currentTeacherId !==
                  teacherId
              ) {
                return;
              }

              /*
               * =========================
               * REPAIR COMPLETED SESSIONS
               * =========================
               *
               * Run this for ALL completed
               * sessions, including sessions
               * whose results were already
               * synchronized.
               */
              snapshot.docs
                .filter(
                  (
                    sessionDocument
                  ) =>
                    sessionDocument.data()
                      .status ===
                    "completed"
                )
                .forEach(
                  (
                    sessionDocument
                  ) => {
                    const data =
                      sessionDocument.data();

                    repairCompletedSession(
                      sessionDocument.id,
                      data.learnerId,
                      teacherId,
                      token
                    );
                  }
                );

              /*
               * =========================
               * RESULT SYNCHRONIZATION
               * =========================
               */
              snapshot.docs
                .filter(
                  (
                    sessionDocument
                  ) => {
                    const data =
                      sessionDocument.data();

                    return (
                      data.status ===
                        "completed" &&
                      data.resultSynced !==
                        true
                    );
                  }
                )
                .forEach(
                  (
                    sessionDocument
                  ) => {
                    if (
                      syncing.has(
                        sessionDocument.id
                      )
                    ) {
                      return;
                    }

                    const data =
                      sessionDocument.data();

                    const assignmentId =
                      data.assignmentId;

                    const score =
                      data.score;

                    const total =
                      data.totalQuestions;

                    const learnerId =
                      data.learnerId;

                    /*
                     * Same recovery gate
                     * as Android.
                     */
                    if (
                      !validResult(
                        assignmentId,
                        score,
                        total
                      )
                    ) {
                      console.error(
                        `Mathalino result sync: completed session ${sessionDocument.id} has incomplete result data. Results were not saved.`
                      );

                      return;
                    }

                    syncing.add(
                      sessionDocument.id
                    );

                    console.info(
                      "Mathalino: Saving learner results..."
                    );

                    void synchronizeCompletedSession(
                      sessionDocument.id,
                      assignmentId,
                      Number(
                        score
                      ),
                      Number(
                        total
                      ),
                      teacherId
                    )
                      .then(
                        async () => {
                          if (
                            token !==
                              generation ||
                            currentTeacherId !==
                              teacherId
                          ) {
                            return;
                          }

                          /*
                           * Make sure the learner
                           * is released immediately
                           * after result sync.
                           */
                          if (
                            typeof learnerId ===
                              "string" &&
                            learnerId
                          ) {
                            await clearCompletedLearnerSession(
                              sessionDocument.id,
                              learnerId,
                              teacherId
                            );
                          }

                          syncing.delete(
                            sessionDocument.id
                          );

                          console.info(
                            "Mathalino: Learner results saved. Learner and board released."
                          );
                        }
                      )
                      .catch(
                        (
                          syncError
                        ) => {
                          if (
                            token !==
                              generation
                          ) {
                            return;
                          }

                          console.error(
                            `Mathalino result sync failed for session ${sessionDocument.id}:`,
                            syncError
                          );

                          syncing.delete(
                            sessionDocument.id
                          );

                          console.warn(
                            "Mathalino: Results pending. Retrying in 15 seconds."
                          );

                          scheduleRetry(
                            token
                          );
                        }
                      );
                  }
                );
            },

            (
              listenerError
            ) => {
              if (
                token !==
                  generation
              ) {
                return;
              }

              console.error(
                "Mathalino: Could not read completed sessions:",
                listenerError
              );

              scheduleRetry(
                token
              );
            }
          );
      };

      const unsubscribeAuth =
        onAuthStateChanged(
          auth,
          (
            user
          ) => {
            generation +=
              1;

            const token =
              generation;

            clearRetry();

            stopListener();

            syncing.clear();

            cleaning.clear();

            currentTeacherId =
              user?.uid ??
              null;

            if (
              !user
            ) {
              return;
            }

            startListener(
              user.uid,
              token
            );
          }
        );

      return () => {
        generation +=
          1;

        currentTeacherId =
          null;

        clearRetry();

        stopListener();

        syncing.clear();

        cleaning.clear();

        unsubscribeAuth();
      };
    },
    []
  );
}