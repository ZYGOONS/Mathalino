import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentData,
  type DocumentSnapshot,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

export type SupportedGrade =
  | "1"
  | "2";

export interface TeacherSection {
  id: string;
  identity: string;
  key: string;

  teacherId: string;

  grade: SupportedGrade;

  name: string;
  normalizedName: string;

  schoolYear: string;
  yearLabel: string;

  archived: boolean;

  archivedLearnerIds: string[];
}

const MAX_SECTIONS = 200;
const MAX_SECTION_MEMBERS = 450;

const KEY_SEPARATOR = "\u001f";
const IDENTITY_SEPARATOR = "\u001e";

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

function cleanGrade(
  value: unknown
): string {
  const cleaned =
    cleanSectionName(
      String(
        value ?? ""
      )
    );

  const withoutGrade =
    cleaned.replace(
      /^grade\s*/i,
      ""
    );

  const parsed =
    /^[-+]?\d+$/.test(
      withoutGrade
    )
      ? Number(
          withoutGrade
        )
      : Number.NaN;

  return Number.isNaN(
    parsed
  )
    ? withoutGrade
    : String(
        parsed
      );
}

export function normalizeGrade(
  value: unknown
): SupportedGrade | null {
  const grade =
    cleanGrade(
      value
    );

  if (
    grade === "1" ||
    grade === "2"
  ) {
    return grade;
  }

  return null;
}

export function gradeLabel(
  grade: SupportedGrade
): string {
  return `Grade ${grade}`;
}

export function normalizeSectionName(
  value: string
): string {
  return cleanSectionName(
    value
  ).toLowerCase();
}

export function sectionKey(
  grade: unknown,
  name: string
): string {
  return `${cleanGrade(
    grade
  ).toLowerCase()}${KEY_SEPARATOR}${normalizeSectionName(
    name
  )}`;
}

export function sectionIdentity(
  schoolYear: string,
  grade: unknown,
  name: string
): string {
  return `${schoolYear}${IDENTITY_SEPARATOR}${sectionKey(
    grade,
    name
  )}`;
}

export function validSchoolYear(
  value: string
): boolean {
  if (
    !/^[0-9]{4}-[0-9]{4}$/.test(
      value
    )
  ) {
    return false;
  }

  const start =
    Number(
      value.slice(
        0,
        4
      )
    );

  const end =
    Number(
      value.slice(
        -4
      )
    );

  return (
    start >= 2000 &&
    start <= 2199 &&
    end ===
      start + 1
  );
}

export function schoolYearLabel(
  value: string
): string {
  return (
    value.trim() ||
    "School year not set"
  );
}

export function sectionContains(
  section: TeacherSection,
  learnerGrade: unknown,
  learnerSection: string,
  learnerYear: string
): boolean {
  return (
    section.key ===
      sectionKey(
        learnerGrade,
        learnerSection
      ) &&
    section.schoolYear ===
      learnerYear
  );
}

export function canRestoreSectionLearner(
  section: TeacherSection,
  learnerGrade: unknown,
  learnerSection: string,
  learnerYear: string,
  archiveId:
    | string
    | null
): boolean {
  return (
    sectionContains(
      section,
      learnerGrade,
      learnerSection,
      learnerYear
    ) &&
    archiveId ===
      section.identity
  );
}

function requireCurrentTeacher(
  teacherId: string
): void {
  if (
    auth.currentUser?.uid !==
    teacherId
  ) {
    throw new Error(
      "Account changed. Reopen this page."
    );
  }
}

