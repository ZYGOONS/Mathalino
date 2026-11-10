import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";

import {
  db,
} from "../firebase/firebase";

export type SupportedGrade =
  | "1"
  | "2";

export interface TeacherSection {
  id: string;

  teacherId: string;

  grade:
    SupportedGrade;

  name: string;

  normalizedName:
    string;
}

export function normalizeGrade(
  value: unknown
): SupportedGrade | null {
  const normalized =
    String(
      value ?? ""
    )
      .trim()
      .toLowerCase();

  if (
    normalized === "1" ||
    normalized === "grade 1" ||
    normalized === "grade1"
  ) {
    return "1";
  }

  if (
    normalized === "2" ||
    normalized === "grade 2" ||
    normalized === "grade2"
  ) {
    return "2";
  }

  return null;
}

export function gradeLabel(
  grade:
    SupportedGrade
): string {
  return `Grade ${grade}`;
}

export function cleanSectionName(
  value: string
): string {
  return value
    .trim()
    .replace(
      /\s+/g,
      " "
    );
}

export function normalizeSectionName(
  value: string
): string {
  return cleanSectionName(
    value
  ).toLocaleLowerCase();
}

function mapSection(
  id: string,
  data:
    Record<
      string,
      unknown
    >
): TeacherSection | null {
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

  if (
    !grade ||
    !name
  ) {
    return null;
  }

  return {
    id,

    teacherId:
      String(
        data.teacherId ??
          ""
      ),

    grade,

    name,

    normalizedName:
      normalizeSectionName(
        String(
          data.normalizedName ??
            name
        )
      ),
  };
}

export function subscribeTeacherSections(
  teacherId: string,
  callback: (
    sections:
      TeacherSection[]
  ) => void,
  onError?: (
    error: Error
  ) => void
): () => void {
  const sectionsQuery =
    query(
      collection(
        db,
        "sections"
      ),

      where(
        "teacherId",
        "==",
        teacherId
      )
    );

  return onSnapshot(
    sectionsQuery,
    (
      snapshot
    ) => {
      const sections =
        snapshot.docs
          .map(
            (
              sectionDocument
            ) =>
              mapSection(
                sectionDocument.id,
                sectionDocument.data()
              )
          )
          .filter(
            (
              section
            ):
              section is
                TeacherSection =>
              section !==
              null
          )
          .sort(
            (
              first,
              second
            ) => {
              const gradeComparison =
                Number(
                  first.grade
                ) -
                Number(
                  second.grade
                );

              if (
                gradeComparison !==
                0
              ) {
                return gradeComparison;
              }

              return first.name.localeCompare(
                second.name,
                undefined,
                {
                  numeric: true,
                  sensitivity:
                    "base",
                }
              );
            }
          );

      callback(
        sections
      );
    },
    (
      snapshotError
    ) => {
      console.error(
        "Could not load teacher sections:",
        snapshotError
      );

      onError?.(
        snapshotError
      );
    }
  );
}

/*
 * Existing learner documents stay untouched.
 *
 * This only creates section metadata for
 * existing Grade 1 / Grade 2 learner sections
 * that do not yet have a section document.
 */
