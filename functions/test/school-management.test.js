const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('school management: public active reads and admin-only writes', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
  } = require('@firebase/rules-unit-testing');
  const {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    serverTimestamp,
    setDoc,
    updateDoc,
    where,
  } = require('firebase/firestore');

  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const env = await initializeTestEnvironment({
    projectId: 'demo-school-management',
    firestore: {
      host,
      port: Number(port),
      rules: readFileSync(join(__dirname, '../../firestore.rules'), 'utf8'),
    },
  });

  try {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/admin'), {
        uid: 'admin',
        role: 'admin',
      });
      await setDoc(doc(ctx.firestore(), 'users/teacher'), {
        uid: 'teacher',
        role: 'teacher',
      });
      await setDoc(doc(ctx.firestore(), 'teacherApplications/teacher'), {
        teacherId: 'teacher',
        status: 'approved',
      });
      await setDoc(doc(ctx.firestore(), 'schools/existing-active'), {
        name: 'Existing Active School',
        normalizedName: 'existing active school',
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await setDoc(doc(ctx.firestore(), 'schools/existing-inactive'), {
        name: 'Existing Inactive School',
        normalizedName: 'existing inactive school',
        active: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    const publicDb = env.unauthenticatedContext().firestore();
    const adminDb = env.authenticatedContext('admin').firestore();
    const teacherDb = env.authenticatedContext('teacher').firestore();

    await assertSucceeds(getDoc(doc(publicDb, 'schools/existing-active')));
    await assertFails(getDoc(doc(publicDb, 'schools/existing-inactive')));
    await assertSucceeds(getDocs(query(
      collection(publicDb, 'schools'),
      where('active', '==', true),
    )));
    await assertFails(getDocs(collection(publicDb, 'schools')));

    await assertSucceeds(setDoc(doc(adminDb, 'schools/new-school'), {
      name: 'Basak Elementary School',
      normalizedName: 'basak elementary school',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    await assertFails(setDoc(doc(teacherDb, 'schools/teacher-created'), {
      name: 'Teacher Created School',
      normalizedName: 'teacher created school',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    await assertSucceeds(updateDoc(doc(adminDb, 'schools/new-school'), {
      active: false,
      updatedAt: serverTimestamp(),
    }));
  } finally {
    await env.cleanup();
  }
});