function rawSectionFromValue(
  teacherId: string,
  value: unknown
): TeacherSection | null {
  if (
    !value ||
    typeof value !==
      "object"
  ) {
    return null;
  }

  const data =
    value as Record<
      string,
      unknown
    >;

  const grade =
    normalizeGrade(
      data.grade
    );

  const name =
    cleanSectionName(
      String(
        data.name ?? ""
      )
    );

  if (
    !grade ||
    !name
  ) {
    return null;
  }

  const schoolYear =
    String(
      data.schoolYear ?? ""
    ).trim();

  const key =
    sectionKey(
      grade,
      name
    );

  const identity =
    sectionIdentity(
      schoolYear,
      grade,
      name
    );

  return {
    id:
      identity,

    identity,

    key,

    teacherId,

    grade,

    name,

    normalizedName:
      normalizeSectionName(
        name
      ),

    schoolYear,

    yearLabel:
      schoolYearLabel(
        schoolYear
      ),

    archived:
      data.archived ===
      true,

    archivedLearnerIds:
      Array.isArray(
        data.archivedLearnerIds
      )
        ? data.archivedLearnerIds.filter(
            (
              learnerId
            ): learnerId is string =>
              typeof learnerId ===
              "string"
          )
        : [],
  };
}

function sectionsFromDocument(
  teacherId: string,
  snapshot:
    DocumentSnapshot<DocumentData>,
  includeArchived = false
): TeacherSection[] {
  if (
    !snapshot.exists()
  ) {
    return [];
  }

  const data =
    snapshot.data();

  const rawSections =
    Array.isArray(
      data.sections
    )
      ? data.sections
      : [];

  return rawSections
    .map(
      (
        value
      ) =>
        rawSectionFromValue(
          teacherId,
          value
        )
    )
    .filter(
      (
        section
      ): section is TeacherSection =>
        section !== null &&
        (
          includeArchived ||
          !section.archived
        )
    )
    .sort(
      (
        first,
        second
      ) => {
        const yearComparison =
          first.schoolYear.localeCompare(
            second.schoolYear
          );

        if (
          yearComparison !== 0
        ) {
          return yearComparison;
        }

        const gradeComparison =
          Number(
            first.grade
          ) -
          Number(
            second.grade
          );

        if (
          gradeComparison !== 0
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
}

function registryPayload(
  sections: TeacherSection[],
  revision: number
) {
  return {
    sections:
      sections.map(
        (
          section
        ) => ({
          grade:
            section.grade,

          name:
            section.name,

          schoolYear:
            section.schoolYear,

          archived:
            section.archived,

          archivedLearnerIds:
            section.archivedLearnerIds,
        })
      ),

    revision,

    updatedAt:
      serverTimestamp(),
  };
}

function revisionFromDocument(
  snapshot:
    DocumentSnapshot<DocumentData>
): number {
  const value =
    Number(
      snapshot.data()?.revision ??
        0
    );

  return (
    Number.isInteger(
      value
    ) &&
    value >= 0
  )
    ? value
    : 0;
}

function unfinishedAssignment(
  status: unknown
): boolean {
  return (
    status ===
      "assigned" ||
    status ===
      "in_progress"
  );
}

export function subscribeTeacherSections(
  teacherId: string,
  callback: (
    sections:
      TeacherSection[]
  ) => void,
  onError?: (
    error: Error
  ) => void,
  includeArchived = false
): () => void {
  /*
   * Keep existing callers working.
   *
   * If the shared registry has not been
   * created yet, prepare it automatically.
   */
  void ensureSectionsFromExistingLearners(
    teacherId
  ).catch(
    (
      bootstrapError
    ) => {
      console.error(
        "Could not prepare teacher section registry:",
        bootstrapError
      );

      if (
        bootstrapError instanceof
        Error
      ) {
        onError?.(
          bootstrapError
        );
      }
    }
  );

  const reference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  return onSnapshot(
    reference,
    (
      snapshot
    ) => {
      callback(
        sectionsFromDocument(
          teacherId,
          snapshot,
          includeArchived
        )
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
 * Shared Android/web section registry.
 *
 * teacherSections/{teacherId}
 *
 * If it does not yet exist, bootstrap it
 * from existing learner placements.
 *
 * Old web `sections` documents are also read
 * as a migration source so empty web-created
 * sections are not silently lost.
 *
 * Missing legacy school years remain blank.
 * They are never guessed.
 */
export async function ensureSectionsFromExistingLearners(
  teacherId: string
): Promise<void> {
  requireCurrentTeacher(
    teacherId
  );

  const registryReference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  const existingRegistry =
    await getDocFromServer(
      registryReference
    );

  if (
    existingRegistry.exists()
  ) {
    return;
  }

  const learnersSnapshot =
    await getDocsFromServer(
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

  let legacySectionDocuments:
    Array<{
      data: () =>
        DocumentData;
    }> =
    [];

  try {
    const legacySectionsSnapshot =
      await getDocsFromServer(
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

    legacySectionDocuments =
      legacySectionsSnapshot.docs;
  } catch (
    legacyError
  ) {
    console.warn(
      "Legacy section metadata could not be read during migration:",
      legacyError
    );
  }

  const initialByKey =
    new Map<
      string,
      TeacherSection
    >();

  for (
    const sectionDocument
    of legacySectionDocuments
  ) {
    const data =
      sectionDocument.data();

    const grade =
      normalizeGrade(
        data.grade
      );

    const name =
      cleanSectionName(
        String(
          data.name ?? ""
        )
      );

    if (
      !grade ||
      !name
    ) {
      continue;
    }

    const schoolYear =
      String(
        data.schoolYear ??
          ""
      ).trim();

    const key =
      sectionKey(
        grade,
        name
      );

    if (
      initialByKey.has(
        key
      )
    ) {
      continue;
    }

    const identity =
      sectionIdentity(
        schoolYear,
        grade,
        name
      );

    initialByKey.set(
      key,
      {
        id:
          identity,

        identity,

        key,

        teacherId,

        grade,

        name,

        normalizedName:
          normalizeSectionName(
            name
          ),

        schoolYear,

        yearLabel:
          schoolYearLabel(
            schoolYear
          ),

        archived:
          false,

        archivedLearnerIds:
          [],
      }
    );
  }

  /*
   * Match Android bootstrap behavior:
   * learner-derived legacy sections do not
   * invent a historical school year.
   */
  for (
    const learnerDocument
    of learnersSnapshot.docs
  ) {
    const data =
      learnerDocument.data();

    const grade =
      normalizeGrade(
        data.grade
      );

    const name =
      cleanSectionName(
        String(
          data.section ?? ""
        )
      );

    if (
      !grade ||
      !name
    ) {
      continue;
    }

    const key =
      sectionKey(
        grade,
        name
      );

    if (
      initialByKey.has(
        key
      )
    ) {
      continue;
    }

    const schoolYear =
      "";

    const identity =
      sectionIdentity(
        schoolYear,
        grade,
        name
      );

    initialByKey.set(
      key,
      {
        id:
          identity,

        identity,

        key,

        teacherId,

        grade,

        name,

        normalizedName:
          normalizeSectionName(
            name
          ),

        schoolYear,

        yearLabel:
          schoolYearLabel(
            schoolYear
          ),

        archived:
          false,

        archivedLearnerIds:
          [],
      }
    );
  }

  const initial =
    Array.from(
      initialByKey.values()
    );

  if (
    initial.length >
    MAX_SECTIONS
  ) {
    throw new Error(
      "A maximum of 200 sections is supported."
    );
  }

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      requireCurrentTeacher(
        teacherId
      );

      const current =
        await transaction.get(
          registryReference
        );

      if (
        current.exists()
      ) {
        return;
      }

      transaction.set(
        registryReference,
        registryPayload(
          initial,
          0
        )
      );
    }
  );
}

export async function createTeacherSection(
  teacherId: string,
  grade:
    SupportedGrade,
  name: string,
  schoolYear: string
): Promise<void> {
  requireCurrentTeacher(
    teacherId
  );

  const cleanName =
    cleanSectionName(
      name
    );

  const cleanYear =
    schoolYear.trim();

  if (
    !cleanName ||
    cleanName.length >
      100
  ) {
    throw new Error(
      "Enter a grade and section name (up to 100 characters)."
    );
  }

  if (
    !normalizeGrade(
      grade
    )
  ) {
    throw new Error(
      "Choose Grade 1 or Grade 2."
    );
  }

  if (
    !validSchoolYear(
      cleanYear
    )
  ) {
    throw new Error(
      "Use a school year such as 2026-2027."
    );
  }

  await ensureSectionsFromExistingLearners(
    teacherId
  );

  const reference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  const candidateIdentity =
    sectionIdentity(
      cleanYear,
      grade,
      cleanName
    );

  const candidateKey =
    sectionKey(
      grade,
      cleanName
    );

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      requireCurrentTeacher(
        teacherId
      );

      const registry =
        await transaction.get(
          reference
        );

      const items =
        sectionsFromDocument(
          teacherId,
          registry,
          true
        );

      if (
        items.some(
          (
            section
          ) =>
            section.identity ===
            candidateIdentity
        )
      ) {
        throw new Error(
          "This section already exists in that school year. Check Archived sections too."
        );
      }

      /*
       * Android rule:
       *
       * Only one active normalized
       * Grade + Section name may exist,
       * even across different years.
       */
      if (
        items.some(
          (
            section
          ) =>
            !section.archived &&
            section.key ===
              candidateKey
        )
      ) {
        throw new Error(
          "Archive the existing section with this grade and name before reusing it in a new school year."
        );
      }

      if (
        items.length >=
        MAX_SECTIONS
      ) {
        throw new Error(
          "A maximum of 200 sections is supported."
        );
      }

      const nextSection =
        rawSectionFromValue(
          teacherId,
          {
            grade,

            name:
              cleanName,

            schoolYear:
              cleanYear,

            archived:
              false,

            archivedLearnerIds:
              [],
          }
        );

      if (
        !nextSection
      ) {
        throw new Error(
          "Section details are invalid."
        );
      }

      transaction.set(
        reference,
        registryPayload(
          [
            ...items,
            nextSection,
          ],
          revisionFromDocument(
            registry
          ) + 1
        )
      );
    }
  );
}

export async function renameTeacherSection(
  teacherId: string,
  sectionId: string,
  newName: string,
  schoolYear?: string
): Promise<number> {
  requireCurrentTeacher(
    teacherId
  );

  const reference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  const registry =
    await getDocFromServer(
      reference
    );

  const revision =
    revisionFromDocument(
      registry
    );

  const items =
    sectionsFromDocument(
      teacherId,
      registry,
      true
    );

  const oldSection =
    items.find(
      (
        section
      ) =>
        section.identity ===
        sectionId
    );

  if (
    !oldSection ||
    oldSection.archived
  ) {
    throw new Error(
      "Section changed or archived. Refresh this page."
    );
  }

  const cleanName =
    cleanSectionName(
      newName
    );

  const nextSchoolYear =
    (
      schoolYear ??
      oldSection.schoolYear
    ).trim();

  if (
    !cleanName ||
    cleanName.length >
      100
  ) {
    throw new Error(
      "Enter a section name (up to 100 characters)."
    );
  }

  if (
    !validSchoolYear(
      nextSchoolYear
    )
  ) {
    throw new Error(
      "Use a school year such as 2026-2027."
    );
  }

  const learnersSnapshot =
    await getDocsFromServer(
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

  const members =
    learnersSnapshot.docs.filter(
      (
        learnerDocument
      ) => {
        const data =
          learnerDocument.data();

        return sectionContains(
          oldSection,
          data.grade,
          String(
            data.section ?? ""
          ),
          String(
            data.schoolYear ?? ""
          )
        );
      }
    );

  if (
    members.length >
    MAX_SECTION_MEMBERS
  ) {
    throw new Error(
      "This section is too large to rename in one operation. Move learners into smaller sections first."
    );
  }

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      requireCurrentTeacher(
        teacherId
      );

      const current =
        await transaction.get(
          reference
        );

      if (
        revisionFromDocument(
          current
        ) !==
        revision
      ) {
        throw new Error(
          "Your classes changed. Please try again."
        );
      }

      const currentItems =
        sectionsFromDocument(
          teacherId,
          current,
          true
        );

      const existing =
        currentItems.find(
          (
            section
          ) =>
            section.identity ===
              oldSection.identity &&
            !section.archived
        );

      if (
        !existing
      ) {
        throw new Error(
          "Section changed or archived. Refresh this page."
        );
      }

      /*
       * Re-read every affected learner
       * before any writes.
       */
      const currentMembers:
        DocumentSnapshot<DocumentData>[] =
        [];

      for (
        const member
        of members
      ) {
        currentMembers.push(
          await transaction.get(
            member.ref
          )
        );
      }

      if (
        !currentMembers.every(
          (
            member
          ) =>
            member.exists() &&
            member.data()
              ?.teacherId ===
              teacherId &&
            sectionContains(
              existing,
              member.data()
                ?.grade,
              String(
                member.data()
                  ?.section ??
                  ""
              ),
              String(
                member.data()
                  ?.schoolYear ??
                  ""
              )
            )
        )
      ) {
        throw new Error(
          "Learners changed. Please try again."
        );
      }

      const replacement =
        rawSectionFromValue(
          teacherId,
          {
            grade:
              oldSection.grade,

            name:
              cleanName,

            schoolYear:
              nextSchoolYear,

            archived:
              false,

            archivedLearnerIds:
              oldSection.archivedLearnerIds,
          }
        );

      if (
        !replacement
      ) {
        throw new Error(
          "Section details are invalid."
        );
      }

      if (
        currentItems.some(
          (
            section
          ) =>
            section.identity !==
              oldSection.identity &&
            (
              section.identity ===
                replacement.identity ||
              (
                !section.archived &&
                section.key ===
                  replacement.key
              )
            )
        )
      ) {
        throw new Error(
          "This section already exists."
        );
      }

      transaction.set(
        reference,
        registryPayload(
          [
            ...currentItems.filter(
              (
                section
              ) =>
                section.identity !==
                oldSection.identity
            ),
            replacement,
          ],
          revision + 1
        )
      );

      for (
        const member
        of members
      ) {
        transaction.update(
          member.ref,
          {
            grade:
              replacement.grade,

            section:
              replacement.name,

            schoolYear:
              replacement.schoolYear,

            updatedAt:
              serverTimestamp(),
          }
        );
      }
    }
  );

  return members.length;
}

export async function deleteTeacherSection(
  teacherId: string,
  sectionId: string
): Promise<void> {
  requireCurrentTeacher(
    teacherId
  );

  const reference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  const registry =
    await getDocFromServer(
      reference
    );

  const revision =
    revisionFromDocument(
      registry
    );

  const items =
    sectionsFromDocument(
      teacherId,
      registry,
      true
    );

  const section =
    items.find(
      (
        item
      ) =>
        item.identity ===
        sectionId
    );

  /*
   * Match Android:
   * only active empty sections may
   * be deleted through this action.
   */
  if (
    !section ||
    section.archived
  ) {
    throw new Error(
      "Section changed or archived. Refresh this page."
    );
  }

  const learnersSnapshot =
    await getDocsFromServer(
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

  const members =
    learnersSnapshot.docs.filter(
      (
        learnerDocument
      ) => {
        const data =
          learnerDocument.data();

        return sectionContains(
          section,
          data.grade,
          String(
            data.section ?? ""
          ),
          String(
            data.schoolYear ?? ""
          )
        );
      }
    );

  if (
    members.length > 0
  ) {
    throw new Error(
      "Move all learners, including inactive learners, before deleting this section."
    );
  }

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      requireCurrentTeacher(
        teacherId
      );

      const current =
        await transaction.get(
          reference
        );

      if (
        revisionFromDocument(
          current
        ) !==
        revision
      ) {
        throw new Error(
          "Your classes changed. Please try again."
        );
      }

      const currentItems =
        sectionsFromDocument(
          teacherId,
          current,
          true
        );

      if (
        !currentItems.some(
          (
            item
          ) =>
            item.identity ===
              section.identity &&
            !item.archived
        )
      ) {
        throw new Error(
          "Section changed or archived. Refresh this page."
        );
      }

      transaction.set(
        reference,
        registryPayload(
          currentItems.filter(
            (
              item
            ) =>
              item.identity !==
              section.identity
          ),
          revision + 1
        )
      );
    }
  );
}

export async function setTeacherSectionArchived(
  teacherId: string,
  sectionId: string,
  archived: boolean
): Promise<number> {
  requireCurrentTeacher(
    teacherId
  );

  const reference =
    doc(
      db,
      "teacherSections",
      teacherId
    );

  /*
   * Read registry revision first,
   * exactly like the Android repository.
   */
  const registry =
    await getDocFromServer(
      reference
    );

  const revision =
    revisionFromDocument(
      registry
    );

  const items =
    sectionsFromDocument(
      teacherId,
      registry,
      true
    );

  const section =
    items.find(
      (
        item
      ) =>
        item.identity ===
        sectionId
    );

  if (
    !section ||
    section.archived ===
      archived
  ) {
    throw new Error(
      "Section changed. Refresh this page."
    );
  }

  if (
    !validSchoolYear(
      section.schoolYear
    )
  ) {
    throw new Error(
      "Set the section's school year before archiving."
    );
  }

  const learnersSnapshot =
    await getDocsFromServer(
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

  /*
   * Archive:
   * learner must still belong to the section.
   *
   * Restore:
   * learner must still match the section AND
   * its sectionArchiveId must match this
   * exact archive identity.
   */
  const candidates =
    learnersSnapshot.docs.filter(
      (
        learnerDocument
      ) => {
        const data =
          learnerDocument.data();

        if (
          archived
        ) {
          return sectionContains(
            section,
            data.grade,
            String(
              data.section ?? ""
            ),
            String(
              data.schoolYear ?? ""
            )
          );
        }

        return canRestoreSectionLearner(
          section,
          data.grade,
          String(
            data.section ?? ""
          ),
          String(
            data.schoolYear ?? ""
          ),
          typeof data.sectionArchiveId ===
            "string"
            ? data.sectionArchiveId
            : null
        );
      }
    );

  if (
    candidates.length >
    MAX_SECTION_MEMBERS
  ) {
    throw new Error(
      "This section is too large to archive in one operation. Move learners into smaller sections first."
    );
  }

  /*
   * Android performs a broad unfinished
   * assignment check before starting the
   * transaction.
   */
  if (
    archived
  ) {
    const candidateIds =
      new Set(
        candidates.map(
          (
            learner
          ) =>
            learner.id
        )
      );

    const assignmentsSnapshot =
      await getDocsFromServer(
        query(
          collection(
            db,
            "assignments"
          ),
          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      );

    const hasUnfinished =
      assignmentsSnapshot.docs.some(
        (
          assignmentDocument
        ) => {
          const data =
            assignmentDocument.data();

          return (
            candidateIds.has(
              String(
                data.learnerId ??
                  ""
              )
            ) &&
            unfinishedAssignment(
              data.status
            )
          );
        }
      );

    if (
      hasUnfinished
    ) {
      throw new Error(
        "Finish or cancel this section's unfinished activities before archiving."
      );
    }
  }

  await runTransaction(
    db,
    async (
      transaction
    ) => {
      requireCurrentTeacher(
        teacherId
      );

      const current =
        await transaction.get(
          reference
        );

      if (
        revisionFromDocument(
          current
        ) !==
        revision
      ) {
        throw new Error(
          "Sections changed. Please try again."
        );
      }

      const currentItems =
        sectionsFromDocument(
          teacherId,
          current,
          true
        );

      const existing =
        currentItems.find(
          (
            item
          ) =>
            item.identity ===
            section.identity
        );

      if (
        !existing ||
        existing.archived ===
          archived
      ) {
        throw new Error(
          "Section changed. Refresh this page."
        );
      }

      if (
        !validSchoolYear(
          existing.schoolYear
        )
      ) {
        throw new Error(
          "Set the section's school year before archiving."
        );
      }

      /*
       * Restore is blocked if another
       * active section already uses this
       * Grade + Section name.
       */
      if (
        !archived &&
        currentItems.some(
          (
            item
          ) =>
            !item.archived &&
            item.key ===
              existing.key &&
            item.identity !==
              existing.identity
        )
      ) {
        throw new Error(
          "An active section already uses this grade and name. Rename or archive it before restoring this section."
        );
      }

      /*
       * Re-read candidate learners inside
       * the transaction.
       */
      const members:
        DocumentSnapshot<DocumentData>[] =
        [];

      for (
        const candidate
        of candidates
      ) {
        members.push(
          await transaction.get(
            candidate.ref
          )
        );
      }

      const membersStillValid =
        members.every(
          (
            member
          ) => {
            if (
              !member.exists() ||
              member.data()
                ?.teacherId !==
                teacherId
            ) {
              return false;
            }

            const data =
              member.data();

            if (
              archived
            ) {
              return sectionContains(
                existing,
                data.grade,
                String(
                  data.section ?? ""
                ),
                String(
                  data.schoolYear ??
                    ""
                )
              );
            }

            return canRestoreSectionLearner(
              existing,
              data.grade,
              String(
                data.section ?? ""
              ),
              String(
                data.schoolYear ?? ""
              ),
              typeof data.sectionArchiveId ===
                "string"
                ? data.sectionArchiveId
                : null
            );
          }
        );

      if (
        !membersStillValid
      ) {
        throw new Error(
          "Learners moved. Please try again."
        );
      }

      /*
       * Re-check active assignment/session
       * references inside the transaction.
       */
      if (
        archived
      ) {
        for (
          const member
          of members
        ) {
          const data =
            member.data();

          const activeAssignmentId =
            typeof data
              ?.activeAssignmentId ===
              "string" &&
            data.activeAssignmentId.trim()
              ? data.activeAssignmentId
              : null;

          const activeSessionId =
            typeof data
              ?.activeSessionId ===
              "string" &&
            data.activeSessionId.trim()
              ? data.activeSessionId
              : null;

          const assignment =
            activeAssignmentId
              ? await transaction.get(
                  doc(
                    db,
                    "assignments",
                    activeAssignmentId
                  )
                )
              : null;

          const session =
            activeSessionId
              ? await transaction.get(
                  doc(
                    db,
                    "liveSessions",
                    activeSessionId
                  )
                )
              : null;

          if (
            unfinishedAssignment(
              assignment
                ?.data()
                ?.status
            ) ||
            session
              ?.data()
              ?.status ===
              "active"
          ) {
            throw new Error(
              "Finish or cancel the learners' active activities before archiving."
            );
          }
        }
      }

      const nextArchivedLearnerIds =
        archived
          ? Array.from(
              new Set([
                ...existing.archivedLearnerIds,
                ...members.map(
                  (
                    member
                  ) =>
                    member.id
                ),
              ])
            )
          : existing.archivedLearnerIds;

      const replacement:
        TeacherSection =
        {
          ...existing,

          archived,

          archivedLearnerIds:
            nextArchivedLearnerIds,
        };

      transaction.set(
        reference,
        registryPayload(
          currentItems.map(
            (
              item
            ) =>
              item.identity ===
              existing.identity
                ? replacement
                : item
          ),
          revision + 1
        )
      );

      /*
       * Archive saves the previous status.
       *
       * Restore returns only eligible learners
       * to their individual prior status.
       */
      for (
        const member
        of members
      ) {
        const data =
          member.data();

        if (
          archived
        ) {
          transaction.update(
            member.ref,
            {
              status:
                "archived",

              sectionArchiveId:
                existing.identity,

              preArchiveStatus:
                String(
                  data?.status ??
                    "active"
                ),

              updatedAt:
                serverTimestamp(),
            }
          );
        } else {
          transaction.update(
            member.ref,
            {
              status:
                String(
                  data
                    ?.preArchiveStatus ??
                    "active"
                ),

              sectionArchiveId:
                null,

              preArchiveStatus:
                null,

              updatedAt:
                serverTimestamp(),
            }
          );
        }
      }
    }
  );

  return candidates.length;
}