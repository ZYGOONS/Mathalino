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
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  cleanSectionName,
  normalizeGrade,
  sectionKey,
  subscribeTeacherSections,
  validSchoolYear,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import {
  parseLearnerCsv,
  type CsvImportResult,
  type CsvPreviewRow,
} from "../services/teacherCsvImport";

import "./TeacherImportLearnersPage.css";

const MAX_CSV_BYTES =
  256 * 1024;

const MAX_CSV_LEARNERS =
  200;

interface RegistrySection {
  grade: SupportedGrade;
  name: string;
  schoolYear: string;
  key: string;
}

function activeRegistrySections(
  value: unknown
): RegistrySection[] {
  if (
    !Array.isArray(
      value
    )
  ) {
    return [];
  }

  return value
    .map(
      (
        raw
      ): RegistrySection | null => {
        if (
          !raw ||
          typeof raw !==
            "object"
        ) {
          return null;
        }

        const data =
          raw as Record<
            string,
            unknown
          >;

        if (
          data.archived ===
          true
        ) {
          return null;
        }

        const grade =
          normalizeGrade(
            data.grade
          );

        const name =
          cleanSectionName(
            String(
              data.name ??
                ""
            )
          );

        const schoolYear =
          String(
            data.schoolYear ??
              ""
          ).trim();

        if (
          !grade ||
          !name
        ) {
          return null;
        }

        return {
          grade,

          name,

          schoolYear,

          key:
            sectionKey(
              grade,
              name
            ),
        };
      }
    )
    .filter(
      (
        section
      ): section is RegistrySection =>
        section !==
        null
    );
}

function findMatchingSection(
  row: CsvPreviewRow,
  availableSections:
    TeacherSection[]
): TeacherSection | null {
  const grade =
    normalizeGrade(
      row.grade
    );

  if (
    !grade ||
    !row.section.trim()
  ) {
    return null;
  }

  const key =
    sectionKey(
      grade,
      row.section
    );

  return (
    availableSections.find(
      (
        section
      ) =>
        !section.archived &&
        section.key ===
          key
    ) ??
    null
  );
}

function sectionValidationMessage(
  row: CsvPreviewRow,
  availableSections:
    TeacherSection[]
): string | null {
  const section =
    findMatchingSection(
      row,
      availableSections
    );

  if (
    !section
  ) {
    return "Section is not registered. Create it in Manage Sections first.";
  }

  if (
    !validSchoolYear(
      section.schoolYear
    )
  ) {
    return "Section school year is not set. Update it in Manage Sections before importing.";
  }

  return null;
}

