/**
 * Tries firestore.rules against the Firestore emulator, with the documents the
 * app writes and the ones it must never accept: npm run check:rules (needs Java 21)
 */
import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getCountFromServer, getDoc, getDocs, getFirestore, increment, query,
  serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';

setLogLevel('silent');
// Set by `firebase emulators:exec`
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':');
function connect(name, mockUserToken) {
  const db = getFirestore(initializeApp({ projectId: 'demo-parkfree', apiKey: 'demo' }, name));
  connectFirestoreEmulator(db, host, Number(port), mockUserToken ? { mockUserToken } : {});
  return db;
}
const user = (sub, provider) => connect(sub, { sub, firebase: { sign_in_provider: provider, identities: {} } });
const alice = user('alice', 'anonymous');
const bob = user('bob', 'anonymous');
const carol = user('carol', 'google.com');
const dave = user('dave', 'password');
const nobody = connect('nobody');
const admin = connect('admin', 'owner');

let failures = 0;
async function check(expected, name, promise) {
  const result = await promise.then(() => 'allowed', err => (err.code === 'permission-denied' ? 'refused' : String(err)));
  if (result !== expected) failures++;
  console.log(`${result === expected ? 'ok  ' : 'FAIL'} ${name}: ${result}`);
}
const allowed = (name, promise) => check('allowed', name, promise);
const refused = (name, promise) => check('refused', name, promise);

const sha = text => createHash('sha256').update(text).digest('hex');
const at = { lat: 45.41234, lng: -75.69876 };
const near = uid => sha(`${uid}_${Math.floor(at.lat * 100)}:${Math.floor(at.lng * 100)}`);
const inHours = hours => Timestamp.fromMillis(Date.now() + hours * 3_600_000);
const run = Date.now();
const id = name => `${name}_${run}`;

const session = (userId, spotId, extra = {}) => ({
  record: { road: 'Bank St', city: 'Ottawa', kind: 'street' }, spotId, userId, ...at, startTime: serverTimestamp(),
  endTime: null, active: true, leaveBy: inHours(3), spotType: 'street', spotCity: 'Ottawa', label: 'Bank St',
  hitLimit: false, ...extra,
});
const hold = (occupiedBy, extra = {}) => ({
  occupied: true, occupiedSince: serverTimestamp(), occupiedBy, occupiedUntil: inHours(3), ...extra,
});

const street = id('street');
await allowed('start parking', setDoc(doc(alice, 'sessions', id('a1')), session('alice', street)));
await refused('parking as someone else', setDoc(doc(bob, 'sessions', id('x1')), session('alice', street)));
await refused('parking with a made-up start time', setDoc(doc(alice, 'sessions', id('x2')), session('alice', street, { startTime: inHours(-5) })));
await refused('parking with unknown fields', setDoc(doc(alice, 'sessions', id('x3')), session('alice', street, { extra: 1 })));
await refused("reading another driver's session", getDoc(doc(bob, 'sessions', id('a1'))));

const spot = db => doc(db, 'spots', street);
await refused("holding a spot with another driver's session", setDoc(spot(bob), hold(id('a1'))));
await refused('holding a spot for 26 hours', setDoc(spot(alice), hold(id('a1'), { occupiedUntil: inHours(26) })));
await refused('extra fields on a spot', setDoc(spot(alice), hold(id('a1'), { feeRequired: true })));
await refused('one session holding a second spot', setDoc(doc(alice, 'spots', id('other')), hold(id('a1'))));
await allowed('showing the spot as taken', setDoc(spot(alice), hold(id('a1'))));
await allowed('seeing taken spots', getDocs(query(collection(nobody, 'spots'), where('occupiedUntil', '>', Timestamp.now()))));
await allowed('another driver parks there too', setDoc(doc(bob, 'sessions', id('b1')), session('bob', street)));
await refused('taking over a held spot', setDoc(spot(bob), hold(id('b1'))));
await refused("freeing another driver's spot", deleteDoc(spot(bob)));
await refused('moving a session afterwards', updateDoc(doc(alice, 'sessions', id('a1')), { lat: 45 }));
await allowed('leaving', updateDoc(doc(alice, 'sessions', id('a1')), { endTime: serverTimestamp(), active: false, hitLimit: false }));
await allowed('freeing the spot after leaving', deleteDoc(spot(alice)));
await allowed('the next driver takes it', setDoc(spot(bob), hold(id('b1'))));

