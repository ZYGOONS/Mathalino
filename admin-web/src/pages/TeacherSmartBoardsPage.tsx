import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  useNavigate,
} from "react-router";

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

import TeacherLayout from "../components/TeacherLayout";

import {
  getBoardConnectionStatus,
  getBoardDisplayText,
  useBoardTelemetry,
} from "../hooks/useBoardTelemetry";

import {
  decodeBoardQrImage,
} from "../services/boardQr";

import "./TeacherSmartBoardsPage.css";

type BoardAction =
  | "deactivate"
  | "reactivate"
  | "unlink";

interface SmartBoard {
  id: string;

  teacherId: string;

  name: string;

  room: string;

  status: string;

  currentSessionId:
    | string
    | null;

  enabled: boolean;

  linked: boolean;
}

interface BoardActionTarget {
  board: SmartBoard;

  action: BoardAction;
}

interface LinkBoardForm {
  boardId: string;

  qrToken: string;

  name: string;

  room: string;
}

function teacherProfileName(
  data: Record<string, unknown>
): string {
  const stored =
    String(
      data.fullName ?? ""
    ).trim();

  if (stored) {
    return stored;
  }

  const middle =
    String(
      data.middleInitial ?? ""
    )
      .trim()
      .replace(/\.+$/, "");

  return [
    String(
      data.firstName ?? ""
    ).trim(),
    middle ? `${middle}.` : "",
    String(
      data.lastName ?? ""
    ).trim(),
    String(
      data.suffix ?? ""
    ).trim(),
  ]
    .filter(Boolean)
    .join(" ");
}

function isBoardBusy(
  board: SmartBoard
): boolean {
  return (
    board.status ===
      "in_session" ||
    Boolean(
      board.currentSessionId
    )
  );
}

function getBoardAvailability(
  board: SmartBoard
): string {
  if (
    !board.linked
  ) {
    return "Unlinked";
  }

  if (
    isBoardBusy(
      board
    )
  ) {
    return "In session";
  }

  if (
    !board.enabled ||
    board.status ===
      "inactive"
  ) {
    return "Deactivated";
  }

  if (
    board.status ===
    "available"
  ) {
    return "Available for a session";
  }

  return "Not available";
}

function getBoardAction(
  board: SmartBoard
): BoardAction {
  if (
    !board.enabled ||
    (
      board.status !==
        "available" &&
      !isBoardBusy(
        board
      )
    )
  ) {
    return "reactivate";
  }

  return "deactivate";
}

function getActionLabel(
  action: BoardAction
): string {
  switch (
    action
  ) {
    case "deactivate":
      return "Deactivate";

    case "reactivate":
      return "Reactivate";

    case "unlink":
      return "Unlink";
  }
}

function getActionExplanation(
  action: BoardAction
): string {
  switch (
    action
  ) {
    case "deactivate":
      return "This board will not be selectable for learning sessions or RFID card linking.";

    case "reactivate":
      return "This board will become selectable again. Reactivating does not confirm that the physical board is online.";

    case "unlink":
      return "The board will be removed from your teacher account. Another teacher may link it afterward using the board's QR code. Your learners and previous results will remain.";
  }
}

function normalizeBoardId(
  value: string
): string {
  return value
    .trim()
    .toUpperCase();
}

function normalizeQrToken(
  value: string
): string {
  return value
    .trim()
    .toUpperCase()
    .replace(
      /[^A-Z0-9]/g,
      ""
    );
}

function validQrToken(
  value: string
): boolean {
  return /^[A-F0-9]{32}$/.test(
    value
  );
}

function maskedQrToken(
  value: string
): string {
  if (
    value.length <
    4
  ) {
    return "••••••••";
  }

  return `${"•".repeat(
    12
  )}${value.slice(
    -4
  )}`;
}

