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
  auth,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  createTeacherSection,
  subscribeTeacherSections,
  type TeacherSection,
} from "../services/teacherSections";

import {
  importSelectedLearners,
  parseLearnerCsv,
  uniqueMissingSections,
  type CsvImportResult,
  type CsvPreviewRow,
} from "../services/teacherCsvImport";

import "./TeacherImportLearnersPage.css";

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
          if (!user) {
            navigate(
              "/"
            );

            return;
          }

          setTeacherId(
            user.uid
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
              },

              (
                sectionError
              ) => {
                console.error(
                  "Could not load sections:",
                  sectionError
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

        setFileName(
          file.name
        );

        setRows(
          preview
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

      const missingSections =
        uniqueMissingSections(
          selectedRows,
          sections
        );

      if (
        missingSections.length >
        0
      ) {
        const description =
          missingSections
            .map(
              (
                section
              ) =>
                `Grade ${section.grade} - ${section.name}`
            )
            .join(
              "\n"
            );

        const confirmed =
          window.confirm(
            `The following sections do not exist yet:\n\n${description}\n\nCreate these sections and continue importing?`
          );

        if (
          !confirmed
        ) {
          return;
        }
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
         * Create only the missing
         * sections approved above.
         */
        for (
          const section of
          missingSections
        ) {
          try {
            await createTeacherSection(
              teacherId,
              section.grade,
              section.name
            );
          } catch (
            sectionError
          ) {
            const message =
              sectionError instanceof
              Error
                ? sectionError.message
                : "";

            /*
             * If it appeared between
             * preview and import,
             * continue safely.
             */
            if (
              !message.includes(
                "already has a section"
              )
            ) {
              throw sectionError;
            }
          }
        }

        const importResult =
          await importSelectedLearners(
            teacherId,
            rows
          );

        setResult(
          importResult
        );

        /*
         * Mark successfully handled
         * selected rows as no longer
         * selected.
         */
        if (
          importResult.failed ===
          0
        ) {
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
        }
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
            importing
          }
          onClick={() =>
            fileInputReference.current?.click()
          }
        >
          {loading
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
          Grade must be Grade 1 or Grade 2. RFID cards can be linked after import.
        </p>

      </section>

      {/* PREVIEW */}

      {rows.length >
        0 && (
        <>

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
                POSSIBLE DUPLICATES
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
                  Invalid and duplicate rows are not selected for import.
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
                            {
                              row.section ||
                              "—"
                            }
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
                                  Possible duplicate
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