const old = id('old');
await setDoc(doc(admin, 'spots', old), { occupied: true, occupiedBy: 'someone', occupiedUntil: inHours(-1), feeRequired: false });
await setDoc(doc(alice, 'sessions', id('a2')), session('alice', old));
await allowed('taking a spot whose old hold ran out', setDoc(doc(alice, 'spots', old), hold(id('a2'))));

const lot = id('lot');
const marker = { startedAt: serverTimestamp(), until: inHours(3) };
await setDoc(doc(alice, 'sessions', id('a3')), session('alice', lot, { spotType: 'lot' }));
await allowed('counting as parked in a lot', setDoc(doc(alice, 'spotOccupants', lot, 'users', id('a3')), marker));
await refused('forging a second car in a lot', setDoc(doc(alice, 'spotOccupants', lot, 'users', id('fake')), marker));
await refused("removing another driver's car", deleteDoc(doc(bob, 'spotOccupants', lot, 'users', id('a3'))));
await allowed('leaving a lot', deleteDoc(doc(alice, 'spotOccupants', lot, 'users', id('a3'))));

const full = (db, reportId, extra = {}) => setDoc(doc(db, 'occupancyReports', reportId), { spotId: lot, reportedAt: serverTimestamp(), ...extra });
await allowed('"this spot is full"', full(alice, sha(`alice_${lot}`)));
await allowed('the same again later', full(alice, sha(`alice_${lot}`)));
await refused('a second report under another id', full(alice, sha(`bob_${lot}`)));
await refused('a report with a user id in it', full(bob, sha(`bob_${lot}`), { userId: 'bob' }));

const suggestion = (extra = {}) => ({
  ...at, type: 'street', notes: '', timeRestrictions: null, city: 'Ottawa', by: near('alice'),
  createdAt: serverTimestamp(), verified: false, ...extra,
});
await allowed('suggesting a spot', setDoc(doc(alice, 'user_spots', id('u1')), suggestion()));
await refused('verifying your own spot', setDoc(doc(alice, 'user_spots', id('u2')), suggestion({ verified: true })));
await refused('an endless note', setDoc(doc(alice, 'user_spots', id('u3')), suggestion({ notes: 'x'.repeat(1001) })));
await refused('reading an unverified spot', getDoc(doc(bob, 'user_spots', id('u1'))));
await allowed('reading verified spots', getDocs(query(collection(nobody, 'user_spots'), where('verified', '==', true))));

const correction = (extra = {}) => ({
  kind: 'street', road: null, ...at, shouldBe: 'paid', by: near('alice'), createdAt: serverTimestamp(), ...extra,
});
await allowed('correcting a colour', setDoc(doc(alice, 'mapCorrections', id('c1')), correction()));
await refused('an unknown colour', setDoc(doc(alice, 'mapCorrections', id('c2')), correction({ shouldBe: 'pink' })));
await refused('reading corrections', getDoc(doc(alice, 'mapCorrections', id('c1'))));