function getErrorMessage(
  error: unknown
): string {
  if (
    typeof error ===
      "object" &&
    error !==
      null &&
    "code" in error
  ) {
    const firebaseError =
      error as {
        code?: string;
      };

    if (
      firebaseError.code ===
      "permission-denied"
    ) {
      return "Firebase blocked the board link. Check that this board is unlinked and that its device ownership was cleared.";
    }

    if (
      firebaseError.code ===
        "unavailable" ||
      firebaseError.code ===
        "deadline-exceeded"
    ) {
      return "Check your internet connection and try again.";
    }
  }

  if (
    error instanceof
      Error &&
    error.message
  ) {
    return error.message;
  }

  return "Could not update the board. Please try again.";
}

function QrCodeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="3"
        width="7"
        height="7"
        rx="1"
      />

      <rect
        x="14"
        y="3"
        width="7"
        height="7"
        rx="1"
      />

      <rect
        x="3"
        y="14"
        width="7"
        height="7"
        rx="1"
      />

      <path d="M14 14h3" />
      <path d="M19 14h2v2" />
      <path d="M14 18h2v3" />
      <path d="M18 18h3" />
      <path d="M21 18v3" />
      <path d="M18 21h1" />
    </svg>
  );
}

function TeacherSmartBoardsPage() {
  const navigate =
    useNavigate();

  const fileInputReference =
    useRef<HTMLInputElement>(
      null
    );

  const {
    telemetryByBoardId,
    nowMs,
    telemetryError,
  } =
    useBoardTelemetry();

  const [
    boards,
    setBoards,
  ] =
    useState<
      SmartBoard[]
    >([]);

  const [
    teacherName,
    setTeacherName,
  ] =
    useState(
      ""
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
    useState("");

  const [
    linkDialogOpen,
    setLinkDialogOpen,
  ] =
    useState(
      false
    );

  const [
    linking,
    setLinking,
  ] =
    useState(
      false
    );

  const [
    readingQr,
    setReadingQr,
  ] =
    useState(
      false
    );

  const [
    qrFileName,
    setQrFileName,
  ] =
    useState("");

  const [
    linkError,
    setLinkError,
  ] =
    useState("");

  const [
    linkForm,
    setLinkForm,
  ] =
    useState<LinkBoardForm>({
      boardId:
        "",

      qrToken:
        "",

      name:
        "",

      room:
        "",
    });

  const [
    actionTarget,
    setActionTarget,
  ] =
    useState<
      BoardActionTarget | null
    >(
      null
    );

  const [
    processingAction,
    setProcessingAction,
  ] =
    useState(
      false
    );

  useEffect(() => {
    let unsubscribeBoards:
      | (() => void)
      | undefined;

    let unsubscribeTeacher:
      | (() => void)
      | undefined;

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

          setLoading(
            true
          );

          setError(
            ""
          );

          unsubscribeTeacher?.();

          unsubscribeTeacher =
            onSnapshot(
              doc(
                db,
                "users",
                user.uid
              ),
              (snapshot) => {
                setTeacherName(
                  snapshot.exists()
                    ? teacherProfileName(
                        snapshot.data()
                      )
                    : ""
                );
              },
              () => {
                setTeacherName(
                  ""
                );
              }
            );

          const boardsQuery =
            query(
              collection(
                db,
                "boards"
              ),

              where(
                "teacherId",
                "==",
                user.uid
              )
            );

          unsubscribeBoards =
            onSnapshot(
              boardsQuery,

              (
                snapshot
              ) => {
                const boardList:
                  SmartBoard[] =
                  snapshot.docs
                    .map(
                      (
                        boardDocument
                      ) => {
                        const data =
                          boardDocument.data();

                        return {
                          id:
                            boardDocument.id,

                          teacherId:
                            String(
                              data.teacherId ??
                                ""
                            ),

                          name:
                            String(
                              data.name ??
                                ""
                            ),

                          room:
                            String(
                              data.room ??
                                ""
                            ),

                          status:
                            String(
                              data.status ??
                                "offline"
                            ),

                          currentSessionId:
                            typeof data.currentSessionId ===
                            "string"
                              ? data.currentSessionId
                              : null,

                          enabled:
                            data.enabled ??
                            true,

                          linked:
                            data.linked ??
                            true,
                        };
                      }
                    )
                    .filter(
                      (
                        board
                      ) =>
                        board.linked
                    );

                setBoards(
                  boardList
                );

                setLoading(
                  false
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load boards:",
                  snapshotError
                );

                setError(
                  "Could not load boards."
                );

                setLoading(
                  false
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeBoards?.();
      unsubscribeTeacher?.();
    };
  }, [
    navigate,
  ]);

  const sortedBoards =
    useMemo(
      () =>
        [
          ...boards,
        ].sort(
          (
            first,
            second
          ) =>
            (
              first.name ||
              first.id
            ).localeCompare(
              second.name ||
                second.id
            )
        ),
      [
        boards,
      ]
    );

  const resetLinkDialog =
    () => {
      setLinkForm({
        boardId:
          "",

        qrToken:
          "",

        name:
          "",

        room:
          "",
      });

      setQrFileName(
        ""
      );

      setLinkError(
        ""
      );

      setReadingQr(
        false
      );
    };

  const openLinkDialog =
    () => {
      resetLinkDialog();

      setLinkDialogOpen(
        true
      );
    };

  const closeLinkDialog =
    () => {
      if (
        linking ||
        readingQr
      ) {
        return;
      }

      setLinkDialogOpen(
        false
      );

      resetLinkDialog();
    };

  const handleQrImage =
    async (
      file:
        File | null
    ) => {
      if (
        !file
      ) {
        return;
      }

      try {
        setReadingQr(
          true
        );

        setLinkError(
          ""
        );

        const payload =
          await decodeBoardQrImage(
            file
          );

        const boardId =
          payload.boardId
            ? normalizeBoardId(
                payload.boardId
              )
            : "";

        const qrToken =
          normalizeQrToken(
            payload.pairingCode
          );

        if (
          !boardId
        ) {
          throw new Error(
            "The QR was read, but no Smart Board ID was found."
          );
        }

        if (
          !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
            boardId
          )
        ) {
          throw new Error(
            "The QR contains an invalid Smart Board ID."
          );
        }

        if (
          !validQrToken(
            qrToken
          )
        ) {
          throw new Error(
            "The QR contains an invalid Smart Board token."
          );
        }

        setLinkForm(
          (
            current
          ) => ({
            ...current,

            boardId,

            qrToken,

            name:
              current.name.trim()
                ? current.name
                : boardId,
          })
        );

        setQrFileName(
          file.name
        );
      } catch (
        qrError
      ) {
        console.error(
          "Could not read QR:",
          qrError
        );

        setLinkForm(
          (
            current
          ) => ({
            ...current,

            boardId:
              "",

            qrToken:
              "",
          })
        );

        setQrFileName(
          ""
        );

        setLinkError(
          qrError instanceof
          Error
            ? qrError.message
            : "Could not read the Smart Board QR."
        );
      } finally {
        setReadingQr(
          false
        );
      }
    };

  const handleLinkBoard =
    async () => {
      const user =
        auth.currentUser;

      if (
        !user
      ) {
        navigate(
          "/"
        );

        return;
      }

      const boardId =
        normalizeBoardId(
          linkForm.boardId
        );

      const qrToken =
        normalizeQrToken(
          linkForm.qrToken
        );

      const name =
        linkForm.name.trim();

      const room =
        linkForm.room.trim();

      if (
        !boardId ||
        !qrToken
      ) {
        setLinkError(
          "Upload the Smart Board QR image first."
        );

        return;
      }

      if (
        !validQrToken(
          qrToken
        )
      ) {
        setLinkError(
          "The Smart Board QR token is invalid."
        );

        return;
      }

      if (
        !name ||
        name.length >
          80 ||
        room.length >
          80
      ) {
        setLinkError(
          "Enter a board name and keep the board name and room under 80 characters."
        );

        return;
      }

      try {
        setLinking(
          true
        );

        setLinkError(
          ""
        );

        await runTransaction(
          db,

          async (
            transaction
          ) => {
            /*
             * VERIFY QR TOKEN
             */

            const tokenReference =
              doc(
                db,
                "boardQrTokens",
                qrToken
              );

            const tokenSnapshot =
              await transaction.get(
                tokenReference
              );

            if (
              !tokenSnapshot.exists()
            ) {
              throw new Error(
                "This Smart Board QR token is not registered."
              );
            }

            const tokenData =
              tokenSnapshot.data();

            if (
              tokenData.enabled !==
              true
            ) {
              throw new Error(
                "This Smart Board QR has been disabled."
              );
            }

            if (
              String(
                tokenData.boardId ??
                  ""
              ).toUpperCase() !==
              boardId
            ) {
              throw new Error(
                "This QR token does not belong to this Smart Board."
              );
            }

            /*
             * READ BOARD
             */

            const boardReference =
              doc(
                db,
                "boards",
                boardId
              );

            const boardSnapshot =
              await transaction.get(
                boardReference
              );

            if (
              !boardSnapshot.exists()
            ) {
              throw new Error(
                "The Smart Board is not registered."
              );
            }

            const boardData =
              boardSnapshot.data();

            if (
              boardData.status ===
                "in_session" ||
              Boolean(
                boardData.currentSessionId
              )
            ) {
              throw new Error(
                "Complete or cancel the active session first."
              );
            }

            if (
              boardData.linked ===
                true &&
              boardData.teacherId !==
                user.uid
            ) {
              throw new Error(
                "This Smart Board is already linked to another teacher."
              );
            }

            if (
              boardData.linked ===
                true &&
              boardData.teacherId ===
                user.uid
            ) {
              return;
            }

            /*
             * PAIRING CLAIM
             *
             * IMPORTANT:
             * Firestore rules expect:
             *
             * boardId
             * teacherId
             * code
             * updatedAt
             */

            const claimReference =
              doc(
                db,
                "boardPairingClaims",
                `${boardId}_${user.uid}`
              );

            transaction.set(
              claimReference,
              {
                boardId,

                teacherId:
                  user.uid,

                code:
                  qrToken,

                updatedAt:
                  serverTimestamp(),
              }
            );

            /*
             * LINK BOARD
             */

            transaction.update(
              boardReference,
              {
                teacherId:
                  user.uid,

                name,

                room,

                linked:
                  true,

                enabled:
                  true,

                status:
                  "available",

                currentSessionId:
                  null,

                lastSeenAt:
                  null,

                updatedAt:
                  serverTimestamp(),
              }
            );

            /*
             * DEVICE OWNERSHIP
             */

            const deviceReference =
              doc(
                db,
                "devices",
                boardId
              );

            transaction.update(
              deviceReference,
              {
                teacherId:
                  user.uid,

                updatedAt:
                  serverTimestamp(),
              }
            );
          }
        );

        setLinkDialogOpen(
          false
        );

        resetLinkDialog();
      } catch (
        linkBoardError
      ) {
        console.error(
          "Could not link board:",
          linkBoardError
        );

        setLinkError(
          getErrorMessage(
            linkBoardError
          )
        );
      } finally {
        setLinking(
          false
        );
      }
    };

  const handleBoardAction =
    async () => {
      const user =
        auth.currentUser;

      if (
        !user ||
        !actionTarget
      ) {
        return;
      }

      const {
        board,
        action,
      } =
        actionTarget;

      try {
        setProcessingAction(
          true
        );

        setError(
          ""
        );

        await runTransaction(
          db,

          async (
            transaction
          ) => {
            const boardReference =
              doc(
                db,
                "boards",
                board.id
              );

            const boardSnapshot =
              await transaction.get(
                boardReference
              );

            if (
              !boardSnapshot.exists()
            ) {
              throw new Error(
                "This board could not be found."
              );
            }

            const boardData =
              boardSnapshot.data();

            if (
              boardData.teacherId !==
              user.uid
            ) {
              throw new Error(
                "This board is not linked to your account."
              );
            }

            if (
              boardData.status ===
                "in_session" ||
              Boolean(
                boardData.currentSessionId
              )
            ) {
              throw new Error(
                "Complete or cancel the active session first."
              );
            }

            if (
              boardData.linked ===
              false
            ) {
              throw new Error(
                "Link this board first."
              );
            }

            const isUnlink =
              action ===
              "unlink";

            const isReactivate =
              action ===
              "reactivate";

            transaction.update(
              boardReference,
              {
                linked:
                  !isUnlink,

                enabled:
                  isReactivate,

                status:
                  isUnlink
                    ? "unlinked"
                    : isReactivate
                      ? "available"
                      : "inactive",

                updatedAt:
                  serverTimestamp(),
              }
            );

            if (
              isUnlink
            ) {
              transaction.update(
                doc(
                  db,
                  "devices",
                  board.id
                ),

                {
                  teacherId:
                    "",

                  updatedAt:
                    serverTimestamp(),
                }
              );
            }
          }
        );

        setActionTarget(
          null
        );
      } catch (
        boardActionError
      ) {
        console.error(
          "Could not update board:",
          boardActionError
        );

        setError(
          getErrorMessage(
            boardActionError
          )
        );

        setActionTarget(
          null
        );
      } finally {
        setProcessingAction(
          false
        );
      }
    };

  return (
    <TeacherLayout>

      <div className="teacher-boards-heading">

        <div>

          <span className="teacher-boards-eyebrow">
            SMART BOARD MANAGEMENT
          </span>

          <h2>
            Smart Boards
          </h2>

          <p>
            Link and manage Smart Analyzer Boards assigned to your teacher account.
          </p>

        </div>

        <button
          type="button"
          className="teacher-board-link-button"
          onClick={
            openLinkDialog
          }
        >
          + Link Smart Board
        </button>

      </div>

      {error && (
        <div
          className="teacher-boards-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {telemetryError && (
        <div
          className="teacher-boards-error"
          role="alert"
        >
          {telemetryError}
        </div>
      )}

      {loading && (
        <div className="teacher-boards-state">
          Loading Smart Boards...
        </div>
      )}

      {!loading &&
        sortedBoards.length ===
          0 && (
          <section className="teacher-boards-empty">

            <div className="teacher-boards-empty-icon">

              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <rect
                  x="3"
                  y="4"
                  width="18"
                  height="14"
                  rx="2"
                />

                <path d="M8 22h8" />

                <path d="M12 18v4" />
              </svg>

            </div>

            <h3>
              No Smart Boards linked
            </h3>

            <p>
              Upload the QR image from a Mathalino Smart Board to link it securely to your teacher account.
            </p>

            <button
              type="button"
              onClick={
                openLinkDialog
              }
            >
              Link Smart Board
            </button>

          </section>
        )}

      {!loading &&
        sortedBoards.length >
          0 && (
          <section className="teacher-boards-scroll">

            <div className="teacher-boards-grid">

              {sortedBoards.map(
                (
                  board
                ) => {
                  const busy =
                    isBoardBusy(
                      board
                    );

                  const primaryAction =
                    getBoardAction(
                      board
                    );

                  const telemetry =
                    telemetryByBoardId[
                      board.id
                    ];

                  const connectionStatus =
                    getBoardConnectionStatus(
                      telemetry,
                      nowMs
                    );

                  const boardDisplayText =
                    getBoardDisplayText(
                      telemetry,
                      board.currentSessionId
                    );

                  const showBoardScreen =
                    Boolean(
                      boardDisplayText
                    ) ||
                    busy;

                  return (
                    <article
                      key={
                        board.id
                      }
                      className="teacher-board-card"
                    >

                      <div className="teacher-board-card-top">

                        <div>

                          <span className="teacher-board-label">
                            SMART BOARD
                          </span>

                          <h3>
                            {board.name ||
                              board.id}
                          </h3>

                          {board.room && (
                            <p>
                              {
                                board.room
                              }
                            </p>
                          )}

                        </div>

                        <span
                          className={
                            busy
                              ? "teacher-board-status busy"
                              : board.enabled &&
                                  board.status ===
                                    "available"
                                ? "teacher-board-status available"
                                : "teacher-board-status inactive"
                          }
                        >
                          {getBoardAvailability(
                            board
                          )}
                        </span>

                      </div>

                      <div className="teacher-board-info">

                        <div>

                          <span>
                            BOARD ID
                          </span>

                          <strong>
                            {
                              board.id
                            }
                          </strong>

                        </div>

                        <div>

                          <span>
                            CONNECTION
                          </span>

                          <strong
                            className={
                              connectionStatus ===
                              "Connected"
                                ? "teacher-board-connection connected"
                                : connectionStatus ===
                                    "Connection unknown"
                                  ? "teacher-board-connection unknown"
                                  : "teacher-board-connection stale"
                            }
                          >
                            {
                              connectionStatus
                            }
                          </strong>

                        </div>

                        <div>

                          <span>
                            LINKED TEACHER
                          </span>

                          <strong>
                            {teacherName ||
                              "Unavailable"}
                          </strong>

                        </div>

                      </div>

                      {showBoardScreen && (
                        <div className="teacher-board-screen-section">

                          <span className="teacher-board-screen-label">
                            {connectionStatus ===
                            "Connected"
                              ? "BOARD SCREEN"
                              : "LAST BOARD SCREEN"}
                          </span>

                          <div className="teacher-board-screen">
                            {boardDisplayText ||
                              "Waiting for board..."}
                          </div>

                        </div>
                      )}

                      <div className="teacher-board-actions">

                        <button
                          type="button"
                          className="teacher-board-secondary-action"
                          disabled={
                            busy
                          }
                          onClick={() =>
                            setActionTarget({
                              board,

                              action:
                                primaryAction,
                            })
                          }
                        >
                          {getActionLabel(
                            primaryAction
                          )}
                        </button>

                        <button
                          type="button"
                          className="teacher-board-danger-action"
                          disabled={
                            busy
                          }
                          onClick={() =>
                            setActionTarget({
                              board,

                              action:
                                "unlink",
                            })
                          }
                        >
                          Unlink
                        </button>

                      </div>

                      {busy && (
                        <p className="teacher-board-busy-note">
                          Complete or cancel the active learning session before changing this board.
                        </p>
                      )}

                    </article>
                  );
                }
              )}

            </div>

          </section>
        )}

      {linkDialogOpen && (
        <div className="teacher-board-modal-backdrop">

          <div className="teacher-board-modal teacher-board-link-modal">

            <div className="teacher-board-modal-header">

              <div>

                <span>
                  SMART BOARD
                </span>

                <h3>
                  Link Smart Board
                </h3>

                <p>
                  Upload the QR image provided for the Smart Board.
                </p>

              </div>

              <button
                type="button"
                className="teacher-board-modal-close"
                disabled={
                  linking ||
                  readingQr
                }
                onClick={
                  closeLinkDialog
                }
              >
                ×
              </button>

            </div>

            <div className="teacher-board-form">

              <section className="teacher-board-qr-section">

                <input
                  ref={
                    fileInputReference
                  }
                  type="file"
                  accept="image/*"
                  className="teacher-board-qr-file-input"
                  onChange={(
                    event
                  ) => {
                    const file =
                      event.target.files?.[
                        0
                      ] ??
                      null;

                    void handleQrImage(
                      file
                    );

                    event.target.value =
                      "";
                  }}
                />

                <div className="teacher-board-qr-icon">
                  <QrCodeIcon />
                </div>

                <div className="teacher-board-qr-copy">

                  <span>
                    BOARD QR
                  </span>

                  <h4>
                    {linkForm.boardId
                      ? "QR Image ready"
                      : "Upload QR Image"}
                  </h4>

                  <p>
                    Upload a photo or screenshot containing the Smart Board QR.
                  </p>

                </div>

                <button
                  type="button"
                  className="teacher-board-qr-upload"
                  disabled={
                    linking ||
                    readingQr
                  }
                  onClick={() =>
                    fileInputReference.current?.click()
                  }
                >
                  {readingQr
                    ? "Reading..."
                    : linkForm.boardId
                      ? "Replace QR"
                      : "Choose Image"}
                </button>

              </section>

              {linkForm.boardId &&
                linkForm.qrToken && (
                <section className="teacher-board-qr-result">

                  <div className="teacher-board-qr-success-icon">
                    ✓
                  </div>

                  <div className="teacher-board-qr-result-copy">

                    <span>
                      QR READ SUCCESSFULLY
                    </span>

                    <strong>
                      {
                        linkForm.boardId
                      }
                    </strong>

                    <small>
                      QR token:{" "}
                      {maskedQrToken(
                        linkForm.qrToken
                      )}
                    </small>

                    {qrFileName && (
                      <small>
                        Image:{" "}
                        {
                          qrFileName
                        }
                      </small>
                    )}

                  </div>

                </section>
              )}

              <div className="teacher-board-form-field">

                <label>
                  Board Name
                </label>

                <input
                  type="text"
                  value={
                    linkForm.name
                  }
                  placeholder="Example: Grade 2 Board"
                  disabled={
                    linking ||
                    !linkForm.boardId
                  }
                  maxLength={
                    80
                  }
                  onChange={(
                    event
                  ) =>
                    setLinkForm(
                      (
                        current
                      ) => ({
                        ...current,

                        name:
                          event.target.value,
                      })
                    )
                  }
                />

              </div>

              <div className="teacher-board-form-field">

                <label>
                  Room{" "}
                  <span className="teacher-board-optional">
                    (optional)
                  </span>
                </label>

                <input
                  type="text"
                  value={
                    linkForm.room
                  }
                  placeholder="Example: Room 3A"
                  disabled={
                    linking ||
                    !linkForm.boardId
                  }
                  maxLength={
                    80
                  }
                  onChange={(
                    event
                  ) =>
                    setLinkForm(
                      (
                        current
                      ) => ({
                        ...current,

                        room:
                          event.target.value,
                      })
                    )
                  }
                />

              </div>

              <div className="teacher-board-link-note">

                <strong>
                  How linking works
                </strong>

                <p>
                  The QR identifies the Smart Board. Your signed-in teacher account{teacherName ? ` (${teacherName})` : ""} is linked automatically, so no teacher UID or pairing code needs to be entered.
                </p>

              </div>

              {linkError && (
                <div className="teacher-board-form-error">
                  {linkError}
                </div>
              )}

            </div>

            <div className="teacher-board-modal-actions">

              <button
                type="button"
                className="teacher-board-modal-cancel"
                disabled={
                  linking ||
                  readingQr
                }
                onClick={
                  closeLinkDialog
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="teacher-board-modal-confirm"
                disabled={
                  linking ||
                  readingQr ||
                  !linkForm.boardId ||
                  !linkForm.qrToken ||
                  !linkForm.name.trim()
                }
                onClick={() => {
                  void handleLinkBoard();
                }}
              >
                {linking
                  ? "Linking..."
                  : "Link Board"}
              </button>

            </div>

          </div>

        </div>
      )}

      {actionTarget && (
        <div className="teacher-board-modal-backdrop">

          <div className="teacher-board-modal teacher-board-confirm-modal">

            <span className="teacher-board-confirm-label">
              CONFIRM ACTION
            </span>

            <h3>
              {getActionLabel(
                actionTarget.action
              )}{" "}
              {actionTarget.board.name ||
                actionTarget.board.id}
              ?
            </h3>

            <p>
              {getActionExplanation(
                actionTarget.action
              )}
            </p>

            <div className="teacher-board-modal-actions">

              <button
                type="button"
                className="teacher-board-modal-cancel"
                disabled={
                  processingAction
                }
                onClick={() =>
                  setActionTarget(
                    null
                  )
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className={
                  actionTarget.action ===
                  "unlink"
                    ? "teacher-board-modal-confirm danger"
                    : "teacher-board-modal-confirm"
                }
                disabled={
                  processingAction
                }
                onClick={() => {
                  void handleBoardAction();
                }}
              >
                {processingAction
                  ? "Updating..."
                  : getActionLabel(
                      actionTarget.action
                    )}
              </button>

            </div>

          </div>

        </div>
      )}

    </TeacherLayout>
  );
}

export default TeacherSmartBoardsPage;