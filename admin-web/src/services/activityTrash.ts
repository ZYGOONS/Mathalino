import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

const TRASH_RETENTION_DAYS =
  30;

function unfinishedStatus(
  status: unknown
): boolean {
  const normalized =
    String(
      status ?? ""
    )
      .trim()
      .toLowerCase();

  return (
    normalized ===
      "assigned" ||
    normalized ===
      "in_progress"
  );
}

async function requireOwnedActivity(
  activityId: string
) {
  const user =
    auth.currentUser;

  if (!user) {
    throw new Error(
      "Your session has expired."
    );
  }

  const reference =
    doc(
      db,
      "activities",
      activityId
    );

  const snapshot =
    await getDoc(
      reference
    );

  if (!snapshot.exists()) {
    throw new Error(
      "Activity was not found."
    );
  }

  const data =
    snapshot.data();

  if (
    data.teacherId !==
    user.uid
  ) {
    throw new Error(
      "This activity does not belong to your account."
    );
  }

  return {
    user,
    reference,
    snapshot,
    data,
  };
}

async function hasUnfinishedAssignments(
  teacherId: string,
  activityId: string
): Promise<boolean> {
  const snapshot =
    await getDocs(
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

  return snapshot.docs.some(
    (
      assignmentDocument
    ) => {
      const data =
        assignmentDocument.data();

      return (
        data.activityId ===
          activityId &&
        unfinishedStatus(
          data.status
        )
      );
    }
  );
}

/*
 * =========================
 * MOVE TO / RESTORE TRASH
 * =========================
 */

export async function setActivityTrashed(
  activityId: string,
  trash: boolean
): Promise<void> {
  const {
    user,
    reference,
  } =
    await requireOwnedActivity(
      activityId
    );

  /*
   * Activities with unfinished
   * assignments stay protected.
   */
  if (trash) {
    const protectedActivity =
      await hasUnfinishedAssignments(
        user.uid,
        activityId
      );

    if (
      protectedActivity
    ) {
      throw new Error(
        "This activity has unfinished assignments. Finish or cancel them before moving the activity to Trash."
      );
    }
  }

  await updateDoc(
    reference,
    {
      trashed:
        trash,

      trashedAt:
        trash
          ? serverTimestamp()
          : null,

      updatedAt:
        serverTimestamp(),
    }
  );
}

/*
 * =========================
 * PERMANENT DELETE
 * =========================
 */

export async function permanentlyDeleteActivity(
  activityId: string
): Promise<void> {
  const {
    user,
    reference,
    data,
  } =
    await requireOwnedActivity(
      activityId
    );

  if (
    data.trashed !==
    true
  ) {
    throw new Error(
      "Move the activity to Trash before removing it permanently."
    );
  }

  const protectedActivity =
    await hasUnfinishedAssignments(
      user.uid,
      activityId
    );

  if (
    protectedActivity
  ) {
    throw new Error(
      "This activity still has unfinished assignments and cannot be removed permanently."
    );
  }

  /*
   * Only the activity document
   * is removed.
   *
   * Assignment, session, result,
   * and recommendation history
   * documents are not deleted.
   */
  await deleteDoc(
    reference
  );
}

/*
 * =========================
 * 30-DAY APP CLEANUP
 * =========================
 */

export interface TrashCleanupResult {
  deleted: number;
  protected: number;
  initialized: number;
}

function timestampMilliseconds(
  value: unknown
): number | null {
  if (
    value &&
    typeof value ===
      "object" &&
    "toDate" in value &&
    typeof (
      value as Timestamp
    ).toDate ===
      "function"
  ) {
    return (
      value as Timestamp
    )
      .toDate()
      .getTime();
  }

  return null;
}

export async function cleanupExpiredTrashedActivities(
  teacherId: string
): Promise<TrashCleanupResult> {
  const user =
    auth.currentUser;

  if (
    !user ||
    user.uid !==
      teacherId
  ) {
    throw new Error(
      "Teacher session is unavailable."
    );
  }

  const [
    activitiesSnapshot,
    assignmentsSnapshot,
  ] =
    await Promise.all([
      getDocs(
        query(
          collection(
            db,
            "activities"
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
            "assignments"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        )
      ),
    ]);

  const unfinishedActivityIds =
    new Set<string>();

  assignmentsSnapshot.docs.forEach(
    (
      assignmentDocument
    ) => {
      const data =
        assignmentDocument.data();

      if (
        unfinishedStatus(
          data.status
        ) &&
        typeof data.activityId ===
          "string"
      ) {
        unfinishedActivityIds.add(
          data.activityId
        );
      }
    }
  );

  const cutoff =
    Date.now() -
    TRASH_RETENTION_DAYS *
      24 *
      60 *
      60 *
      1000;

  const batch =
    writeBatch(
      db
    );

  let operations =
    0;

  const result:
    TrashCleanupResult = {
    deleted:
      0,

    protected:
      0,

    initialized:
      0,
  };

  activitiesSnapshot.docs.forEach(
    (
      activityDocument
    ) => {
      const data =
        activityDocument.data();

      if (
        data.trashed !==
        true
      ) {
        return;
      }

      const trashedAt =
        timestampMilliseconds(
          data.trashedAt
        );

      /*
       * Older Trash records may not
       * yet have trashedAt.
       *
       * Start their 30-day period now
       * instead of deleting them based
       * on an unrelated old timestamp.
       */
      if (
        trashedAt ===
        null
      ) {
        batch.update(
          activityDocument.ref,
          {
            trashedAt:
              serverTimestamp(),

            updatedAt:
              serverTimestamp(),
          }
        );

        operations +=
          1;

        result.initialized +=
          1;

        return;
      }

      if (
        trashedAt >
        cutoff
      ) {
        return;
      }

      if (
        unfinishedActivityIds.has(
          activityDocument.id
        )
      ) {
        result.protected +=
          1;

        return;
      }

      /*
       * No cascade delete:
       * historical assignments/results
       * remain stored.
       */
      batch.delete(
        activityDocument.ref
      );

      operations +=
        1;

      result.deleted +=
        1;
    }
  );

  if (
    operations >
    0
  ) {
    await batch.commit();
  }

  return result;
}