const feedback = (extra = {}) => ({
  kind: 'idea', message: 'Show bike racks', appVersion: '1.0.0', platform: 'android', locale: 'en',
  by: sha('alice_feedback'), createdAt: serverTimestamp(), ...extra,
});
await allowed('sending feedback', setDoc(doc(alice, 'feedback', id('f1')), feedback()));
await refused('feedback without signing in', setDoc(doc(nobody, 'feedback', id('f2')), feedback()));
await refused('empty feedback', setDoc(doc(alice, 'feedback', id('f3')), feedback({ message: '' })));
await refused('endless feedback', setDoc(doc(alice, 'feedback', id('f4')), feedback({ message: 'x'.repeat(1001) })));
await refused('feedback as someone else', setDoc(doc(bob, 'feedback', id('f5')), feedback()));
await refused('feedback with a user id in it', setDoc(doc(alice, 'feedback', id('f6')), feedback({ userId: 'alice' })));
await refused("reading someone else's feedback", getDoc(doc(bob, 'feedback', id('f1'))));
await refused('reading feedback without signing in', getDoc(doc(nobody, 'feedback', id('f1'))));
await refused('changing feedback afterwards', updateDoc(doc(alice, 'feedback', id('f1')), { message: 'Something else' }));
await refused('listing all feedback', getDocs(collection(alice, 'feedback')));

/** As src/services/feedback.ts sends it: the message, its photo and the blocked street in one go */
function send(db, name, message, image, blocked) {
  const batch = writeBatch(db);
  if (message) batch.set(doc(db, 'feedback', id(name)), message);
  if (image) batch.set(doc(db, 'feedbackPhotos', id(name)), { image, createdAt: serverTimestamp() });
  if (blocked) batch.set(doc(db, 'blockages', blocked.id), blocked.data);
  return batch.commit();
}
const place = { ...at, accuracyMeters: 8, road: 'Bank St' };
const picture = 'x'.repeat(1000);
await allowed('feedback with a place', send(alice, 'p1', feedback({ kind: 'problem', ...place })));
await allowed('a place without a street, set by hand', send(alice, 'p2', feedback({ ...at, accuracyMeters: null, road: null })));
await allowed('feedback with a place and a photo', send(alice, 'p3', feedback({ ...place, photo: true }), picture));
await allowed('a photo without words', send(alice, 'p4', feedback({ message: '', photo: true }), picture));
await refused('half a place', send(alice, 'p5', feedback({ lat: 45.4 })));
await refused('a place that is none', send(alice, 'p6', feedback({ ...place, lat: 'here' })));
await refused('a photo without its message', send(alice, 'p7', null, picture));
await refused('a message that hides its photo', send(alice, 'p8', feedback(), picture));
await refused('a message without the photo it promises', send(alice, 'p9', feedback({ photo: true })));
await refused('a photo that is too large', send(alice, 'p10', feedback({ photo: true }), 'x'.repeat(900_001)));
await refused("a photo for someone else's message", send(bob, 'p1', null, picture));
await refused('a photo added later', send(alice, 'p1', null, picture));
await refused("another driver's photo", getDoc(doc(bob, 'feedbackPhotos', id('p3'))));

const cell = `${Math.floor(at.lat * 1000)}:${Math.floor(at.lng * 1000)}`;
const blocked = (uid, extra = {}) => {
  const data = {
    ...at, road: 'Bank St', reason: 'works', open: false, until: inHours(5), by: near(uid), createdAt: serverTimestamp(), ...extra,
  };
  return { id: sha(`${uid}_blocked_${cell}_${data.road ?? ''}`), data };
};
const say = (db, { id: name, data }) => setDoc(doc(db, 'blockages', name), data);
const about = extra => feedback({ kind: 'blocked', message: '', ...place, reason: 'works', until: inHours(5), ...extra });
await allowed('a blocked street, without words', send(alice, 'b1', about(), null, blocked('alice')));
await allowed('the same with a message and a photo', send(alice, 'b2', about({ message: 'Crane', photo: true }), picture, blocked('alice', { until: inHours(200) })));
await refused('a blocked street without a place', send(alice, 'b3', feedback({ kind: 'blocked', reason: 'works', until: inHours(5) })));
await refused('a blocked street without a reason', send(alice, 'b4', about({ reason: 'because' })));
await refused('an idea with an end', send(alice, 'b5', feedback({ until: inHours(5) })));
await allowed('seeing blocked streets without signing in', getDocs(query(collection(nobody, 'blockages'), where('until', '>', Timestamp.now()))));
await allowed('another driver says it is clear', say(bob, blocked('bob', { open: true })));
await allowed('and changes their mind', say(bob, blocked('bob')));
await allowed('a blocked street without a name', say(bob, blocked('bob', { road: null })));
await refused('a blocked street without signing in', say(nobody, blocked('alice')));
await refused('blocking a street for two weeks', say(alice, blocked('alice', { until: inHours(24 * 14) })));
await refused('blocking a street in the past', say(alice, blocked('alice', { until: inHours(-1) })));
await refused('text on the public map', say(alice, blocked('alice', { note: 'Call me' })));
await refused('a reason of your own', say(alice, blocked('alice', { reason: 'Call me' })));
await refused('a second word on the same place', say(alice, { ...blocked('alice'), id: id('b6') }));
await refused("changing another driver's word", say(alice, { ...blocked('bob', { by: near('alice') }) }));
await refused('blocking a street as another driver', say(alice, blocked('alice', { by: near('bob') })));
await refused('removing a blocked street', deleteDoc(doc(alice, 'blockages', blocked('alice').id)));