function TeacherImportLearnersPage() {
  const navigate =
    useNavigate();

  const fileInputReference =
    useRef<HTMLInputElement>(
      null
    );

  const [
    teacherId,
    setTeacherId,
  ] =
    useState("");

  const [
    sections,
    setSections,
  ] =
    useState<
      TeacherSection[]
    >([]);

  const [
    sectionsReady,
    setSectionsReady,
  ] =
    useState(false);

  const [
    fileName,
    setFileName,
  ] =
    useState("");

  const [
    rows,
    setRows,
  ] =
    useState<
      CsvPreviewRow[]
    >([]);

  const [
    loading,
    setLoading,
  ] =
    useState(false);

  const [
    importing,
    setImporting,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    result,
    setResult,
  ] =
    useState<
      CsvImportResult | null
    >(
      null
    );

  /*
   * =========================
   * AUTH + SECTIONS
   * =========================
   */

  useEffect(() => {
    let unsubscribeSections:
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

          setTeacherId(
            user.uid
          );

          setSectionsReady(
            false
          );

          unsubscribeSections =
            subscribeTeacherSections(
              user.uid,

              (
                nextSections
              ) => {
                setSections(
                  nextSections
                );

                setSectionsReady(
                  true
                );
              },

              (
                sectionError
              ) => {
                console.error(
                  "Could not load sections:",
                  sectionError
                );

                setSectionsReady(
                  false
                );

                setError(
                  "Could not load your registered sections."
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeSections?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * COUNTS
   * =========================
   */

  const validCount =
    useMemo(
      () =>
        rows.filter(
          (
            row
          ) =>
            row.errors.length ===
              0 &&
            !row.duplicateReason
        ).length,
      [
        rows,
      ]
    );

  const invalidCount =
    useMemo(
      () =>
        rows.filter(
          (
            row
          ) =>
            row.errors.length >
            0
        ).length,
      [
        rows,
      ]
    );

  const duplicateCount =
    useMemo(
      () =>
        rows.filter(
          (
            row
          ) =>
            Boolean(
              row.duplicateReason
            )
        ).length,
      [
        rows,
      ]
    );

  const selectedCount =
    useMemo(
      () =>
        rows.filter(
          (
            row
          ) =>
            row.selected &&
            row.errors.length ===
              0 &&
            !row.duplicateReason
        ).length,
      [
        rows,
      ]
    );

  /*
   * =========================
   * FILE
   * =========================
   */

  const handleFile =
    async (
      file:
        File | null
    ) => {
      if (
        !file ||
        !teacherId
      ) {
        return;
      }

      if (
        !sectionsReady
      ) {
        setError(
          "Wait for your registered sections to finish loading."
        );

        return;
      }

      const lowerName =
        file.name
          .toLowerCase();

      if (
        !lowerName.endsWith(
          ".csv"
        )
      ) {
        setError(
          "Please select a CSV file."
        );

        return;
      }

      if (
        file.size >
        MAX_CSV_BYTES
      ) {
        setError(
          "CSV file must be 256 KiB or smaller."
        );

        return;
      }

      try {
        setLoading(
          true
        );

        setError(
          ""
        );

        setResult(
          null
        );

        const text =
          await file.text();

        const preview =
          await parseLearnerCsv(
            teacherId,
            text
          );

        if (
          preview.length >
          MAX_CSV_LEARNERS
        ) {
          throw new Error(
            "A maximum of 200 learners can be imported at a time."
          );
        }

        /*
         * The CSV itself does not contain
         * schoolYear.
         *
         * Each valid row must match an
         * existing ACTIVE section.
         *
         * The school year comes from that
         * registered section.
         */
        const validatedPreview =
          preview.map(
            (
              row
            ) => {
              if (
                row.errors.length >
                  0 ||
                row.duplicateReason
              ) {
                return row;
              }

              const sectionError =
                sectionValidationMessage(
                  row,
                  sections
                );

              if (
                !sectionError
              ) {
                return row;
              }

              return {
                ...row,

                selected:
                  false,

                errors: [
                  ...row.errors,
                  sectionError,
                ],
              };
            }
          );

        setFileName(
          file.name
        );

        setRows(
          validatedPreview
        );
      } catch (
        fileError
      ) {
        console.error(
          "Could not read CSV:",
          fileError
        );

        setFileName(
          ""
        );

        setRows(
          []
        );

        setError(
          fileError instanceof
          Error
            ? fileError.message
            : "Could not read the CSV file."
        );
      } finally {
        setLoading(
          false
        );
      }
    };

  /*
   * =========================
   * SELECTION
   * =========================
   */

  const toggleRow = (
    rowNumber: number
  ) => {
    setRows(
      (
        currentRows
      ) =>
        currentRows.map(
          (
            row
          ) => {
            if (
              row.rowNumber !==
                rowNumber ||
              row.errors.length >
                0 ||
              row.duplicateReason
            ) {
              return row;
            }

            return {
              ...row,

              selected:
                !row.selected,
            };
          }
        )
    );
  };

  const selectAllValid =
    () => {
      setRows(
        (
          currentRows
        ) =>
          currentRows.map(
            (
              row
            ) => ({
              ...row,

              selected:
                row.errors.length ===
                  0 &&
                !row.duplicateReason,
            })
          )
      );
    };

  const clearSelection =
    () => {
      setRows(
        (
          currentRows
        ) =>
          currentRows.map(
            (
              row
            ) => ({
              ...row,

              selected:
                false,
            })
          )
      );
    };

  /*
   * =========================
   * IMPORT
   * =========================
   */

  const handleImport =
    async () => {
      if (
        !teacherId ||
        selectedCount ===
          0
      ) {
        return;
      }

      const user =
        auth.currentUser;

      if (
        !user ||
        user.uid !==
          teacherId
      ) {
        navigate(
          "/"
        );

        return;
      }

      const selectedRows =
        rows.filter(
          (
            row
          ) =>
            row.selected &&
            row.errors.length ===
              0 &&
            !row.duplicateReason
        );

      /*
       * Check the current local section list
       * before starting the transaction.
       */
      const invalidSectionRows =
        selectedRows.filter(
          (
            row
          ) =>
            Boolean(
              sectionValidationMessage(
                row,
                sections
              )
            )
        );

      if (
        invalidSectionRows.length >
        0
      ) {
        setError(
          "One or more selected learners no longer match an active registered section with a valid school year. Reopen the CSV after updating Manage Sections."
        );

        return;
      }

      try {
        setImporting(
          true
        );

        setError(
          ""
        );

        setResult(
          null
        );

        /*
         * Create the learner document IDs
         * before the transaction.
         *
         * If Firestore retries the
         * transaction, the same IDs are reused.
         */
        const preparedRows =
          selectedRows.map(
            (
              row
            ) => ({
              row,

              reference:
                doc(
                  collection(
                    db,
                    "learners"
                  )
                ),
            })
          );

        const registryReference =
          doc(
            db,
            "teacherSections",
            teacherId
          );

        await runTransaction(
          db,
          async (
            transaction
          ) => {
            if (
              auth.currentUser?.uid !==
              teacherId
            ) {
              throw new Error(
                "Account changed. Reopen this page."
              );
            }

            /*
             * Re-read the real section
             * registry inside the transaction.
             *
             * This prevents an old CSV preview
             * from targeting a section that
             * was renamed, archived or replaced.
             */
            const registrySnapshot =
              await transaction.get(
                registryReference
              );

            if (
              !registrySnapshot.exists()
            ) {
              throw new Error(
                "Load your sections before importing."
              );
            }

            const registryData =
              registrySnapshot.data();

            const currentSections =
              activeRegistrySections(
                registryData.sections
              );

            const revision =
              Number(
                registryData.revision ??
                  0
              );

            if (
              !Number.isInteger(
                revision
              ) ||
              revision <
                0
            ) {
              throw new Error(
                "Section registry is invalid. Reopen Manage Sections."
              );
            }

            const canonicalRows =
              preparedRows.map(
                (
                  prepared
                ) => {
                  const {
                    row,
                  } =
                    prepared;

                  const grade =
                    normalizeGrade(
                      row.grade
                    );

                  if (
                    !grade
                  ) {
                    throw new Error(
                      `CSV row ${row.rowNumber}: Only Grade 1 and Grade 2 can be imported.`
                    );
                  }

                  const key =
                    sectionKey(
                      grade,
                      row.section
                    );

                  const section =
                    currentSections.find(
                      (
                        candidate
                      ) =>
                        candidate.key ===
                        key
                    );

                  if (
                    !section
                  ) {
                    throw new Error(
                      `CSV row ${row.rowNumber}: Section changed. Review Manage Sections and import again.`
                    );
                  }

                  if (
                    !validSchoolYear(
                      section.schoolYear
                    )
                  ) {
                    throw new Error(
                      `CSV row ${row.rowNumber}: Choose a school year for this section in Manage Sections before importing.`
                    );
                  }

                  return {
                    ...prepared,

                    section,
                  };
                }
              );

            /*
             * Match Android's shared-registry
             * concurrency behavior.
             *
             * Importing learners advances the
             * section registry revision.
             */
            transaction.update(
              registryReference,
              {
                revision:
                  revision +
                  1,

                updatedAt:
                  serverTimestamp(),
              }
            );

            for (
              const prepared
              of canonicalRows
            ) {
              const {
                row,
                reference,
                section,
              } =
                prepared;

              const age =
                Number(
                  row.age
                );

              if (
                !Number.isInteger(
                  age
                ) ||
                age <
                  3 ||
                age >
                  25
              ) {
                throw new Error(
                  `CSV row ${row.rowNumber}: Enter a valid age from 3 to 25.`
                );
              }

              transaction.set(
                reference,
                {
                  teacherId,

                  firstName:
                    row.firstName.trim(),

                  lastName:
                    row.lastName.trim(),

                  /*
                   * Use the canonical registered
                   * section values, not the raw
                   * CSV spelling.
                   */
                  grade:
                    section.grade,

                  section:
                    section.name,

                  schoolYear:
                    section.schoolYear,

                  age,

                  status:
                    "active",

                  rfidUid:
                    null,

                  guardianIds:
                    [],

                  activeAssignmentId:
                    null,

                  activeSessionId:
                    null,

                  sectionArchiveId:
                    null,

                  preArchiveStatus:
                    null,

                  createdAt:
                    serverTimestamp(),

                  updatedAt:
                    serverTimestamp(),
                }
              );
            }
          }
        );

        const importResult:
          CsvImportResult =
          {
            imported:
              selectedRows.length,

            skipped:
              rows.length -
              selectedRows.length,

            failed:
              0,

            failedRows:
              [],
          };

        setResult(
          importResult
        );

        setRows(
          (
            currentRows
          ) =>
            currentRows.map(
              (
                row
              ) => ({
                ...row,

                selected:
                  false,
              })
            )
        );
      } catch (
        importError
      ) {
        console.error(
          "Could not import learners:",
          importError
        );

        setError(
          importError instanceof
          Error
            ? importError.message
            : "Could not import learners."
        );
      } finally {
        setImporting(
          false
        );
      }
    };

  return (
    <TeacherLayout>

      {/* HEADER */}

      <div className="teacher-import-heading">

        <button
          type="button"
          className="teacher-import-back"
          onClick={() =>
            navigate(
              "/teacher/learners/create"
            )
          }
        >
          ← Create Learner
        </button>

        <span className="teacher-import-eyebrow">
          LEARNER MANAGEMENT
        </span>

        <h2>
          Import Learners
        </h2>

        <p>
          Upload and review up to 200 learners before adding them to your class.
        </p>

      </div>

      {error && (
        <div
          className="teacher-import-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {result && (
        <section className="teacher-import-result">

          <div>

            <span>
              IMPORT COMPLETE
            </span>

            <h3>
              Learner import result
            </h3>

          </div>

          <div className="teacher-import-result-counts">

            <div>

              <strong>
                {
                  result.imported
                }
              </strong>

              <span>
                Imported
              </span>

            </div>

            <div>

              <strong>
                {
                  result.skipped
                }
              </strong>

              <span>
                Skipped
              </span>

            </div>

            <div>

              <strong>
                {
                  result.failed
                }
              </strong>

              <span>
                Failed
              </span>

            </div>

          </div>

          {result.failedRows.length >
            0 && (
            <p>
              Failed CSV rows:{" "}
              {
                result.failedRows.join(
                  ", "
                )
              }
            </p>
          )}

          <button
            type="button"
            onClick={() =>
              navigate(
                "/teacher/learners"
              )
            }
          >
            View My Learners
          </button>

        </section>
      )}

      {/* UPLOAD */}

      <section className="teacher-import-upload-card">

        <div className="teacher-import-upload-icon">

          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M12 16V4" />
            <path d="m7 9 5-5 5 5" />
            <path d="M5 14v5h14v-5" />
          </svg>

        </div>

        <div>

          <span className="teacher-import-section-label">
            CSV FILE
          </span>

          <h3>
            Upload learner CSV
          </h3>

          <p>
            Extra CSV columns are ignored. Only the required learner fields are read.
          </p>

        </div>

        <input
          ref={
            fileInputReference
          }
          type="file"
          accept=".csv,text/csv"
          className="teacher-import-file-input"
          onChange={(
            event
          ) => {
            const file =
              event.target.files?.[
                0
              ] ??
              null;

            void handleFile(
              file
            );

            event.target.value =
              "";
          }}
        />

        <button
          type="button"
          className="teacher-import-select-file"
          disabled={
            loading ||
            importing ||
            !sectionsReady
          }
          onClick={() =>
            fileInputReference.current?.click()
          }
        >
          {!sectionsReady
            ? "Loading Sections..."
            : loading
              ? "Reading CSV..."
              : fileName
                ? "Choose Another CSV"
                : "Choose CSV"}
        </button>

        {fileName && (
          <div className="teacher-import-file-name">

            <span>
              SELECTED FILE
            </span>

            <strong>
              {
                fileName
              }
            </strong>

          </div>
        )}

      </section>

      {/* REQUIRED COLUMNS */}

      <section className="teacher-import-requirements">

        <span>
          REQUIRED INFORMATION
        </span>

        <div>

          <strong>
            First Name
          </strong>

          <strong>
            Last Name
          </strong>

          <strong>
            Grade
          </strong>

          <strong>
            Section
          </strong>

          <strong>
            Age
          </strong>

        </div>

        <p>
          Grade must be Grade 1 or Grade 2 and must match an active registered section. School year is taken from Manage Sections. RFID cards can be linked after import.
        </p>

      </section>

      {/* PREVIEW */}

      {rows.length >
        0 && (
        <>

          {duplicateCount >
            0 && (
            <section
              className="teacher-import-duplicate-notice"
              role="status"
            >
              <div>
                <strong>
                  {
                    duplicateCount
                  }{" "}
                  learner{
                    duplicateCount ===
                    1
                      ? ""
                      : "s"
                  } already added
                </strong>

                <span>
                  These learners were found in your existing records or duplicated in this CSV, so Mathalino will not add them again.
                </span>
              </div>
            </section>
          )}

          <section className="teacher-import-summary">

            <div>

              <span>
                CSV ROWS
              </span>

              <strong>
                {
                  rows.length
                }
              </strong>

            </div>

            <div>

              <span>
                VALID
              </span>

              <strong>
                {
                  validCount
                }
              </strong>

            </div>

            <div>

              <span>
                INVALID
              </span>

              <strong>
                {
                  invalidCount
                }
              </strong>

            </div>

            <div>

              <span>
                ALREADY ADDED / DUPLICATES
              </span>

              <strong>
                {
                  duplicateCount
                }
              </strong>

            </div>

            <div>

              <span>
                SELECTED
              </span>

              <strong>
                {
                  selectedCount
                }
              </strong>

            </div>

          </section>

          <section className="teacher-import-preview-card">

            <div className="teacher-import-preview-heading">

              <div>

                <span className="teacher-import-section-label">
                  PREVIEW
                </span>

                <h3>
                  Review Learners
                </h3>

                <p>
                  Invalid, duplicate, and unregistered-section rows are not selected for import.
                </p>

              </div>

              <div className="teacher-import-selection-actions">

                <button
                  type="button"
                  onClick={
                    selectAllValid
                  }
                >
                  Select All Valid
                </button>

                <button
                  type="button"
                  onClick={
                    clearSelection
                  }
                >
                  Clear Selection
                </button>

              </div>

            </div>

            <div className="teacher-import-table-wrapper">

              <table className="teacher-import-table">

                <thead>

                  <tr>

                    <th>
                      Import
                    </th>

                    <th>
                      Row
                    </th>

                    <th>
                      Learner
                    </th>

                    <th>
                      Grade
                    </th>

                    <th>
                      Section
                    </th>

                    <th>
                      Age
                    </th>

                    <th>
                      Status
                    </th>

                  </tr>

                </thead>

                <tbody>

                  {rows.map(
                    (
                      row
                    ) => {
                      const invalid =
                        row.errors.length >
                        0;

                      const duplicate =
                        Boolean(
                          row.duplicateReason
                        );

                      const matchingSection =
                        !invalid &&
                        !duplicate
                          ? findMatchingSection(
                              row,
                              sections
                            )
                          : null;

                      return (
                        <tr
                          key={
                            row.rowNumber
                          }
                          className={
                            invalid
                              ? "invalid"
                              : duplicate
                                ? "duplicate"
                                : ""
                          }
                        >

                          <td>

                            <input
                              type="checkbox"
                              checked={
                                row.selected
                              }
                              disabled={
                                invalid ||
                                duplicate ||
                                importing
                              }
                              aria-label={`Import CSV row ${row.rowNumber}`}
                              onChange={() =>
                                toggleRow(
                                  row.rowNumber
                                )
                              }
                            />

                          </td>

                          <td>
                            {
                              row.rowNumber
                            }
                          </td>

                          <td>

                            <strong>
                              {
                                [
                                  row.firstName,
                                  row.lastName,
                                ]
                                  .filter(
                                    Boolean
                                  )
                                  .join(
                                    " "
                                  ) ||
                                "Missing name"
                              }
                            </strong>

                          </td>

                          <td>
                            {row.grade
                              ? `Grade ${row.grade}`
                              : "—"}
                          </td>

                          <td>

                            <strong>
                              {
                                row.section ||
                                "—"
                              }
                            </strong>

                            {!invalid &&
                              !duplicate &&
                              matchingSection && (
                              <span
                                style={{
                                  display:
                                    "block",

                                  marginTop:
                                    "3px",

                                  color:
                                    "#71838b",

                                  fontSize:
                                    "9px",
                                }}
                              >
                                {
                                  matchingSection.schoolYear
                                }
                              </span>
                            )}

                          </td>

                          <td>
                            {
                              row.age ||
                              "—"
                            }
                          </td>

                          <td>

                            {invalid ? (
                              <div className="teacher-import-row-message invalid">

                                <strong>
                                  Invalid
                                </strong>

                                <span>
                                  {
                                    row.errors.join(
                                      " "
                                    )
                                  }
                                </span>

                              </div>
                            ) : duplicate ? (
                              <div className="teacher-import-row-message duplicate">

                                <strong>
                                  Already added / duplicate
                                </strong>

                                <span>
                                  {
                                    row.duplicateReason
                                  }
                                </span>

                              </div>
                            ) : (
                              <span className="teacher-import-valid">
                                Ready
                              </span>
                            )}

                          </td>

                        </tr>
                      );
                    }
                  )}

                </tbody>

              </table>

            </div>

          </section>

          <div className="teacher-import-actions">

            <button
              type="button"
              className="teacher-import-cancel"
              disabled={
                importing
              }
              onClick={() =>
                navigate(
                  "/teacher/learners/create"
                )
              }
            >
              Cancel
            </button>

            <button
              type="button"
              className="teacher-import-confirm"
              disabled={
                importing ||
                selectedCount ===
                  0
              }
              onClick={() => {
                void handleImport();
              }}
            >
              {importing
                ? "Importing..."
                : `Import ${selectedCount} Learner${
                    selectedCount ===
                    1
                      ? ""
                      : "s"
                  }`}
            </button>

          </div>

        </>
      )}

    </TeacherLayout>
  );
}

export default TeacherImportLearnersPage;