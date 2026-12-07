const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('teacher verification: submission, review, access and resubmission', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, serverTimestamp, runTransaction } = require('firebase/firestore');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const env = await initializeTestEnvironment({ projectId: 'demo-teacher-verification', firestore: {
    host, port: Number(port), rules: readFileSync(join(__dirname, '../../firestore.rules'), 'utf8')
  }});
  try {
    await env.withSecurityRulesDisabled(async ctx => {
      for (const [uid, role] of [['t','teacher'],['other','teacher'],['admin','admin'],['g','guardian']])
        await setDoc(doc(ctx.firestore(), 'users/' + uid), { uid, role });
      await setDoc(doc(ctx.firestore(),'guardianRequests/legacy'),{teacherId:'t',guardianId:'g',status:'pending'});
      await setDoc(doc(ctx.firestore(),'guardianLinks/legacy'),{teacherId:'t',guardianId:'g',status:'active'});
    });
    const db = env.authenticatedContext('t').firestore();
    const admin = env.authenticatedContext('admin').firestore();
    const ref = doc(db, 'teacherApplications/t');
    const adminRef = doc(admin, 'teacherApplications/t');
    const payload = () => ({teacherId:'t',schoolName:'Test school',documentType:'teacher_id',assetId:'test-asset',
      publicId:'test-public-id',resourceType:'image',deliveryType:'authenticated',format:'png',bytes:100,
      version:1,cloudName:'dvbumydsb',status:'pending',submittedAt:serverTimestamp(),submissionNumber:1,
      reviewedAt:null,reviewedBy:null,rejectionReason:''});
    const review = (status, reason='') => ({status,reviewedAt:serverTimestamp(),reviewedBy:'admin',rejectionReason:reason});
    await assertSucceeds(getDoc(ref)); // missing self application is readable for registration recovery
    await assertFails(setDoc(doc(db,'activities/no-approval'),{teacherId:'t',questionCount:5}));
    await assertFails(setDoc(ref,{...payload(),status:'approved'}));
    await assertFails(setDoc(ref,{...payload(),secure_url:'https://do-not-store'}));
    await assertFails(setDoc(ref,{...payload(),deliveryType:'upload'}));
    await assertFails(setDoc(ref,{...payload(),bytes:5242881}));
    await assertFails(setDoc(ref,{...payload(),reviewedBy:'admin'}));
    await assertSucceeds(setDoc(ref,payload()));
    await assertFails(getDoc(doc(env.authenticatedContext('other').firestore(),'teacherApplications/t')));
    await assertFails(getDocs(collection(db,'teacherApplications')));
    await assertSucceeds(getDocs(collection(admin,'teacherApplications')));
    await assertFails(updateDoc(ref,review('approved')));
    await assertFails(updateDoc(doc(db,'users/t'),{role:'admin'}));
    await assertFails(updateDoc(ref,{publicId:'replacement'}));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(doc(db,'sections/pending'),{teacherId:'t'}));
    await assertFails(getDoc(doc(db,'guardianRequests/legacy')));
    await assertFails(deleteDoc(doc(db,'guardianRequests/legacy')));
    await assertFails(getDoc(doc(db,'guardianLinks/legacy')));
    await assertFails(getDocs(collection(db,'boardQrTokens')));
    await assertFails(updateDoc(adminRef,review('rejected','   ')));
    await assertFails(updateDoc(adminRef,{...review('approved'),publicId:'tampered'}));
    await assertSucceeds(updateDoc(adminRef,review('rejected','Please use a clearer document.')));
    await assertFails(setDoc(ref,{...payload(),submissionNumber:2})); // must use a fresh asset
    await assertSucceeds(setDoc(ref,{...payload(),submissionNumber:2,assetId:'replacement-asset'}));
    await assertSucceeds(runTransaction(admin,async tx=>{
      const application=await tx.get(adminRef);
      if(application.data().status!=='pending'||application.data().submissionNumber!==2) throw Error('stale');
      tx.update(adminRef,review('approved'));
    }));
    await assertSucceeds(setDoc(doc(db,'activities/approved'),{teacherId:'t',questionCount:5}));
    await assertSucceeds(setDoc(doc(db,'sections/approved'),{teacherId:'t'}));
    await assertFails(setDoc(ref,{...payload(),submissionNumber:3,assetId:'another'}));
    await assertFails(updateDoc(adminRef,review('rejected','Stale review')));
    await assertFails(setDoc(doc(env.authenticatedContext('g').firestore(),'teacherApplications/g'),{...payload(),teacherId:'g'}));
    // Trusted accounts must be seeded; UID alone is not a bypass.
    const trusted='hFuy2hM8ruRadpfJGWyuDxgfprR2';
    await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users/'+trusted),{uid:trusted,role:'teacher'}));
    const trustedDb=env.authenticatedContext(trusted).firestore();
    await assertFails(setDoc(doc(trustedDb,'sections/trusted'),{teacherId:trusted}));
    await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'teacherApplications/'+trusted),{teacherId:trusted,status:'approved',approvalSource:'existing_teacher'}));
    await assertSucceeds(setDoc(doc(trustedDb,'sections/trusted'),{teacherId:trusted}));
    // Combined registration can read missing own records and create the profile first.
    const registrationDb = env.authenticatedContext('newTeacher').firestore();
    const newProfile = doc(registrationDb,'users/newTeacher');
    const newApplication = doc(registrationDb,'teacherApplications/newTeacher');
    await assertSucceeds(runTransaction(registrationDb, async tx => {
      const profile = await tx.get(newProfile);
      const application = await tx.get(newApplication);
      if (!profile.exists()) tx.set(newProfile,{uid:'newTeacher',role:'teacher',school:'Test school'});
      return application.data()?.status;
    }));
    await assertSucceeds(setDoc(newApplication,{...payload(),teacherId:'newTeacher'}));
    // Reopening/retrying sees pending; it must not overwrite the profile/application.
    await assertSucceeds(runTransaction(registrationDb, async tx => {
      const profile = await tx.get(newProfile);
      const application = await tx.get(newApplication);
      if (profile.data().role !== 'teacher' || application.data().status !== 'pending') throw Error('bad recovery');
    }));
  } finally { await env.cleanup(); }
});