export async function ensureSectionsFromExistingLearners(
  teacherId: string
): Promise<void> {
  const [
    sectionsSnapshot,
    learnersSnapshot,
  ] =
    await Promise.all([
      getDocs(
        query(
          collection(
            db,
            "sections"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      ),

      getDocs(
        query(
          collection(
            db,
            "learners"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      ),
    ]);

  const existingKeys =
    new Set<string>();

  sectionsSnapshot.docs.forEach(
    (
      sectionDocument
    ) => {
      const data =
        sectionDocument.data();

      const grade =
        normalizeGrade(
          data.grade
        );

      const name =
        normalizeSectionName(
          String(
            data.name ??
              ""
          )
        );

      if (
        grade &&
        name
      ) {
        existingKeys.add(
          `${grade}::${name}`
        );
      }
    }
  );

  const missingSections =
    new Map<
      string,
      {
        grade:
          SupportedGrade;

        name: string;
      }
    >();

  learnersSnapshot.docs.forEach(
    (
      learnerDocument
    ) => {
      const data =
        learnerDocument.data();

      const grade =
        normalizeGrade(
          data.grade
        );

      const name =
        cleanSectionName(
          String(
            data.section ??
              ""
          )
        );

      if (
        !grade ||
        !name
      ) {
        return;
      }

      const normalizedName =
        normalizeSectionName(
          name
        );

      const key =
        `${grade}::${normalizedName}`;

      if (
        existingKeys.has(
          key
        )
      ) {
        return;
      }

      if (
        !missingSections.has(
          key
        )
      ) {
        missingSections.set(
          key,
          {
            grade,
            name,
          }
        );
      }
    }
  );

  if (
    missingSections.size ===
    0
  ) {
    return;
  }

  const batch =
    writeBatch(
      db
    );

  missingSections.forEach(
    (
      section
    ) => {
      const reference =
        doc(
          collection(
            db,
            "sections"
          )
        );

      batch.set(
        reference,
        {
          teacherId,

          grade:
            section.grade,

          name:
            section.name,

          normalizedName:
            normalizeSectionName(
              section.name
            ),

          createdAt:
            serverTimestamp(),

          updatedAt:
            serverTimestamp(),
        }
      );
    }
  );

  await batch.commit();
}

export async function createTeacherSection(
  teacherId: string,
  grade:
    SupportedGrade,
  name: string
): Promise<void> {
  const cleanName =
    cleanSectionName(
      name
    );

  if (
    !cleanName
  ) {
    throw new Error(
      "Section name is required."
    );
  }

  if (
    cleanName.length >
    50
  ) {
    throw new Error(
      "Section name must be 50 characters or less."
    );
  }

  const normalizedName =
    normalizeSectionName(
      cleanName
    );

  const sectionsSnapshot =
    await getDocs(
      query(
        collection(
          db,
          "sections"
        ),

        where(
          "teacherId",
          "==",
          teacherId
        )
      )
    );

  const duplicate =
    sectionsSnapshot.docs.some(
      (
        sectionDocument
      ) => {
        const data =
          sectionDocument.data();

        return (
          normalizeGrade(
            data.grade
          ) ===
            grade &&
          normalizeSectionName(
            String(
              data.name ??
                ""
            )
          ) ===
            normalizedName
        );
      }
    );

  if (
    duplicate
  ) {
    throw new Error(
      `${gradeLabel(
        grade
      )} already has a section named "${cleanName}".`
    );
  }

  await addDoc(
    collection(
      db,
      "sections"
    ),
    {
      teacherId,

      grade,

      name:
        cleanName,

      normalizedName,

      createdAt:
        serverTimestamp(),

      updatedAt:
        serverTimestamp(),
    }
  );
}

export async function renameTeacherSection(
  teacherId: string,
  sectionId: string,
  newName: string
): Promise<number> {
  const cleanName =
    cleanSectionName(
      newName
    );

  if (
    !cleanName
  ) {
    throw new Error(
      "Section name is required."
    );
  }

  if (
    cleanName.length >
    50
  ) {
    throw new Error(
      "Section name must be 50 characters or less."
    );
  }

  const sectionReference =
    doc(
      db,
      "sections",
      sectionId
    );

  const sectionSnapshot =
    await getDoc(
      sectionReference
    );

  if (
    !sectionSnapshot.exists()
  ) {
    throw new Error(
      "Section was not found."
    );
  }

  const sectionData =
    sectionSnapshot.data();

  if (
    sectionData.teacherId !==
    teacherId
  ) {
    throw new Error(
      "You cannot modify this section."
    );
  }

  const grade =
    normalizeGrade(
      sectionData.grade
    );

  if (
    !grade
  ) {
    throw new Error(
      "This section has an unsupported grade."
    );
  }

  const previousName =
    cleanSectionName(
      String(
        sectionData.name ??
          ""
      )
    );

  const previousNormalizedName =
    normalizeSectionName(
      previousName
    );

  const newNormalizedName =
    normalizeSectionName(
      cleanName
    );

  if (
    previousNormalizedName ===
    newNormalizedName &&
    previousName ===
    cleanName
  ) {
    return 0;
  }

  const [
    sectionsSnapshot,
    learnersSnapshot,
  ] =
    await Promise.all([
      getDocs(
        query(
          collection(
            db,
            "sections"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      ),

      getDocs(
        query(
          collection(
            db,
            "learners"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      ),
    ]);

  const duplicate =
    sectionsSnapshot.docs.some(
      (
        sectionDocument
      ) => {
        if (
          sectionDocument.id ===
          sectionId
        ) {
          return false;
        }

        const data =
          sectionDocument.data();

        return (
          normalizeGrade(
            data.grade
          ) ===
            grade &&
          normalizeSectionName(
            String(
              data.name ??
                ""
            )
          ) ===
            newNormalizedName
        );
      }
    );

  if (
    duplicate
  ) {
    throw new Error(
      `${gradeLabel(
        grade
      )} already has a section named "${cleanName}".`
    );
  }

  const matchingLearners =
    learnersSnapshot.docs.filter(
      (
        learnerDocument
      ) => {
        const data =
          learnerDocument.data();

        return (
          normalizeGrade(
            data.grade
          ) ===
            grade &&
          normalizeSectionName(
            String(
              data.section ??
                ""
            )
          ) ===
            previousNormalizedName
        );
      }
    );

  const batch =
    writeBatch(
      db
    );

  batch.update(
    sectionReference,
    {
      name:
        cleanName,

      normalizedName:
        newNormalizedName,

      updatedAt:
        serverTimestamp(),
    }
  );

  matchingLearners.forEach(
    (
      learnerDocument
    ) => {
      batch.update(
        learnerDocument.ref,
        {
          section:
            cleanName,

          updatedAt:
            serverTimestamp(),
        }
      );
    }
  );

  await batch.commit();

  return matchingLearners.length;
}

export async function deleteTeacherSection(
  teacherId: string,
  sectionId: string
): Promise<void> {
  const sectionReference =
    doc(
      db,
      "sections",
      sectionId
    );

  const sectionSnapshot =
    await getDoc(
      sectionReference
    );

  if (
    !sectionSnapshot.exists()
  ) {
    throw new Error(
      "Section was not found."
    );
  }

  const sectionData =
    sectionSnapshot.data();

  if (
    sectionData.teacherId !==
    teacherId
  ) {
    throw new Error(
      "You cannot delete this section."
    );
  }

  const grade =
    normalizeGrade(
      sectionData.grade
    );

  const sectionName =
    normalizeSectionName(
      String(
        sectionData.name ??
          ""
      )
    );

  if (
    !grade ||
    !sectionName
  ) {
    throw new Error(
      "This section is invalid."
    );
  }

  const learnersSnapshot =
    await getDocs(
      query(
        collection(
          db,
          "learners"
        ),

        where(
          "teacherId",
          "==",
          teacherId
        )
      )
    );

  const containsLearners =
    learnersSnapshot.docs.some(
      (
        learnerDocument
      ) => {
        const data =
          learnerDocument.data();

        return (
          normalizeGrade(
            data.grade
          ) ===
            grade &&
          normalizeSectionName(
            String(
              data.section ??
                ""
            )
          ) ===
            sectionName
        );
      }
    );

  if (
    containsLearners
  ) {
    throw new Error(
      "This section cannot be deleted because it still contains learners."
    );
  }

  await deleteDoc(
    sectionReference
  );
}