// What deleteFeedback() does when an account is deleted
const own = (db, uid) => getDocs(query(collection(db, 'feedback'), where('by', '==', sha(`${uid}_feedback`))));
await allowed('finding your own feedback', own(alice, 'alice'));
await refused("finding someone else's feedback", own(bob, 'alice'));
await refused("deleting someone else's photo", deleteDoc(doc(bob, 'feedbackPhotos', id('p3'))));
await refused("deleting someone else's feedback", deleteDoc(doc(bob, 'feedback', id('p3'))));
await allowed('deleting your photo', deleteDoc(doc(alice, 'feedbackPhotos', id('p3'))));
await allowed('and then its message', deleteDoc(doc(alice, 'feedback', id('p3'))));

const dayAfter = days => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA');
/** As a phone sends them: sums on top of what is there already */
function count(db, day, sums, extra = {}) {
  const added = Object.fromEntries(Object.entries(sums).map(([name, n]) => [name, increment(n)]));
  return setDoc(doc(db, 'stats', day), { day, ...added, ...extra }, { merge: true });
}
const phone = { day_ios: 1, week_ios: 1, month_ios: 1, first_ios: 1 };
const taps = { street_free: 3, street_unclear: 1, sign_banned: 1, parked_paid: 1 };
await allowed('the first counts of a day, without signing in', count(nobody, dayAfter(0), { ...phone, ...taps }));
await allowed('another phone on the same day', count(nobody, dayAfter(0), { day_android: 1, street_free: 200, parked_banned: 2 }));
await allowed('every count there is at once', count(nobody, dayAfter(0), Object.fromEntries([
  ...['day', 'week', 'month', 'first'].flatMap(name => [[`${name}_android`, 1], [`${name}_ios`, 1]]),
  ...['street', 'sign', 'parked'].flatMap(name => ['free', 'paid', 'banned', 'unclear'].map(answer => [`${name}_${answer}`, 200])),
])));
const today = (await getDoc(doc(admin, 'stats', dayAfter(0)))).data();
await check('allowed', `the sums: ${today.day_ios} iPhones, ${today.street_free} free streets`,
  today.day_ios === 2 && today.day_android === 2 && today.street_free === 403 && today.parked_paid === 201 ? Promise.resolve() : Promise.reject(new Error(JSON.stringify(today))));
await allowed('counts of last week from a phone that was offline', count(nobody, dayAfter(-7), taps));
await refused('counts of two months ago', count(nobody, dayAfter(-60), taps));
await refused('counts of next week', count(nobody, dayAfter(7), taps));
await refused('counts of a day that does not exist', count(nobody, '2026-13-45', taps));
await refused('counts under another day', count(nobody, dayAfter(-1), taps, { day: dayAfter(0) }));
await refused('two people from one phone', count(nobody, dayAfter(0), { day_ios: 2 }));
await refused('a thousand streets at once', count(nobody, dayAfter(0), { street_free: 1000 }));
await refused('taking counts away', count(nobody, dayAfter(0), { street_free: -1 }));
await refused('starting the day over', setDoc(doc(nobody, 'stats', dayAfter(0)), { day: dayAfter(0), street_free: 1 }));
await refused('half a street', count(nobody, dayAfter(0), { street_free: 0.5 }));
await refused('counting something else', count(nobody, dayAfter(0), { plate_ABC123: 1 }));
await refused('a name among the counts', count(alice, dayAfter(0), taps, { userId: 'alice' }));
await refused('reading the counts', getDoc(doc(nobody, 'stats', dayAfter(0))));
await refused('listing the counts', getDocs(collection(alice, 'stats')));
await refused('deleting the counts', deleteDoc(doc(alice, 'stats', dayAfter(0))));

