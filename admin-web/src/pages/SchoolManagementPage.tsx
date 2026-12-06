import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
} from "react-router";

import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";

import {
  db,
} from "../firebase/firebase";

import "./SchoolManagementPage.css";

interface SchoolRecord {
  id: string;
  name: string;
  normalizedName: string;
  active: boolean;
}

function normalizeSchoolName(
  value: string
): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function cleanSchoolName(
  value: string
): string {
  return value
    .trim()
    .replace(/\s+/g, " ");
}

function SchoolManagementPage() {
  const navigate =
    useNavigate();

  const [
    schools,
    setSchools,
  ] =
    useState<SchoolRecord[]>(
      []
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    schoolName,
    setSchoolName,
  ] =
    useState("");

  const [
    editingId,
    setEditingId,
  ] =
    useState<string | null>(
      null
    );

  const [
    editingName,
    setEditingName,
  ] =
    useState("");

  const [
    saving,
    setSaving,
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

  useEffect(() => {
    const unsubscribe =
      onSnapshot(
        query(
          collection(
            db,
            "schools"
          )
        ),
        (snapshot) => {
          const nextSchools =
            snapshot.docs
              .map(
                (
                  schoolDocument
                ): SchoolRecord => {
                  const data =
                    schoolDocument.data();

                  const name =
                    String(
                      data.name ??
                        ""
                    ).trim();

                  return {
                    id:
                      schoolDocument.id,
                    name,
                    normalizedName:
                      String(
                        data.normalizedName ??
                          normalizeSchoolName(
                            name
                          )
                      ),
                    active:
                      data.active !==
                      false,
                  };
                }
              )
              .sort(
                (
                  first,
                  second
                ) =>
                  first.name.localeCompare(
                    second.name,
                    undefined,
                    {
                      sensitivity:
                        "base",
                    }
                  )
              );

          setSchools(
            nextSchools
          );
          setLoading(
            false
          );
          setError("");
        },
        (snapshotError) => {
          console.error(
            "Unable to load schools:",
            snapshotError
          );
          setError(
            "Unable to load schools."
          );
          setLoading(
            false
          );
        }
      );

    return () => {
      unsubscribe();
    };
  }, []);

  const activeCount =
    useMemo(
      () =>
        schools.filter(
          (school) =>
            school.active
        ).length,
      [schools]
    );

  const duplicateSchool = (
    normalizedName: string,
    ignoreId?: string
  ) =>
    schools.some(
      (school) =>
        school.id !==
          ignoreId &&
        school.normalizedName ===
          normalizedName
    );

  const handleCreate =
    async () => {
      const name =
        cleanSchoolName(
          schoolName
        );
      const normalizedName =
        normalizeSchoolName(
          name
        );

      setError("");
      setSuccess("");

      if (!name) {
        setError(
          "Enter a school or organization name."
        );
        return;
      }

      if (
        name.length > 120
      ) {
        setError(
          "School name must be 120 characters or fewer."
        );
        return;
      }

      if (
        duplicateSchool(
          normalizedName
        )
      ) {
        setError(
          "That school is already registered."
        );
        return;
      }

      try {
        setSaving(true);

        await addDoc(
          collection(
            db,
            "schools"
          ),
          {
            name,
            normalizedName,
            active: true,
            createdAt:
              serverTimestamp(),
            updatedAt:
              serverTimestamp(),
          }
        );

        setSchoolName("");
        setSuccess(
          "School added successfully."
        );
      } catch (createError) {
        console.error(
          "Unable to add school:",
          createError
        );
        setError(
          "Unable to add the school."
        );
      } finally {
        setSaving(false);
      }
    };

  const beginEdit = (
    school: SchoolRecord
  ) => {
    setEditingId(
      school.id
    );
    setEditingName(
      school.name
    );
    setError("");
    setSuccess("");
  };

  const saveEdit =
    async () => {
      if (!editingId) {
        return;
      }

      const name =
        cleanSchoolName(
          editingName
        );
      const normalizedName =
        normalizeSchoolName(
          name
        );

      setError("");
      setSuccess("");

      if (!name) {
        setError(
          "School name cannot be blank."
        );
        return;
      }

      if (
        name.length > 120
      ) {
        setError(
          "School name must be 120 characters or fewer."
        );
        return;
      }

      if (
        duplicateSchool(
          normalizedName,
          editingId
        )
      ) {
        setError(
          "That school is already registered."
        );
        return;
      }

      try {
        setSaving(true);

        await updateDoc(
          doc(
            db,
            "schools",
            editingId
          ),
          {
            name,
            normalizedName,
            updatedAt:
              serverTimestamp(),
          }
        );

        setEditingId(null);
        setEditingName("");
        setSuccess(
          "School updated successfully."
        );
      } catch (editError) {
        console.error(
          "Unable to update school:",
          editError
        );
        setError(
          "Unable to update the school."
        );
      } finally {
        setSaving(false);
      }
    };

  const toggleSchool =
    async (
      school: SchoolRecord
    ) => {
      try {
        setSaving(true);
        setError("");
        setSuccess("");

        await updateDoc(
          doc(
            db,
            "schools",
            school.id
          ),
          {
            active:
              !school.active,
            updatedAt:
              serverTimestamp(),
          }
        );

        setSuccess(
          school.active
            ? "School deactivated. It will no longer appear in new teacher registration."
            : "School reactivated. It is available for teacher registration again."
        );
      } catch (toggleError) {
        console.error(
          "Unable to update school status:",
          toggleError
        );
        setError(
          "Unable to update the school status."
        );
      } finally {
        setSaving(false);
      }
    };

  return (
    <div className="school-admin-page">
      <main className="school-admin-shell">
        <header className="school-admin-header">
          <div>
            <button
              type="button"
              className="school-admin-back"
              onClick={() =>
                navigate(
                  "/dashboard"
                )
              }
            >
              ← Dashboard
            </button>

            <span className="school-admin-eyebrow">
              ADMINISTRATION
            </span>

            <h1>
              School Management
            </h1>

            <p>
              Manage the schools and organizations available during teacher registration.
            </p>
          </div>

          <div className="school-admin-count">
            <strong>
              {activeCount}
            </strong>
            <span>
              Active Schools
            </span>
          </div>
        </header>

        {error && (
          <div
            className="school-admin-alert error"
            role="alert"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            className="school-admin-alert success"
          >
            {success}
          </div>
        )}

        <section className="school-admin-create">
          <div>
            <span>
              ADD SCHOOL
            </span>
            <h2>
              Register a school or organization
            </h2>
          </div>

          <div className="school-admin-create-form">
            <input
              type="text"
              value={schoolName}
              maxLength={120}
              placeholder="Example: University of Cebu - Banilad"
              disabled={saving}
              onChange={(event) =>
                setSchoolName(
                  event.target.value
                )
              }
              onKeyDown={(event) => {
                if (
                  event.key ===
                  "Enter"
                ) {
                  event.preventDefault();
                  void handleCreate();
                }
              }}
            />

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void handleCreate()
              }
            >
              Add School
            </button>
          </div>
        </section>

        <section className="school-admin-list-section">
          <div className="school-admin-list-heading">
            <div>
              <span>
                REGISTERED SCHOOLS
              </span>
              <h2>
                Registration options
              </h2>
            </div>

            <p>
              Deactivate instead of deleting so existing teacher records keep their school history.
            </p>
          </div>

          {loading ? (
            <div className="school-admin-empty">
              Loading schools...
            </div>
          ) : schools.length ===
            0 ? (
            <div className="school-admin-empty">
              No schools registered yet.
            </div>
          ) : (
            <div className="school-admin-list">
              {schools.map(
                (school) => (
                  <article
                    key={school.id}
                    className={
                      school.active
                        ? "school-admin-card"
                        : "school-admin-card inactive"
                    }
                  >
                    <div className="school-admin-card-copy">
                      {editingId ===
                      school.id ? (
                        <input
                          type="text"
                          value={editingName}
                          maxLength={120}
                          disabled={saving}
                          onChange={(event) =>
                            setEditingName(
                              event.target.value
                            )
                          }
                        />
                      ) : (
                        <h3>
                          {school.name ||
                            "Unnamed school"}
                        </h3>
                      )}

                      <span
                        className={
                          school.active
                            ? "school-admin-status active"
                            : "school-admin-status inactive"
                        }
                      >
                        {school.active
                          ? "Active"
                          : "Inactive"}
                      </span>
                    </div>

                    <div className="school-admin-card-actions">
                      {editingId ===
                      school.id ? (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void saveEdit()
                            }
                          >
                            Save
                          </button>

                          <button
                            type="button"
                            className="secondary"
                            disabled={saving}
                            onClick={() => {
                              setEditingId(
                                null
                              );
                              setEditingName(
                                ""
                              );
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="secondary"
                            disabled={saving}
                            onClick={() =>
                              beginEdit(
                                school
                              )
                            }
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            className={
                              school.active
                                ? "danger"
                                : ""
                            }
                            disabled={saving}
                            onClick={() =>
                              void toggleSchool(
                                school
                              )
                            }
                          >
                            {school.active
                              ? "Deactivate"
                              : "Reactivate"}
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                )
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default SchoolManagementPage;