const photo = (userId, extra = {}) => ({
  userId, image: 'x'.repeat(1000), ...at, accuracyMeters: 8, headingDeg: null, sideMethod: 'position',
  createdAt: serverTimestamp(), ...extra,
});
const report = (uid, extra = {}) => ({
  sign: 'N|2:510-690|401-1201||', ...at, side: 'right', road: 'Bank St', city: 'Ottawa',
  stretch: [{ lng: -75.699, lat: 45.412 }, { lng: -75.698, lat: 45.413 }], by: near(uid), createdAt: serverTimestamp(), ...extra,
});
function submit(db, name, photoData, reportData) {
  const batch = writeBatch(db);
  if (photoData) batch.set(doc(db, 'signPhotos', id(name)), photoData);
  if (reportData) batch.set(doc(db, 'signReports', id(name)), reportData);
  return batch.commit();
}
await allowed('adding a sign', submit(carol, 's1', photo('carol'), report('carol')));
const other = { sign: 'P120$||||', stretch: [{ lng: -75.7, lat: 45.411 }, { lng: -75.699, lat: 45.412 }] };
await allowed('adding both sides of a post', submit(carol, 'b1', photo('carol'), report('carol', { way: 'left', other })));
await refused('a side that does not exist', submit(carol, 'b2', photo('carol'), report('carol', { way: 'up' })));
await refused('free text for the other side', submit(carol, 'b3', photo('carol'), report('carol', { way: 'left', other: { ...other, sign: 'Hello there' } })));
await refused('more about the other side than it takes', submit(carol, 'b4', photo('carol'), report('carol', { way: 'left', other: { ...other, name: 'Carol' } })));
await refused('the other side without its stretch', submit(carol, 'b5', photo('carol'), report('carol', { way: 'left', other: { sign: other.sign } })));
await refused('adding a sign without an account', submit(alice, 's2', photo('alice'), report('alice')));
await refused('a report without its photo', submit(carol, 's3', null, report('carol')));
await refused('a photo without its report', submit(carol, 's4', photo('carol'), null));
await refused('a public report with a user id', submit(carol, 's5', photo('carol'), report('carol', { userId: 'carol' })));
await refused('free text instead of a sign', submit(carol, 's6', photo('carol'), report('carol', { sign: 'No parking <b>ever</b>' })));
await refused('posing as another reporter', submit(carol, 's7', photo('carol'), report('dave')));
await allowed('reading signs without signing in', getDoc(doc(nobody, 'signReports', id('s1'))));
await refused("opening another driver's photo", getDoc(doc(dave, 'signPhotos', id('s1'))));
await refused("removing another driver's sign", deleteDoc(doc(dave, 'signReports', id('s1'))));
await allowed('counting your own signs', getCountFromServer(query(collection(carol, 'signPhotos'), where('userId', '==', 'carol'))));
await refused('leaving a public report without an owner', deleteDoc(doc(carol, 'signPhotos', id('s1'))));
await allowed('removing your sign', deleteDoc(doc(carol, 'signReports', id('s1'))));
await allowed('and then its photo', deleteDoc(doc(carol, 'signPhotos', id('s1'))));
await refused('changing business parking', setDoc(doc(carol, 'businessParking', 'x'), { capacity: 1 }));

console.log(failures ? `${failures} wrong` : 'All as expected');
process.exit(failures ? 1 : 0);
