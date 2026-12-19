const mongoose = require('mongoose');
const { Schema } = mongoose;
const phone = require('./phone');

const MEMBER_EMAIL_INDEX = 'email_unique_when_set';
const THEME_MONTH_INDEX = 'month_one_approved';

// A permissive base: every resource keeps a stable public "id" string
// (separate from Mongo's internal _id) so the existing frontend code,
// which links to things like /department.html?id=choir, keeps working
// unchanged.

// ============================================================
// Multi-chapter foundation
// ============================================================
// A Chapter is one local ACONSU branch (e.g. a university campus union).
// Every chapter-owned collection below carries a `chapterId` pointing back
// here (empty string = national/unscoped content, never a real chapter's
// data - see lib/roles.js for how that's enforced). Chapter documents are
// the only place chapter-specific "About" content and payment configuration
// live, so chapters never share a payment destination or public profile.
const chapterSchema = new Schema({
  id: { type: String, required: true, unique: true }, // e.g. 'aconsu-knust'. Used as the chapterId FK everywhere
  // The chapter's Church Timer (its own app): the link the Technical Head
  // opens to run the countdown on the TV. https only; '' until it is set.
  serviceTimerUrl: { type: String, default: '' },
  name: { type: String, required: true },              // e.g. 'ACONSU-KNUST'
  fullName: { type: String, default: '' },              // e.g. "The Apostles' Continuation Students Union - KNUST"
  institution: { type: String, default: '' },           // e.g. 'Kwame Nkrumah University of Science and Technology'
  location: { type: String, default: '' },
  address: { type: String, default: '' },
  // A map link for the place (Google Maps' Share link, or Apple Maps or
  // OpenStreetMap), and what the app read from it to draw the map: the exact
  // spot, the place's name, or Google's embed link. See lib/maps.js.
  mapUrl: { type: String, default: '' },
  mapPlace: { type: Schema.Types.Mixed, default: null },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  // Contact - public-facing, shown on the chapter's About/Contact page.
  contact: {
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    whatsapp: { type: String, default: '' },
    facebook: { type: String, default: '' },
    instagram: { type: String, default: '' },
    youtube: { type: String, default: '' },
    tiktok: { type: String, default: '' },
    twitter: { type: String, default: '' },
    telegram: { type: String, default: '' },
    spotify: { type: String, default: '' }
  },
  // Where each office's copy of an incoming message goes (a contact-form
  // message to Shepherding, a testimony to Publicity). Blank falls back to the
  // chapter's contact email above. A chapter's own, so another chapter's
  // messages never reach it.
  officeEmails: {
    shepherding: { type: String, default: '' },
    publicity: { type: String, default: '' },
    finance: { type: String, default: '' },
    welfare: { type: String, default: '' }
  },
  // Chapter Site Settings & Branding (customizable by Chapter Admin)
  tagline: { type: String, default: '' },
  // This chapter's own brand colour, #RRGGBB; '' follows the national one.
  brandColor: { type: String, default: '' },
  verseOfTheWeek: { type: String, default: '' },
  serviceTimes: { type: [String], default: [] },
  homeHeaderImageFileId: { type: String, default: '' },
  // How the words over that home banner look: { textColor: '#RRGGBB' or '' for automatic, veil: 0-85 or null for automatic }.
  homeHeader: { type: Schema.Types.Mixed, default: {} },
  // Artwork this chapter has uploaded for the top of its pages, keyed by the
  // page keys in lib/heroArt.js: { bible: { fileId, tone } }. Absent keys fall
  // back to the built-in scene for that page, so this is only ever what the
  // chapter has actually chosen to override.
  heroArt: { type: Schema.Types.Mixed, default: {} },
  // Payment configuration - deliberately isolated per chapter (section 32:
  // chapter financial data must never mix). Left blank until a chapter sets
  // its own; Finance/Donations simply stay unconfigured until they do.
  payment: {
    provider: { type: String, default: '' },        // e.g. 'Paystack', 'Manual MoMo'
    momoNumber: { type: String, default: '' },
    momoName: { type: String, default: '' },
    bankName: { type: String, default: '' },
    bankAccountName: { type: String, default: '' },
    bankAccountNumber: { type: String, default: '' },
    donationDestination: { type: String, default: '' }, // free-text note, e.g. "General Fund"
    welfareDestination: { type: String, default: '' },
    // Welfare collects into an account of its own, not the chapter's main one,
    // so it carries its own MoMo details rather than sharing momoNumber above.
    welfareMomoNumber: { type: String, default: '' },
    welfareMomoName: { type: String, default: '' }
  },
  // SMS credentials, per chapter and for the same reason payment is: a
  // chapter's own mNotify account, billed to them, sending under their own
  // registered sender ID. Nothing here is shared, so one chapter can never
  // send on another's account or spend another's credit.
  //
  // apiKey is a live secret held in the database. It is never returned to any
  // client in full - see maskedSmsConfig() in server.js - and only ever read
  // server-side when a send actually happens.
  sms: {
    provider: { type: String, default: 'mnotify' },
    apiKey: { type: String, default: '' },
    senderId: { type: String, default: '' }  // max 11 characters, registered with the provider
  },
  // Chapter About page content (section 31) - filled in by the Chapter
  // Coordinator/Admin; the public page itself ships in a later phase, but the
  // data has a home from day one so nothing needs re-migrating later.
  about: {
    history: { type: String, default: '' },
    vision: { type: String, default: '' },
    mission: { type: String, default: '' },
    values: { type: String, default: '' },
    leadership: { type: String, default: '' },
    // What someone coming for the first time should know: what happens, how
    // long it lasts, where to go when they arrive. Shown on Plan your visit.
    firstVisit: { type: String, default: '' }
  },
  // Denormalized for fast display (source of truth is StaffUser: chapterId + role).
  coordinatorStaffId: { type: String, default: '' },
  coordinatorName: { type: String, default: '' },
  createdBy: { type: String, default: '' } // name of the National Coordinator who created it
}, { timestamps: true });

// National Coordinator-controlled module toggles (section 39). A singleton
// today; every module defaults ON so nothing existing regresses when this
// ships. Per-chapter overrides can be layered on later without a schema
// change (an empty per-chapter override map already has a natural home here
// if/when that's needed - kept out for now to avoid building ahead of need).
const featureFlagsSchema = new Schema({
  singleton: { type: String, default: 'main', unique: true },
  modules: {
    bible: { type: Boolean, default: true },
    bibleStudy: { type: Boolean, default: true },
    events: { type: Boolean, default: true },
    donations: { type: Boolean, default: true },
    welfare: { type: Boolean, default: true },
    communityChat: { type: Boolean, default: true },
    ebooks: { type: Boolean, default: true },
    liveStreaming: { type: Boolean, default: true },
    attendance: { type: Boolean, default: true },
    seminars: { type: Boolean, default: true },
    prayerWall: { type: Boolean, default: true },
    groups: { type: Boolean, default: true },
    departments: { type: Boolean, default: true }
  }
}, { timestamps: true });

// A room people meet in. Deliberately small: ACONSU Rooms is peer-to-peer, so
// every participant sends their video to every other one, and a phone's upload
// is what runs out first. Four is the honest ceiling - a fifth person does not
// make the meeting worse, it makes it fail, so the cap is enforced rather than
// hoped for.
//
// Only the room is stored. The signalling that gets two browsers talking is
// ephemeral by nature and lives in memory on the server; writing every ICE
// candidate to MongoDB would be a great deal of churn for data that is
// worthless a second later.
const meetingRoomSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  chapterId: { type: String, default: '', index: true },
  // Set when the room belongs to one department: then only that department's
  // members (and its head) can get in. Blank means the whole chapter.
  departmentId: { type: String, default: '', index: true },
  title: { type: String, default: '' },
  createdByName: { type: String, default: '' },
  createdByStaffId: { type: String, default: '' },
  maxParticipants: { type: Number, default: 4 },
  open: { type: Boolean, default: true, index: true },
  closedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

// An alumnus who has chosen to be findable by the rest of the union.
//
// This is a SEPARATE record from the member, and that is the point: no row
// here means not listed. Nothing about a member is published to the union by
// default - they write this themselves, choose which contact details it
// carries, and can unlist at any time by flipping `listed`.
//
// `chapterId` is recorded so the chapter that knows them can moderate the
// entry. It is deliberately NOT used to filter who may read it: this is the
// one directory that spans the whole union, because an alumna in Accra is
// still ACONSU to a student in Kumasi. Every other chapter-scoped read still
// goes through chapterFilter() untouched.
const alumniProfileSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  memberId: { type: String, required: true, unique: true, index: true },
  chapterId: { type: String, default: '', index: true }, // for moderation, never for filtering reads
  listed: { type: Boolean, default: false, index: true }, // the opt-in switch
  profession: { type: String, default: '' },   // 'Paediatric Nurse'
  organisation: { type: String, default: '' }, // where they work
  industry: { type: String, default: '', index: true },
  programme: { type: String, default: '' },    // what they read at university
  graduationYear: { type: String, default: '' },
  city: { type: String, default: '' },
  country: { type: String, default: 'Ghana' },
  bio: { type: String, default: '' },
  openToMentoring: { type: Boolean, default: false, index: true },
  // A member decides for themselves which way in is open. Neither is shown
  // unless they say so, whatever is on their member record.
  showEmail: { type: Boolean, default: false },
  showPhone: { type: Boolean, default: false },
  linkedin: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

// Alumni on the church-wide wall. Unlike the AlumniProfile above, which is a
// member's own opt-in entry in a members-only directory, these are people who
// asked to be shown - often on the public website, often without ever having
// held an account here - and who were approved by National before anyone saw
// them. So there is no memberId, and the record is the whole story: a photo,
// a name, a few lines, and where they work now.
//
// `chapterId` says which chapter they came through, so a chapter's own site
// can show its own. It does not decide who may read the wall: that is
// union-wide, like Alumni Connect.
//
// `contact` is for National to verify a request and is never published.
const alumniEntrySchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  about: { type: String, default: '' },
  currentWork: { type: String, default: '' },
  classOf: { type: String, default: '' },
  chapterId: { type: String, default: '', index: true },
  imageFileId: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'declined', 'unlisted'], default: 'pending', index: true },
  via: { type: String, enum: ['site', 'app', 'national'], default: 'app' },
  contact: { type: String, default: '' },
  declineReason: { type: String, default: '' },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: '' },
  lastSpotlightWeek: { type: String, default: '', index: true },
  // What lastSpotlightWeek was before this week's pick, so that being chosen
  // and then replaced (National pins somebody else) hands the turn back
  // instead of sending them to the back of the queue for a celebration that
  // never happened.
  prevSpotlightWeek: { type: String, default: '' }
}, { timestamps: true });

// What an alumnus tells us through the shareable link, to help build Alumni Connect.
// It is NOT the wall (no photo, nothing public) and it is not an account: it is a
// record National or the chapter's admin can read, export, and use to invite the
// person to join Alumni Connect properly. `shareWithMembers` and `showContact` are
// what the person agreed to; nothing here is shown to anyone until an admin has
// added them to Alumni Connect and only as far as these two say.
const alumniDetailSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  chapterId: { type: String, default: '', index: true },
  classOf: { type: String, default: '' },
  programme: { type: String, default: '' },
  profession: { type: String, default: '' },
  organisation: { type: String, default: '' },
  industry: { type: String, default: '' },
  city: { type: String, default: '' },
  country: { type: String, default: 'Ghana' },
  openToMentoring: { type: Boolean, default: false },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  shareWithMembers: { type: Boolean, default: false },
  showContact: { type: Boolean, default: false },
  consentedAt: { type: Date, default: null },
  consentVersion: { type: String, default: '' },
  status: { type: String, enum: ['new', 'invited', 'added', 'dismissed'], default: 'new', index: true },
  via: { type: String, enum: ['site', 'app'], default: 'site' }
}, { timestamps: true });

// One celebrated alumnus per ISO week, written the first time anyone asks for
// that week and then fixed. weekKey is unique so two people opening the page
// in the same second cannot crown two people.
const alumniSpotlightSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  weekKey: { type: String, required: true, unique: true, index: true },
  entryId: { type: String, required: true },
  pinned: { type: Boolean, default: false } // chosen by National rather than by the rotation
}, { timestamps: true });

// The church's theme for a month. Church-wide, so no chapterId: every chapter
// is under the same one. Keyed by month so the next one can be set ahead of time.
const monthlyThemeSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  month: { type: String, required: true }, // "2026-10"
  title: { type: String, required: true },
  scripture: { type: String, default: '' },
  blurb: { type: String, default: '' },
  flyerFileIds: { type: [String], default: [] }, // the theme's own flyer(s)
  // The month's daily meditative prayer: its words (typed, so they can be read on a
  // phone, searched and read aloud), a line saying when to pray it, and the flyer(s)
  // it was designed as.
  prayer: { type: String, default: '' },
  prayerNote: { type: String, default: '' },
  prayerFlyerFileIds: { type: [String], default: [] },
  // A chapter's admin proposes; National approves. Only an approved theme is
  // shown anywhere. National's own are approved the moment they are saved.
  status: { type: String, enum: ['pending', 'approved', 'declined'], default: 'approved', index: true },
  proposedByChapterId: { type: String, default: '', index: true }, // '' = National wrote it
  proposedByName: { type: String, default: '' },
  declineReason: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  decidedBy: { type: String, default: '' }
}, { timestamps: true });
// A month can have several proposals but only one that is live.
// Named, and the only index on month. It used to share the plain `month_1` name
// with a second, ordinary index on the same field, and two indexes by one name
// and different options cannot both be built: one of them was silently left
// out, and it could have been this one.
monthlyThemeSchema.index({ month: 1 }, { name: THEME_MONTH_INDEX, unique: true, partialFilterExpression: { status: 'approved' } });

// A member asking to serve in a department. Joining is a request rather than a
// switch the member flips, because the head carries the roster - Ushering is
// the largest department in the union and its head needs to know who is coming.
const departmentRequestSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, required: true, index: true },
  departmentId: { type: String, required: true, index: true },
  status: { type: String, enum: ['pending', 'approved', 'declined', 'withdrawn'], default: 'pending', index: true },
  note: { type: String, default: '' },        // why they want to serve, in their own words
  decidedByStaffId: { type: String, default: '' },
  decidedByName: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

const departmentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: String,
  tagline: String,
  description: String,
  meetingDay: String,
  meetingTime: String,
  meetingLocation: String,
  // A map link for the place (Google Maps' Share link, or Apple Maps or
  // OpenStreetMap), and what the app read from it to draw the map: the exact
  // spot, the place's name, or Google's embed link. See lib/maps.js.
  mapUrl: { type: String, default: '' },
  mapPlace: { type: Schema.Types.Mixed, default: null },
  // `leader` retired: the department's leader is the executive whose roster
  // card carries this department, derived on read rather than duplicated
  // here where it went stale every time an office changed hands.
  image: String,
  // Header photo shown across the top of the department's own page and on its
  // card in the departments listing. References a GridFS file (see /api/files/:id).
  headerImageFileId: { type: String, default: '' }
}, { timestamps: true });

const eventSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  // A national event is visible to every chapter - set when Publicity/National
  // marks it as such, rather than a second, duplicated events system.
  isNational: { type: Boolean, default: false },
  title: String,
  date: String,
  time: String,
  location: String,
  // A map link for the place (Google Maps' Share link, or Apple Maps or
  // OpenStreetMap), and what the app read from it to draw the map: the exact
  // spot, the place's name, or Google's embed link. See lib/maps.js.
  mapUrl: { type: String, default: '' },
  mapPlace: { type: Schema.Types.Mixed, default: null },
  description: String,
  // The series in words ("Every Wednesday"). Written from `repeat` below when
  // the event repeats; typed by hand on events from before repeats existed.
  recurring: String,
  // An event that happens again (lib/recurrence.js). `date` is always the
  // next time it happens, moved on by the app once the day has gone.
  repeat: {
    every: { type: String, default: '' },        // '' (once), 'week', '2weeks' or 'month'
    monthBy: { type: String, default: 'date' },  // monthly: 'date' (the 15th) or 'weekday' (first Saturday)
    until: { type: String, default: '' }         // last possible date, or '' for no end
  },
  seriesStart: { type: String, default: '' },
  occurrence: { type: String, default: '' },     // the series date `date` stands for (they differ when this one was moved)
  seriesTime: { type: String, default: '' },
  skipped: { type: [String], default: [] },      // series dates called off
  image: String,
  category: { type: String, default: '' },
  videoUrl: { type: String, default: '' }, // optional promo/recap link
  flyerFileId: { type: String, default: '' }, // references a GridFS file. Shown on the homepage once approved+published
  registrationFormId: { type: String, default: '' }, // optional link to a Form (section 11)
  // Event workflow (section 9): EXECUTIVE -> SUBMITTED -> PUBLICITY REVIEW ->
  // APPROVED -> PUBLISHED. Admin/Publicity/Coordinator creating an event
  // directly still publishes immediately - 'published' stays the default so
  // every event created before this field existed, and every one created
  // through the existing direct-create routes, needs no extra step.
  status: { type: String, enum: ['draft', 'submitted', 'approved', 'rejected', 'published'], default: 'published' },
  submittedBy: { type: String, default: '' },       // display name, for the review queue
  submittedByStaffId: { type: String, default: '' }, // the executive's StaffUser id
  reviewedBy: { type: String, default: '' },
  reviewNotes: { type: String, default: '' },
  // Registration (all optional - leave capacity blank/0 for an open, unlimited event)
  registrationEnabled: { type: Boolean, default: false },
  capacity: { type: Number, default: 0 }, // 0 = unlimited
  registrationDeadline: { type: String, default: '' } // ISO datetime string
}, { timestamps: true });

const customPageSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  slug: { type: String, required: true, unique: true },
  title: String,
  navLabel: String,
  type: { type: String, enum: ['gallery', 'bookshelf', 'text'], default: 'text' },
  description: String,
  content: String, // used by 'text' type
  showInNav: { type: Boolean, default: true },
  order: { type: Number, default: 0 }
}, { timestamps: true });

const eventRegistrationSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  eventId: String,
  name: String,
  email: String,
  phone: String,
  // Stamped when the person registering is signed in, so a member can be shown
  // what they have signed up for. Registrations predating this have none, and
  // are matched by email instead - anyone can still register without an
  // account, which is the point of the public form.
  memberId: { type: String, default: '', index: true },
  // Which time of the event this is for: its date when they registered. A
  // repeating event takes registrations for each time afresh, counted by this.
  occurrenceDate: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// One academic-year snapshot of an executive's position - kept so "who was
// Financial Secretary in 2025/2026" is still answerable after a handover,
// the same idea as a member's academicHistory (section 9).
const executiveHistoryEntrySchema = new Schema({
  year: { type: String, default: '' },
  role: { type: String, default: '' },
  department: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
}, { _id: false });

const executiveSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: String,
  role: String, // the position as displayed, e.g. "President"
  // The position as a value the code can reason about - one of the keys in
  // lib/positions.js. `role` above stays the human label; this is what grants
  // capabilities, orders the public roster and decides whether a department is
  // required. Blank on records created before positions existed; those fall
  // back to matching `role` (see positions.resolvePosition).
  positionKey: { type: String, default: '', index: true },
  department: { type: String, default: '' }, // department id, if this position leads one
  bio: String,
  contact: {
    phone: { type: String, default: '' },
    email: { type: String, default: '' }
  },
  imageFileId: { type: String, default: '' }, // references a GridFS file
  order: { type: Number, default: 0 },
  history: { type: [executiveHistoryEntrySchema], default: [] },
  // Links this public-facing card to the portal account that may edit it -
  // an executive with a StaffUser login can only ever touch their own card
  // (see requireOwnExecutiveRecord in server.js), never anyone else's.
  staffId: { type: String, default: '' }
}, { timestamps: true });

// One academic-year snapshot of a member's programme/level/hostel, kept so
// "where were they in 2025/2026" is answerable without losing history the
// moment someone updates their current year (section 8).
// Minutes of an executive meeting. Kept per chapter and written by the General
// Secretary and her Assistant (the MINUTES_KEEP capability). They work them out
// between the two of them - comments, then both approve - and only then are
// they shared with the whole executive body, so a handover does not take the
// chapter's institutional memory with it.
const minuteActionSchema = new Schema({
  id: { type: String, default: '' },
  task: { type: String, default: '' },
  owner: { type: String, default: '' },       // a name or an office, as said in the room
  dueDate: { type: String, default: '' },     // 'YYYY-MM-DD' or blank
  done: { type: Boolean, default: false }
}, { _id: false });

const minuteItemSchema = new Schema({
  heading: { type: String, default: '' },     // the agenda item
  discussion: { type: String, default: '' },
  decision: { type: String, default: '' }
}, { _id: false });

const minuteCommentSchema = new Schema({
  id: { type: String, default: '' },
  by: { type: String, default: '' },          // staff id
  byName: { type: String, default: '' },
  position: { type: String, default: '' },    // 'general_secretary' | 'assistant_general_secretary'
  text: { type: String, default: '' },
  at: { type: Date, default: Date.now }
}, { _id: false });

const executiveMinuteSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  date: { type: String, required: true },      // 'YYYY-MM-DD'
  title: { type: String, default: '' },
  // Where and when it ran, and who chaired it.
  startTime: { type: String, default: '' },
  endTime: { type: String, default: '' },
  venue: { type: String, default: '' },
  chair: { type: String, default: '' },
  // Who was in the room. Stored as executive roster-card ids plus a snapshot
  // of the names, so the record still reads correctly after a handover.
  presentExecutiveIds: { type: [String], default: [] },
  presentNames: { type: [String], default: [] },
  apologies: { type: String, default: '' },
  openingPrayer: { type: String, default: '' },
  announcements: { type: String, default: '' },
  items: { type: [minuteItemSchema], default: [] },
  actions: { type: [minuteActionSchema], default: [] },
  nextMeeting: { type: String, default: '' },
  closingPrayer: { type: String, default: '' },
  body: { type: String, default: '' },         // free text; also holds anything that does not fit the form
  decisions: { type: String, default: '' },    // resolutions taken (kept for older minutes)
  // A scan or photo of the paper minutes, when that is how they were taken.
  fileId: { type: String, default: '' },
  // draft: being written. in_review: sent to the other secretary. approved:
  // both have signed off, so it is shared with every executive. 'adopted' is
  // how this used to be called and is read as 'approved'.
  status: { type: String, enum: ['draft', 'in_review', 'approved', 'adopted'], default: 'draft' },
  comments: { type: [minuteCommentSchema], default: [] },
  // Staff ids of the secretaries who have signed this version off. Editing the
  // minutes clears them: you approve what you read, not what it became.
  approvedBy: { type: [String], default: [] },
  approvedPositions: { type: [String], default: [] },
  sharedAt: { type: Date, default: null },
  adoptedBy: { type: String, default: '' },
  adoptedAt: { type: Date, default: null },
  recordedBy: { type: String, default: '' },
  recordedPosition: { type: String, default: '' }
}, { timestamps: true });

// ------------------------------------------------------------------
// Semester outline. The President (or, for the alumni body, the Alumni
// President) writes it, the Chapter Coordinator approves it, and approval is
// what shares it with the rest of the executive body. It belongs to the OFFICE
// (chapter + body), not to the person, so a successor inherits the draft.
// ------------------------------------------------------------------
const outlineProgrammeSchema = new Schema({
  id: { type: String, default: '' },
  date: { type: String, default: '' },        // 'YYYY-MM-DD' or blank when only the week is known
  title: { type: String, default: '' },
  kind: { type: String, default: '' },        // service | outreach | training | social | fellowship | other
  departmentId: { type: String, default: '' },
  departmentName: { type: String, default: '' },
  venue: { type: String, default: '' },
  estimatedCost: { type: Number, default: 0 },
  notes: { type: String, default: '' }
}, { _id: false });

const semesterOutlineSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  body: { type: String, enum: ['chapter', 'alumni'], default: 'chapter' },
  title: { type: String, default: '' },
  semesterLabel: { type: String, default: '' },   // e.g. '2026/2027 first semester'
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
  theme: { type: String, default: '' },
  scripture: { type: String, default: '' },
  vision: { type: String, default: '' },
  goals: { type: [String], default: [] },
  priorities: { type: [String], default: [] },
  programmes: { type: [outlineProgrammeSchema], default: [] },
  departmentFocus: { type: [new Schema({ departmentId: String, departmentName: String, focus: String }, { _id: false })], default: [] },
  needs: { type: String, default: '' },           // what the executive needs from the Coordinator / members
  risks: { type: String, default: '' },
  status: { type: String, enum: ['draft', 'submitted', 'returned', 'approved'], default: 'draft' },
  returnNote: { type: String, default: '' },
  version: { type: Number, default: 1 },
  submittedAt: { type: Date, default: null },
  submittedBy: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  sharedAt: { type: Date, default: null },
  createdBy: { type: String, default: '' },
  updatedBy: { type: String, default: '' }
}, { timestamps: true });

// ------------------------------------------------------------------
// Budget requests. The Financial Secretary opens a CALL at the start of the
// year, naming the departments that must send a budget. Each department head
// fills in a SUBMISSION. The Financial Secretary reviews it, the Vice President
// decides on it (the Coordinator can too, so a missing VP does not stall the
// year), and an approved one can be posted into the chapter's budget.
// ------------------------------------------------------------------
const budgetCallSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  title: { type: String, default: '' },
  periodLabel: { type: String, default: '' },      // e.g. '2026/2027 academic year'
  dueDate: { type: String, default: '' },
  // The financial year the budget covers; used when approved lines are posted into the chapter budget.
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
  instructions: { type: String, default: '' },
  departmentIds: { type: [String], default: [] },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  budgetId: { type: String, default: '' },         // the chapter budget approved lines were posted to
  createdBy: { type: String, default: '' },
  closedAt: { type: Date, default: null }
}, { timestamps: true });

const budgetLineItemSchema = new Schema({
  item: { type: String, default: '' },
  quantity: { type: Number, default: 1 },
  unitCost: { type: Number, default: 0 },
  amount: { type: Number, default: 0 },
  note: { type: String, default: '' }
}, { _id: false });

const budgetSubmissionSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  callId: { type: String, required: true, index: true },
  departmentId: { type: String, default: '' },
  departmentName: { type: String, default: '' },
  lines: { type: [budgetLineItemSchema], default: [] },
  total: { type: Number, default: 0 },
  justification: { type: String, default: '' },
  status: { type: String, enum: ['draft', 'submitted', 'returned', 'recommended', 'approved', 'declined'], default: 'draft' },
  submittedBy: { type: String, default: '' },
  submittedByName: { type: String, default: '' },
  submittedAt: { type: Date, default: null },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, default: '' },
  recommendedTotal: { type: Number, default: 0 },
  decidedBy: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  decisionNote: { type: String, default: '' },
  approvedTotal: { type: Number, default: 0 },
  postedAt: { type: Date, default: null }
}, { timestamps: true });

// ------------------------------------------------------------------
// Sunday announcements. The General Secretary or her Assistant opens a CALL for
// a given service date; every executive can answer it; the secretaries compile
// what came in into the text that is read out.
// ------------------------------------------------------------------
const announcementCallSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  serviceDate: { type: String, default: '' },
  title: { type: String, default: '' },
  note: { type: String, default: '' },
  dueDate: { type: String, default: '' },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  compiledText: { type: String, default: '' },
  compiledBy: { type: String, default: '' },
  compiledAt: { type: Date, default: null },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

const announcementItemSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  callId: { type: String, required: true, index: true },
  executiveId: { type: String, default: '' },     // the roster card of whoever sent it
  staffId: { type: String, default: '' },
  positionKey: { type: String, default: '' },
  fromLabel: { type: String, default: '' },       // 'Welfare Head', 'Treasurer'
  fromName: { type: String, default: '' },
  nothing: { type: Boolean, default: false },     // "I have nothing for this Sunday"
  text: { type: String, default: '' },
  whenWhere: { type: String, default: '' },
  contact: { type: String, default: '' },
  status: { type: String, enum: ['submitted', 'included', 'left_out'], default: 'submitted' },
  finalText: { type: String, default: '' },
  order: { type: Number, default: 0 }
}, { timestamps: true });

// ------------------------------------------------------------------
// A chapter asking National for help with its look. A chapter's site settings,
// artwork, pages and department pages are its own: the main admin may change
// them only while one of these is open (see the look rule in server.js).
// ------------------------------------------------------------------
const chapterRequestSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, required: true, index: true },
  message: { type: String, default: '' },          // what they want changed, in their words
  status: { type: String, enum: ['open', 'done', 'withdrawn'], default: 'open' },
  requestedBy: { type: String, default: '' },      // staff id
  requestedByName: { type: String, default: '' },
  requestedByRole: { type: String, default: '' },
  expiresAt: { type: Date, default: null },        // the door closes by itself
  closedAt: { type: Date, default: null },
  closedBy: { type: String, default: '' },
  closedNote: { type: String, default: '' }
}, { timestamps: true });

// ------------------------------------------------------------------
// Committees and task forces, kept by the Vice President.
// ------------------------------------------------------------------
const committeeSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: { type: String, default: '' },
  kind: { type: String, enum: ['committee', 'task_force'], default: 'committee' },
  mandate: { type: String, default: '' },
  chairName: { type: String, default: '' },
  chairExecutiveId: { type: String, default: '' },
  memberNames: { type: [String], default: [] },
  startDate: { type: String, default: '' },
  dueDate: { type: String, default: '' },
  status: { type: String, enum: ['active', 'done'], default: 'active' },
  progressNote: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

// The daily scripture, posted by the Bible Studies Coordinator. One per
// chapter per day - the date is the key, so posting again for a day replaces
// that day's verse rather than stacking a second one nobody chose between.
const dailyVerseSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  date: { type: String, required: true, index: true }, // 'YYYY-MM-DD'
  reference: { type: String, required: true },         // e.g. 'James 2:14-26'
  text: { type: String, default: '' },                 // the verse itself
  reflection: { type: String, default: '' },           // a short thought on it
  postedBy: { type: String, default: '' }
}, { timestamps: true });

// The national council's discussion. The council is the one place the whole
// union meets - National Coordinator, Chapter Coordinators, Chapter
// Presidents and the Patrons - so a post here is deliberately NOT chapter
// scoped: everyone on the council sees every post. Nothing else about a
// chapter is visible here, which is what keeps "chapters do not interfere
// with each other" true while still giving them somewhere to talk.
const councilPostSchema = new Schema({
  id: { type: String, required: true, unique: true },
  // Threading is one level deep on purpose: a reply to a reply is where a
  // discussion stops being readable.
  parentId: { type: String, default: '', index: true },
  body: { type: String, required: true },
  authorStaffId: { type: String, default: '' },
  authorName: { type: String, default: '' },
  authorRole: { type: String, default: '' },      // the seat they speak from, e.g. 'Chapter President'
  authorChapterId: { type: String, default: '' }, // which chapter they speak for, blank for national
  authorChapterName: { type: String, default: '' },
  pinned: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

const academicHistoryEntrySchema = new Schema({
  year: { type: String, default: '' },   // e.g. '2025/2026'
  level: { type: String, default: '' },
  hostel: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
}, { _id: false });

const memberSchema = new Schema({
  consentedAt: { type: Date, default: null },     // when they agreed to the Terms and Privacy policy
  consentVersion: { type: String, default: '' },  // which wording they agreed to
  id: { type: String, required: true, unique: true },
  // Every member/visitor belongs to exactly one chapter, chosen at registration.
  // Blank is only valid for a bootstrap National Coordinator profile (none of
  // today's real accounts are national, so this is empty-safe by default).
  chapterId: { type: String, default: '', index: true },
  name: String,
  // Optional since sign-up asks for a phone number instead. Unique when there
  // is one (the index below); an account without one has no email field at
  // all, never '', so any number of them can exist.
  email: { type: String, lowercase: true, trim: true },
  passwordHash: String,
  phone: { type: String, default: '' },
  // The phone number in one form (lib/phone.js), what a member signs in with.
  // Kept in step with `phone` by the hooks below; '' when it is not a
  // Ghanaian mobile number.
  phoneKey: { type: String, default: '', index: true },
  level: { type: String, default: '' },
  // Fingerprint check-in (routes/fingerprint.js): when they agreed and were
  // enrolled at a station. The fingerprint itself is kept only on the church
  // computer; null when they are not enrolled.
  fingerprint: {
    type: new Schema({ enrolledAt: Date, consentAt: Date, consentRecordedBy: String, stationId: String }, { _id: false }),
    default: null
  },
  // The academic year (e.g. '2026/2027') the level above was true for. Each
  // 1 August the level moves up by itself (lib/studyYear.js).
  levelAcademicYear: { type: String, default: '' },
  programme: { type: String, default: '' },  // course of study
  hostel: { type: String, default: '' },      // hostel / residence
  academicHistory: { type: [academicHistoryEntrySchema], default: [] },
  // A member serves in as many departments as they actually serve in - Choir
  // and Ushering together is normal, not an edge case. `departments` is the
  // truth; `department` below is the legacy single field, kept so records
  // written before this existed still read correctly and so nothing that has
  // not been migrated yet silently loses its placement. Read them through
  // memberDepartmentIds() in server.js rather than touching either directly.
  departments: { type: [String], default: [], index: true },
  department: { type: String, default: '' }, // legacy single placement; superseded by `departments`
  isExecutive: { type: Boolean, default: false },
  executiveStatus: { type: String, enum: ['none', 'pending', 'verified', 'rejected'], default: 'none' },
  executiveRole: { type: String, default: '' },
  executiveDepartment: { type: String, default: '' },
  executiveScope: { type: String, enum: ['chapter', 'national', ''], default: '' },
  executiveVerifiedAt: { type: Date, default: null },
  profileImageFileId: { type: String, default: '' },
  // Membership workflow (section 7): REGISTERED -> VISITOR -> SHEPHERDING REVIEW
  // -> ACCEPTED -> ASSIGNED SHEPHERD -> ACTIVE. New registrations start as
  // 'visitor'; Shepherding moves them along. Existing accounts created before
  // this workflow existed are grandfathered to 'active' by the migration
  // script rather than silently demoted.
  membershipStage: { type: String, enum: ['visitor', 'under_review', 'accepted', 'active', 'worker', 'executive', 'alumni'], default: 'visitor' },
  membershipNumber: { type: String, default: '' }, // assigned once accepted; shown on the digital membership card
  // A number this member had before, when it turned out to have been given to
  // someone else too and theirs was changed (lib/membershipNumbers.js).
  previousMembershipNumbers: { type: [String], default: [] },
  qrToken: { type: String, default: '' },          // unguessable token encoded in the member's QR - never the member id
  // Who shepherds this member. A shepherd is a MEMBER of this chapter who sits
  // on the check-up team - not a portal account. shepherdStaffId predates that
  // and pointed at a StaffUser; it is kept so nothing already stored is lost,
  // but nothing writes it any more.
  shepherdMemberId: { type: String, default: '', index: true },
  shepherdStaffId: { type: String, default: '' },  // legacy: assigned shepherd (StaffUser id)
  shepherdName: { type: String, default: '' },     // denormalized snapshot for display
  // The check-up team: the members Shepherding sends out to visit and follow
  // up. They are the pool every shepherd is drawn from, so being on the team
  // is what makes someone assignable. A few of them are alumni, which is why
  // nothing here filters on membershipStage.
  onShepherdTeam: { type: Boolean, default: false, index: true },
  shepherdTeamSince: { type: Date, default: null },
  graduationYear: { type: String, default: '' },   // e.g. '2027' - optional, for a graduation milestone (section 36)
  // Said at registration: "I have already finished my studies." A claim, not a
  // stage - Shepherding confirms it, and only then does membershipStage become
  // 'alumni'. Self-declaring it would make Alumni Connect, which spans the
  // whole union, a directory anyone could write themselves into.
  registeredAsAlumni: { type: Boolean, default: false, index: true },
  // Moderation (section 19) - set by a Chapter Admin/Coordinator; a
  // restricted member can still read Community Chat, just not post.
  chatRestricted: { type: Boolean, default: false },
  // Birthday - month/day ONLY, never a year, so age can never be derived from this data.
  birthdayMonth: { type: Number, min: 1, max: 12, default: null },
  birthdayDay: { type: Number, min: 1, max: 31, default: null },
  // Engagement - used for the streak counter and badge calculations on the profile page.
  currentStreak: { type: Number, default: 0 },
  longestStreak: { type: Number, default: 0 },
  lastActiveDate: { type: String, default: '' }, // 'YYYY-MM-DD'
  bibleChaptersRead: { type: Number, default: 0 },
  // Password reset - token is a hash (never store the raw token), with a short expiry.
  resetTokenHash: { type: String, default: '' },
  resetTokenExpires: { type: Date, default: null },
  // Set when the password changes. A session signed in before this moment (a
  // lost phone, a shared computer) stops counting, the same way a leader's does.
  sessionsRevokedAt: { type: Date, default: null }
}, { timestamps: true });

// One account per email address, among accounts that have one. Replaces the
// old index, which required every account to have one (lib/memberAccount.js
// swaps them on start-up).
memberSchema.index({ email: 1 }, { unique: true, name: MEMBER_EMAIL_INDEX, partialFilterExpression: { email: { $gt: '' } } });

// phoneKey follows phone wherever a member is saved or updated, so no route
// can forget it.
memberSchema.pre('save', function keepPhoneKey() {
  if (this.isModified('phone') || this.phoneKey === undefined) this.phoneKey = phone.ghanaKey(this.phone);
});
function phoneKeyInUpdate() {
  const update = this.getUpdate() || {};
  const set = update.$set || update;
  if (Object.prototype.hasOwnProperty.call(set, 'phone')) set.phoneKey = phone.ghanaKey(set.phone);
}
memberSchema.pre('findOneAndUpdate', phoneKeyInUpdate);
memberSchema.pre('updateOne', phoneKeyInUpdate);
memberSchema.pre('updateMany', phoneKeyInUpdate);

const notificationSchema = new Schema({
  id: { type: String, required: true, unique: true },
  // Blank chapterId = national broadcast, visible to every chapter - mirrors
  // the NATIONAL marker used across the rest of the schema (section 44).
  chapterId: { type: String, default: '', index: true },
  title: String,
  body: String,
  url: { type: String, default: '/index.html' },
  // 'department' and 'executive' are what the executive portal sends when a
  // portfolio holder messages their department or an officer messages the
  // chapter. They were missing from this list, so every department
  // announcement failed validation on save and never reached anyone.
  source: { type: String, enum: ['admin', 'system', 'department', 'executive'], default: 'admin' },
  // Set only when this is a department's own announcement. A department
  // announcement was being stored chapter-wide, so "Ushering meets at 5pm"
  // reached every member of the chapter while the sender was told it had
  // reached only their department. Blank means everyone in the chapter.
  departmentId: { type: String, default: '', index: true },
  createdAt: { type: Date, default: Date.now }
});

// Read on every page view, newest first, for one chapter: this is the index
// that query walks.
notificationSchema.index({ chapterId: 1, createdAt: -1 });

const pushSubscriptionSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true }, // denormalized from the member at subscribe time
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: String,
    auth: String
  },
  memberId: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// Counts, never people (lib/metrics.js): how many times something happened
// on a day. No member id, address or device is ever stored here.
const metricSchema = new Schema({
  key: { type: String, required: true },
  day: { type: String, required: true },   // 'YYYY-MM-DD'
  count: { type: Number, default: 0 }
});
metricSchema.index({ key: 1, day: 1 }, { unique: true });

// A request sent again (lib/idempotency.js): a phone that lost signal sends
// what it queued when it is back, and may send it twice if the answer was lost
// on the way. Each such request carries a key; the first answer is kept here
// for a day and given again for the same key, so nothing happens twice.
const idempotencyKeySchema = new Schema({
  id: { type: String, required: true, unique: true },  // hash of who + method + path + the key
  state: { type: String, enum: ['working', 'done'], default: 'working' },
  status: { type: Number, default: 0 },
  body: { type: Schema.Types.Mixed, default: null },
  expireAt: { type: Date, required: true }
}, { timestamps: true });
idempotencyKeySchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

// A 6-digit code sent by SMS (lib/smsCode.js): to sign in, to reset a
// password, to sign up without one, or to confirm it is you. One row per
// number and purpose. The code itself is never stored, only a keyed hash of
// it; it works for 10 minutes and 5 tries. `sends` remembers when codes went to
// the number, for a day, so nobody can text a number over and over; the row is
// then removed (purgeAt).
const phoneCodeSchema = new Schema({
  phoneKey: { type: String, required: true },       // 233XXXXXXXXX (lib/phone.js)
  purpose: { type: String, required: true, enum: ['signin', 'reset', 'signup', 'confirm'] },
  codeHash: { type: String, default: '' },
  expiresAt: { type: Date, default: null },
  attempts: { type: Number, default: 0 },
  sends: { type: [Date], default: [] },
  purgeAt: { type: Date, default: null }
}, { timestamps: true });
phoneCodeSchema.index({ phoneKey: 1, purpose: 1 }, { unique: true });
phoneCodeSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

// The visitor check-in code Shepherding shows at the door (routes/door-checkin.js):
// a QR code for one chapter's service on one day. Scanned, it opens a short
// form where a visitor gives their name and number and is checked in. It works
// only on its own day, and Shepherding can turn it off at any time.
// A fingerprint station: the church computer at the door, running the
// fingerprint bridge (fingerprint-bridge/). It signs in with a key Shepherding
// makes for it, which is shown once and kept here only as a hash. The
// fingerprints themselves never come here: the bridge keeps them on that
// computer, and tells the app only who was recognised.
const fingerprintStationSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, required: true, index: true },
  name: { type: String, default: 'Door' },
  keyHash: { type: String, required: true, unique: true },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' },
  lastSeenAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  closedBy: { type: String, default: '' }
}, { timestamps: true });

const doorCodeSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, required: true, index: true },
  date: { type: String, required: true },          // 'YYYY-MM-DD', the only day it works
  serviceType: { type: String, default: 'sunday' },
  token: { type: String, required: true, unique: true }, // what the QR code carries; random, never an id
  active: { type: Boolean, default: true },
  uses: { type: Number, default: 0 },               // check-ins made with it
  createdBy: { type: String, default: '' },
  closedAt: { type: Date, default: null },
  closedBy: { type: String, default: '' }
}, { timestamps: true });

const systemStateSchema = new Schema({
  singleton: { type: String, default: 'main', unique: true },
  lastBirthdayNotifDate: { type: String, default: '' }, // 'YYYY-MM-DD', prevents duplicate daily pushes
  // A scheduled job's lock (lib/jobLock.js): one row per job, singleton 'lock:<job>'.
  lockedUntil: { type: Date, default: null },
  lockHolder: { type: String, default: '' },
  // When something was switched on, e.g. 'leader2fa': the day the second step
  // for leaders began to be enforced, which their 14 days count from.
  startedAt: { type: Date, default: null },
  // The env admin's first-steps list (row 'firstRun:admin'), as on a leadership account.
  firstRun: { type: Schema.Types.Mixed, default: null }
});

// Shepherding record: extends a Member (or a non-member visitor) with pastoral-care
// details the Shepherding Head maintains by hand. Auto-imported fields (name, email,
// phone, department, birthday, profile photo) are read live from the Member record
// at query time rather than duplicated here - this schema only stores what can't
// come from anywhere else.
const shepherdingRecordSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, default: '' }, // linked Member.id, blank if this is a manually-added visitor
  // Manual fields, always used (covers both linked members and standalone visitor entries):
  name: { type: String, default: '' }, // only used when memberId is blank (visitor with no account)
  phone: { type: String, default: '' }, // only used when memberId is blank
  // Also only for someone with no account: what the chapter's own list says
  // about them (lib/peopleImport.js), until they open an account of their own.
  email: { type: String, default: '' },
  level: { type: String, default: '' },
  programme: { type: String, default: '' },
  department: { type: String, default: '' }, // Department.id
  birthdayMonth: { type: Number, min: 1, max: 12, default: null },
  birthdayDay: { type: Number, min: 1, max: 31, default: null },
  // How they came to be on the list: added by hand, brought in from the
  // chapter's list, new at the door on a Sunday, or checked themselves in with
  // the visitor QR code (and so typed their own details, unchecked).
  origin: { type: String, enum: ['manual', 'import', 'checkin', 'qr'], default: 'manual' },
  // When they agreed, on the visitor form, to their details being kept.
  consentedAt: { type: Date, default: null },
  // Someone on the list who later opened an account (lib/listLink.js): this
  // record then carries memberId, and says how and when it was matched, so
  // Shepherding can see it and undo it if the match was wrong.
  linkedAt: { type: Date, default: null },
  linkedHow: { type: String, enum: ['', 'phone', 'email', 'hand'], default: '' },
  linkedBy: { type: String, default: '' },
  // The account already had care notes when it was matched, so the list record
  // was folded into them: there is no separate record to unlink back to.
  mergedFromList: { type: Boolean, default: false },
  address: { type: String, default: '' },
  emergencyContact: { type: String, default: '' },
  attendanceStatus: { type: String, enum: ['regular', 'irregular', 'inactive', 'new'], default: 'new' },
  lastContactDate: { type: String, default: '' }, // 'YYYY-MM-DD'
  pastoralNotes: { type: String, default: '' },
  imageFileId: { type: String, default: '' } // manually uploaded photo, used when there's no linked member photo
}, { timestamps: true });

const financeEntrySchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  entryType: { type: String, enum: ['income', 'expense'], required: true },
  // Income categories are fixed to match the church's actual income sources.
  // Expenses use a free-text category since expense types vary more.
  category: { type: String, required: true }, // income: momo | tithe | harvest | offertory | other. Expense: free text
  amount: { type: Number, required: true },
  date: { type: String, required: true }, // 'YYYY-MM-DD'
  description: { type: String, default: '' },
  recordedBy: { type: String, default: '' },
  // Finance-office fields - every real entry should be traceable back to how the
  // money moved and who handled it, the way an actual books department works.
  method: { type: String, enum: ['cash', 'momo', 'bank', 'cheque', 'other'], default: 'cash' },
  reference: { type: String, default: '' }, // MoMo transaction id, cheque number, receipt number...
  payee: { type: String, default: '' }, // who was paid (expense) or who gave (income), when it matters
  // Links the entry to a budget line so planned-vs-actual can be calculated
  // without re-typing anything. Blank means "outside the budget".
  budgetId: { type: String, default: '' },
  budgetLineId: { type: String, default: '' },
  // Money out above a certain size normally needs a second pair of eyes.
  approvalStatus: { type: String, enum: ['recorded', 'pending', 'approved', 'rejected'], default: 'recorded' },
  approvedBy: { type: String, default: '' },
  receiptFileId: { type: String, default: '' }, // scanned receipt / screenshot in GridFS
  // Who put this in front of the books. 'treasury' means the Treasurer filed
  // it - they hold the money and must account for every movement of it with
  // evidence, but they never write the ledger themselves; it stays 'pending'
  // until the Financial Secretary records it. 'finance' is the Finance office
  // or the Financial Secretary entering it directly.
  // 'online' is a payment a provider confirmed (lib/payments): it waits as
  // 'pending' for a person to approve, like any other money in.
  source: { type: String, enum: ['finance', 'treasury', 'online'], default: 'finance' },
  filedBy: { type: String, default: '' },   // the Treasurer who filed it
  reviewNote: { type: String, default: '' }, // why the Financial Secretary sent it back
  // A Sunday's offering names the service it was collected at, so the books
  // and that Sunday's attendance can be read side by side (routes/books.js).
  serviceDate: { type: String, default: '' }, // 'YYYY-MM-DD'
  serviceType: { type: String, default: '' }, // 'sunday' | 'midweek' | 'special'
  // 'import' when it came from the books the chapter kept before (lib/booksImport.js).
  origin: { type: String, default: '' }
}, { timestamps: true });

// A budget is a plan for a period (a semester, a term, a year). Each line is one
// planned income source or planned expense; actuals are never stored here - they
// are summed live from FinanceEntry records that point at the line, so the two
// can never drift out of sync.
const budgetLineSchema = new Schema({
  lineId: { type: String, required: true },
  lineType: { type: String, enum: ['income', 'expense'], required: true },
  category: { type: String, required: true },
  plannedAmount: { type: Number, default: 0 },
  notes: { type: String, default: '' }
}, { _id: false });

const budgetSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: { type: String, required: true }, // e.g. "2025/26 Academic Year"
  startDate: { type: String, required: true }, // 'YYYY-MM-DD'
  endDate: { type: String, required: true },
  status: { type: String, enum: ['draft', 'active', 'closed'], default: 'draft' },
  notes: { type: String, default: '' },
  lines: { type: [budgetLineSchema], default: [] },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

// One Sunday (or midweek) service register. Per-person marks live in `marks`
// so a whole service is a single document - fast to save from the portal and
// fast to read back for attendance history.
const attendanceMarkSchema = new Schema({
  memberId: { type: String, default: '' },   // an ACONSU account holder
  recordId: { type: String, default: '' },   // a shepherding visitor record with no account
  name: { type: String, default: '' },       // snapshot of the name at the time it was taken
  status: { type: String, enum: ['present', 'absent', 'excused'], default: 'absent' },
  at: { type: Date, default: null }          // when they were checked in at the door
}, { _id: false });

const attendanceRecordSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  date: { type: String, required: true }, // 'YYYY-MM-DD'. One register per date + serviceType
  serviceType: { type: String, enum: ['sunday', 'midweek', 'special'], default: 'sunday' },
  title: { type: String, default: '' },
  marks: { type: [attendanceMarkSchema], default: [] },
  // Headcounts for people who were in the room but aren't on any list.
  visitorCount: { type: Number, default: 0 },
  notes: { type: String, default: '' },
  recordedBy: { type: String, default: '' },
  // Goes up by one with every save. Several phones check people in at once on
  // a Sunday, so a save only lands on the version it was worked out from
  // (lib/attendance.js); otherwise it is worked out again on the newer one.
  rev: { type: Number, default: 0 }
}, { timestamps: true });

// Publicity: an announcement queued to go out at a chosen time, on the channels
// they pick. A scheduled item stays 'scheduled' until the sender loop picks it
// up; sending is recorded on the same document so nothing goes out twice.
const scheduledNotificationSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true }, // blank = national announcement
  title: { type: String, required: true },
  body: { type: String, required: true },
  url: { type: String, default: '/index.html' },
  channels: { type: [String], default: ['app'] }, // 'app' (in-app + push) and/or 'sms'
  audience: { type: String, default: 'all' }, // 'all' | 'members' | 'department:<departmentId>'
  scheduledFor: { type: Date, required: true },
  status: { type: String, enum: ['scheduled', 'sent', 'cancelled', 'failed'], default: 'scheduled' },
  sentAt: { type: Date, default: null },
  result: { type: String, default: '' }, // short human-readable outcome, shown in the portal
  createdBy: { type: String, default: '' }
}, { timestamps: true });

// Every SMS attempt, kept so publicity can see what actually reached people
// and so a failed batch can be understood after the fact.
const smsLogSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  to: { type: String, required: true },
  body: { type: String, default: '' },
  status: { type: String, enum: ['sent', 'failed', 'skipped'], default: 'sent' },
  detail: { type: String, default: '' },
  sourceId: { type: String, default: '' }, // the notification this SMS belonged to
  createdAt: { type: Date, default: Date.now }
});

// Portal accounts for the union's leaders. Created and managed by the admin
// (or, going forward, the National/Chapter Coordinator) - one account per
// person, per role, so a leader can be added or removed without anyone
// sharing a password.
//
// Role hierarchy note (see lib/roles.js for the full picture): 'coordinator'
// is the Chapter Coordinator - the name is unchanged from before multi-chapter
// support existed (nothing live depends on renaming it), but its authority is
// now the top of an individual chapter rather than a read-only rollup.
// 'nationalCoordinator' sits above every chapter; leave chapterId blank for
// that role only. Every other role requires a chapterId.
const staffUserSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '' }, // blank only valid for nationalCoordinator
  // Optional link to this person's own Member profile, so their office login
  // stays separate while their public identity (badges, attendance, digital
  // card) stays on the one profile everyone else has - see the audit notes on
  // why this is a deliberate middle ground rather than a full account merge.
  memberId: { type: String, default: '' },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, default: '' },
  role: {
    type: String,
    enum: [
      'nationalCoordinator', 'coordinator', 'chapterAdmin', 'executive',
      'finance', 'shepherding', 'publicity', 'welfare',
      // The Media office: the live stream and the sermons (routes/media.js).
      'media',
      // A Patron sits on the national council and nowhere else. National
      // (blank chapterId) or a chapter's own. They administer nothing: their
      // only power anywhere in the system is to read the council and speak in
      // it, which is exactly what a patron is for.
      'patron'
    ],
    required: true
  },
  passwordHash: { type: String, required: true },
  active: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null },
  // Term of office. A chapter executive is elected for one academic year;
  // termEndsAt is the deadline itself, compared against the clock on every
  // authorization check (see currentStaff in server.js), so a lapsed term
  // fails closed everywhere at once without a scheduled job having to run.
  // null - every other office - means no term limit.
  termYear: { type: String, default: '' },   // e.g. '2026/2027'
  termEndsAt: { type: Date, default: null },
  // When this account's existing sessions were invalidated - set whenever
  // authority is taken away (term ended, disabled, role changed, password
  // reset). Persisted rather than held only in memory because sessions now
  // outlive a restart; see loadStaffRevocations() in server.js.
  sessionsRevokedAt: { type: Date, default: null },
  // When the holder last chose their own password. null means it is still the
  // starting password the Coordinator set, which the portal says out loud.
  passwordChangedAt: { type: Date, default: null },
  // Set when someone is appointed (or their password is reset): the password
  // they were given is not theirs, so the first sign-in only lets them choose
  // one of their own. The starting password stops working after a short while.
  mustChangePassword: { type: Boolean, default: false },
  startingPasswordExpiresAt: { type: Date, default: null },
  // Hand-over. When an office changes hands the outgoing account is ended, not
  // deleted, and points at whoever took over, so the trail stays readable.
  positionKey: { type: String, default: '' },     // the office held, copied from the roster card at appointment
  endedAt: { type: Date, default: null },
  handedOverTo: { type: String, default: '' },    // staff id of the successor
  // The second step at sign-in (lib/totp.js, lib/secondStep.js). The secret is
  // kept sealed; recovery codes only as hashes. totpLastStep blocks a code
  // being used twice.
  totpSecretEnc: { type: String, default: '' },
  totpPendingEnc: { type: String, default: '' },  // being set up, not yet confirmed
  totpEnabledAt: { type: Date, default: null },
  totpLastStep: { type: Number, default: 0 },
  totpRecoveryHashes: { type: [String], default: [] },
  // Wrong tries in a row, and when the account may be tried again.
  failedSignIns: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  // What happened to the account's sign-in, and who did it: second step set
  // up, turned off or reset, recovery codes used or renewed, locked. Newest last.
  securityLog: { type: [{ at: Date, what: String, by: String, _id: false }], default: [] },
  // The Today screen's first-steps list, per portal: { finance: { done: ['ledger'], hidden: false } }
  // (routes/today.js).
  firstRun: { type: Schema.Types.Mixed, default: {} },
  handedOverFrom: { type: String, default: '' }   // staff id of the predecessor
}, { timestamps: true });

const sermonSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  title: String,
  speaker: String,
  date: String,
  type: String,
  url: String,
  description: String,
  // Set when the sermon is a YouTube video: its picture, and which live
  // stream it was saved from (so one stream is not saved twice).
  videoId: { type: String, default: '' },
  thumbnailUrl: { type: String, default: '' },
  fromLiveId: { type: String, default: '' }
}, { timestamps: true });

// Reusable public content for Phase 7. Keeping the common publishing fields
// together avoids a separate, near-identical database collection for each
// content page while retaining a typed category for filtering and access.
const contentItemSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true }, // blank = national
  kind: { type: String, enum: ['live_service', 'seminar', 'weekly_highlight', 'ebook', 'founder', 'church_info', 'aconsu_info'], required: true },
  title: { type: String, required: true },
  summary: { type: String, default: '' },
  body: { type: String, default: '' },
  imageFileId: { type: String, default: '' },
  previewUrl: { type: String, default: '' },
  resourceUrl: { type: String, default: '' },
  resourceFileId: { type: String, default: '' },
  category: { type: String, default: '' },
  eventDate: { type: String, default: '' },
  published: { type: Boolean, default: true },
  featured: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
  createdBy: { type: String, default: '' },
  // A live service run from the Media portal: '' (posted the old way, a link
  // and nothing more), 'upcoming', 'live' or 'ended'. Only 'live' puts the
  // "Live now" banner on the home page.
  liveState: { type: String, enum: ['', 'upcoming', 'live', 'ended'], default: '' },
  startsAt: { type: Date, default: null },
  wentLiveAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  sermonId: { type: String, default: '' }
}, { timestamps: true });

// The Media office's own setup for a chapter: its YouTube channel, and this
// Sunday's checklist, shared by the whole team so each sees what is done.
const mediaDeskSchema = new Schema({
  chapterId: { type: String, required: true, unique: true, index: true },
  youtubeChannelId: { type: String, default: '' },
  youtubeChannelUrl: { type: String, default: '' },
  serviceTitle: { type: String, default: 'Sunday Service' },
  checklistDate: { type: String, default: '' },
  checklistDone: { type: [String], default: [] },
  updatedBy: { type: String, default: '' }
}, { timestamps: true });

// A passkey: the fingerprint or face unlock of one phone or computer, which
// signs the person in to the app and to their office's portal (routes/passkeys.js).
// Only the public half is kept here; the private half never leaves the device.
const passkeySchema = new Schema({
  id: { type: String, required: true, unique: true },
  memberId: { type: String, required: true, index: true },
  credentialId: { type: String, required: true, unique: true }, // base64url
  publicKey: { type: String, required: true },                  // base64url (COSE)
  counter: { type: Number, default: 0 },
  transports: { type: [String], default: [] },
  rpId: { type: String, default: '' },
  deviceName: { type: String, default: '' },
  lastUsedAt: { type: Date, default: null }
}, { timestamps: true });

const joinRequestSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  departmentId: String,
  name: String,
  email: String,
  phone: String,
  level: String,
  message: String,
  status: { type: String, default: 'new' },
  createdAt: { type: Date, default: Date.now }
});

const prayerRequestSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: String,
  email: String,
  request: String,
  isPrivate: Boolean, // kept for backward compatibility. Visibility below is authoritative going forward
  // Who can see it (section 18): public (the Prayer Wall), private (staff
  // only, e.g. Shepherding/Publicity), shepherd_only (pastoral-care team
  // only), or anonymous (public wall, but the name is never shown).
  visibility: { type: String, enum: ['public', 'private', 'shepherd_only', 'anonymous'], default: 'private' },
  memberId: { type: String, default: '' }, // if submitted while logged in
  prayingMemberIds: { type: [String], default: [] }, // who tapped "I'm praying for you"
  answered: { type: Boolean, default: false },
  testimony: { type: String, default: '' },
  answeredAt: { type: Date, default: null },
  status: { type: String, default: 'new' },
  createdAt: { type: Date, default: Date.now }
});

// ============================================================
// Form Builder (section 11) - reusable across event registration,
// travelling-event sign-ups, executive info, department activities, welfare
// and anything else a chapter needs to collect structured answers for.
// ============================================================
const formFieldSchema = new Schema({
  id: { type: String, required: true },
  label: { type: String, required: true },
  type: {
    type: String,
    enum: ['short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'date', 'time', 'phone', 'email', 'file'],
    required: true
  },
  required: { type: Boolean, default: false },
  options: { type: [String], default: [] }, // multiple_choice / checkboxes / dropdown
  order: { type: Number, default: 0 }
}, { _id: false });

const formSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  // What this form is for - purely descriptive/organisational; every
  // category is built on the same generic field/submission engine.
  category: {
    type: String,
    enum: ['event_registration', 'travelling_event', 'executive', 'department', 'welfare', 'custom'],
    default: 'custom'
  },
  linkedEventId: { type: String, default: '' }, // set when category === 'event_registration' / 'travelling_event'
  fields: { type: [formFieldSchema], default: [] },
  isOpen: { type: Boolean, default: true },
  closesAt: { type: String, default: '' }, // ISO datetime string, optional
  createdBy: { type: String, default: '' }
}, { timestamps: true });

const formSubmissionSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  formId: { type: String, required: true, index: true },
  memberId: { type: String, default: '' }, // set when submitted while logged in
  submitterName: { type: String, default: '' },  // convenience snapshot - never requires a join to display a list
  submitterEmail: { type: String, default: '' },
  answers: { type: Schema.Types.Mixed, default: {} }, // { [fieldId]: value }
  createdAt: { type: Date, default: Date.now }
});

// ============================================================
// Bible Study (section 16) - always linked to a real passage, so a study
// entry can jump straight into the existing Bible reader rather than
// repeating scripture text here.
// ============================================================
const bibleStudySchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  topic: { type: String, required: true },
  date: { type: String, default: '' },
  scriptureReference: { type: String, default: '' }, // e.g. "John 3:1-21". Parsed by the Bible reader link
  studyMaterial: { type: String, default: '' },
  questions: { type: [String], default: [] },
  notes: { type: String, default: '' },
  resources: { type: [String], default: [] }, // free-text titles/links
  createdBy: { type: String, default: '' }
}, { timestamps: true });

// ============================================================
// Sermon Notes (section 17) - personal, member-owned; never visible to
// anyone but the member who wrote them (and admins, only for moderation).
// ============================================================
const sermonNoteSchema = new Schema({
  id: { type: String, required: true, unique: true },
  memberId: { type: String, required: true, index: true },
  chapterId: { type: String, default: '' },
  sermonTitle: { type: String, default: '' },
  preacher: { type: String, default: '' },
  date: { type: String, default: '' },
  scripture: { type: String, default: '' },
  notes: { type: String, default: '' },
  summary: { type: String, default: '' },
  keyLessons: { type: String, default: '' },
  reflections: { type: String, default: '' }
}, { timestamps: true });

const testimonySchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: String,
  testimony: String,
  published: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const contactMessageSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: String,
  email: String,
  message: String,
  status: { type: String, default: 'new' },
  createdAt: { type: Date, default: Date.now }
});

const settingsSchema = new Schema({
  singleton: { type: String, default: 'main', unique: true },
  fellowshipName: String,
  fullName: String,
  tagline: String,
  verseOfTheWeek: String,
  address: String,
  email: String,
  phone: String,
  whatsapp: String,
  instagram: String,
  facebook: String,
  youtube: String,
  twitter: String,
  tiktok: String,
  telegram: String,
  spotify: String,
  homeHeaderImageFileId: { type: String, default: '' },
  // The union's home banner look, as on a chapter (homeHeader there).
  homeHeader: { type: Schema.Types.Mixed, default: {} },
  // The union's brand colour, #RRGGBB, or '' for the built-in default (lib/brand.js).
  brandColor: { type: String, default: '' },
  // The Christmas look: 'auto' (1 December to 6 January), 'christmas' (on) or 'off'. See lib/season.js.
  season: { type: String, default: 'auto' },
  nextServiceLabel: String,
  // Where each office's copy of an incoming message should go. Blank falls back
  // to the main contact email above, so nothing is ever silently dropped.
  shepherdingEmail: String,
  financeEmail: String,
  publicityEmail: String,
  // The national council's standing meeting. Global rather than per-chapter,
  // because the council is the whole union meeting as one body. Only the
  // National Coordinator sets it.
  council: {
    meetingUrl: { type: String, default: '' },     // Zoom/Meet link
    meetingLabel: { type: String, default: '' },   // e.g. 'Monthly Council Meeting'
    meetingAt: { type: String, default: '' },      // free text: 'First Saturday, 7:00 PM'
    notice: { type: String, default: '' }          // a standing note shown above the discussion
  },
  // The wider church every chapter belongs to. Global for the same reason the
  // council block above is: there is one Apostles' Continuation Church, and a
  // chapter is a fraction of it. Only the National Coordinator sets this.
  church: {
    name: { type: String, default: '' },           // "The Apostles' Continuation Church"
    blurb: { type: String, default: '' },          // a sentence about the wider church
    logoFileId: { type: String, default: '' }      // the church's own logo, not a chapter's
  },
  // When what Global held was moved to ACONSU-KNUST, and what it was, so
  // nothing was lost. See lib/globalMove.js.
  movedToChapter: { type: Schema.Types.Mixed, default: null },
  // Whether the National Coordinator appears on the public leadership lists
  // (the About page, the national executives). Off until they choose to be
  // seen; the council, which is members only, always lists them.
  showNationalCoordinator: { type: Boolean, default: false }
});

// ============================================================
// The founding fathers of the church.
//
// DELIBERATELY WITHOUT A chapterId. Every other roster in this file is scoped
// to a chapter, because a chapter's leaders are its own and must not show up
// in another chapter's lists. These are the opposite case: there is one set of
// founders for the whole church, and every chapter displays the same men.
// Giving this a chapterId would mean each chapter typing them in separately,
// and the first typo would leave the church with two different accounts of who
// founded it.
//
// Only the National Coordinator writes these; every chapter reads them.
// ============================================================
const churchFounderSchema = new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  role: { type: String, default: '' },             // Founder, Chairman, General Secretary...
  about: { type: String, default: '' },
  imageFileId: { type: String, default: '' },
  // One who has gone. Said in a line under the card rather than done to his
  // picture, so his card reads like the others'.
  inMemoriam: { type: Boolean, default: false },
  order: { type: Number, default: 0 }
}, { timestamps: true });

// ============================================================
// Groups (section 20) - Bible Study / Prayer / Fellowship / Department /
// Cell / other. Distinct from Department (section 21): a Department is a
// chapter's formal organisational unit; a Group is a smaller, informal
// gathering that can optionally sit under one (linkedDepartmentId).
// ============================================================
const groupSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  name: { type: String, required: true },
  type: { type: String, enum: ['bible_study', 'prayer', 'fellowship', 'department', 'cell', 'other'], default: 'other' },
  description: { type: String, default: '' },
  linkedDepartmentId: { type: String, default: '' },
  leaderMemberId: { type: String, default: '' },
  leaderName: { type: String, default: '' },
  meetingDay: { type: String, default: '' },
  meetingTime: { type: String, default: '' },
  meetingLocation: { type: String, default: '' },
  // A map link for the place (Google Maps' Share link, or Apple Maps or
  // OpenStreetMap), and what the app read from it to draw the map: the exact
  // spot, the place's name, or Google's embed link. See lib/maps.js.
  mapUrl: { type: String, default: '' },
  mapPlace: { type: Schema.Types.Mixed, default: null },
  memberIds: { type: [String], default: [] },
  resources: { type: [{ title: String, url: String }], default: [] },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

// A group's combined announcement/discussion feed - a leader's post can be
// flagged as an announcement (pinned to the top); anything else is just
// members talking. One feed rather than two separate systems.
const groupPostSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  groupId: { type: String, required: true, index: true },
  authorMemberId: { type: String, default: '' },
  authorName: { type: String, default: '' },
  // A department chat message can be photos or a PDF alone, with no words.
  body: { type: String, default: '' },
  isAnnouncement: { type: Boolean, default: false },
  // A department's chat (routes/department-chat.js) keeps its messages here
  // too, under groupId "dept:<department id>": a reply names the message it
  // answers, the head can pin a message, and the head's own are marked.
  parentId: { type: String, default: '' },
  pinned: { type: Boolean, default: false },
  authorRole: { type: String, default: '' },
  // Photos and PDFs sent with a department chat message. The files are kept
  // as private ones (category 'department-chat'), opened only by the
  // department's members and head.
  attachments: {
    type: [{ _id: false, fileId: String, name: String, contentType: String, size: Number }],
    default: []
  },
  createdAt: { type: Date, default: Date.now }
});

const groupMeetingSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  groupId: { type: String, required: true, index: true },
  date: { type: String, required: true },
  topic: { type: String, default: '' },
  location: { type: String, default: '' },
  mapUrl: { type: String, default: '' },
  attendeeMemberIds: { type: [String], default: [] },
  notes: { type: String, default: '' },
  recordedBy: { type: String, default: '' }
}, { timestamps: true });

// A department's own meeting register, kept out of AttendanceRecord on
// purpose: that collection is the chapter's *service* register, and a dozen
// places average and report over it (the Rule-of-4 attendance KPI among
// them). Folding department meetings in would quietly skew every one of
// those. Sub-unit attendance already lives apart in this codebase - this is
// groupMeetingSchema's shape, for departments.
const departmentMeetingSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  departmentId: { type: String, required: true, index: true },
  date: { type: String, required: true },
  topic: { type: String, default: '' },
  location: { type: String, default: '' },
  attendeeMemberIds: { type: [String], default: [] },
  notes: { type: String, default: '' },
  recordedBy: { type: String, default: '' }
}, { timestamps: true });

// ============================================================
// Community Chat (section 19) - chapter-wide discussion, separate from a
// Group's own feed. Moderation is deliberately simple: hide (soft-delete,
// so nothing is destroyed outright), report, and restrict a member from
// posting further (Member.chatRestricted, checked at post time).
// ============================================================
const chatTopicSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  title: { type: String, required: true },
  createdByMemberId: { type: String, default: '' },
  createdByName: { type: String, default: '' },
  locked: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const chatMessageSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  topicId: { type: String, required: true, index: true },
  authorMemberId: { type: String, default: '' },
  authorName: { type: String, default: '' },
  body: { type: String, required: true },
  reportCount: { type: Number, default: 0 },
  hidden: { type: Boolean, default: false }, // moderator soft-delete. Content stays for audit, just stops showing
  hiddenBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// ============================================================
// Volunteer / Service Scheduling (section 23)
// ============================================================
const volunteerAssignmentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  eventId: { type: String, required: true, index: true },
  role: {
    type: String,
    enum: ['usher', 'prayer_team', 'media', 'musician', 'protocol', 'publicity', 'transport', 'other'],
    required: true
  },
  memberId: { type: String, required: true },
  memberName: { type: String, default: '' },
  status: { type: String, enum: ['assigned', 'confirmed', 'declined'], default: 'assigned' },
  notes: { type: String, default: '' },
  assignedBy: { type: String, default: '' },
  // Which time of the event this is for (its series date, lib/recurrence.js):
  // a repeating event's volunteers are asked for each time afresh.
  occurrenceDate: { type: String, default: '' }
}, { timestamps: true });

// ============================================================
// Member Milestones (section 36) - birthdays already have their own
// automatic daily check (see server.js); this covers the ones that need a
// human to notice and log them: graduation, a new executive appointment,
// membership anniversaries, or anything else worth celebrating.
// ============================================================
const milestoneSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  // Not required - an executive-appointment milestone can fire for a staff
  // account with no linked Member profile yet (see server.js: logMilestone).
  memberId: { type: String, default: '' },
  memberName: { type: String, default: '' },
  type: { type: String, enum: ['graduation', 'executive_appointment', 'membership_anniversary', 'other'], default: 'other' },
  note: { type: String, default: '' },
  loggedBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// ============================================================
// Welfare (section 33) - a member's own request, or a referral Shepherding
// notices during pastoral care (section 7, 22). Sensitive by nature: only
// welfare officers and chapter leadership ever see the description/notes in
// full - see requireWelfareAccess in server.js.
// ============================================================
const welfareRequestSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, default: '' },
  memberName: { type: String, default: '' },
  category: { type: String, enum: ['financial', 'medical', 'bereavement', 'academic', 'other'], default: 'other' },
  description: { type: String, default: '' },
  amountRequested: { type: Number, default: 0 },
  status: { type: String, enum: ['submitted', 'under_review', 'approved', 'declined', 'fulfilled'], default: 'submitted' },
  notes: { type: String, default: '' }, // welfare-officer-only case notes
  referredBy: { type: String, default: '' }, // set when Shepherding raises it on someone's behalf
  handledBy: { type: String, default: '' }
}, { timestamps: true });

// ============================================================
// Giving (section 32) - deliberately NOT a live payment gateway (no card
// charging happens anywhere in this codebase). A member is shown their
// chapter's real MoMo/bank details (Chapter.payment) and logs what they
// sent; Finance reconciles each claim into a real ledger entry or rejects
// it. This is the same "manual, honest, no pretending" pattern the app
// already uses for SMS/email - nothing here claims to move money it can't
// actually move.
// ============================================================
const givingIntentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, default: '' },
  memberName: { type: String, default: '' },
  amount: { type: Number, required: true },
  purpose: { type: String, enum: ['momo', 'tithe', 'harvest', 'offertory', 'other'], default: 'other' },
  method: { type: String, enum: ['momo', 'bank', 'cash', 'other'], default: 'momo' },
  reference: { type: String, default: '' }, // the transaction id/reference the member provides
  status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending' },
  matchedFinanceEntryId: { type: String, default: '' }, // set once Finance confirms it into the real ledger
  // Tithe goes to Welfare's own account, so a confirmed tithe lands in the
  // welfare book rather than the treasury ledger. One of these two is set,
  // never both: which one says whose purse actually received the money.
  matchedWelfareEntryId: { type: String, default: '' },
  // Confirming is somebody saying "I looked at the account and the money is
  // there". The date it landed is not always the day anyone got round to
  // checking, so it is recorded separately from confirmedAt rather than
  // assumed to be today.
  receivedOn: { type: String, default: '' },   // 'YYYY-MM-DD', as the account shows it
  confirmedAt: { type: Date, default: null },  // when somebody checked
  reviewNotes: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  // Giving without an account (Phase 6): 'guest', with no memberId, the name
  // they gave in memberName, and a receipt link of their own (receiptToken)
  // to see whether it arrived. 'member' for everyone signed in.
  source: { type: String, enum: ['member', 'guest'], default: 'member' },
  // The number it was sent from and its network, so Finance can find it on
  // the account's statement; a guest's receipt goes to it by SMS too.
  payerNumber: { type: String, default: '' },
  payerNetwork: { type: String, default: '' },
  receiptToken: { type: String, default: '', index: true },
  // What the account actually received, as Finance confirms it: the giver's
  // own figure is what they say they sent, never trusted as what arrived.
  amountReceived: { type: Number, default: null },
  // A payment provider's own reference, for a provider added later
  // (lib/payments). Blank in the manual way.
  provider: { type: String, default: 'manual' },
  providerRef: { type: String, default: '', index: true },
  // Something about it needs a person's eyes before it counts (a provider
  // reporting a different amount, say).
  needsReview: { type: Boolean, default: false }
}, { timestamps: true });

// ============================================================
// The welfare purse (a separate book on purpose).
//
// Welfare collects tithe and the semester welfare dues into its OWN MoMo
// account and answers for it to the Chapter Coordinator and the executive
// body. That is a different purse from the chapter treasury the Treasurer
// holds and the Financial Secretary records, so it is a different book:
// folding these rows into financeEntries would overstate the treasury and
// lose the fact that this money was never in it.
//
// What makes it accountable is not that it lives with the rest of the money -
// it does not - but that the Coordinator and the executive body can read it
// whole, at any time, without asking the person holding it.
// ============================================================
const welfareEntrySchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  entryType: { type: String, enum: ['income', 'expense'], required: true },
  category: { type: String, default: 'other' },
  amount: { type: Number, required: true },
  date: { type: String, default: '' },              // yyyy-mm-dd, as the rest of the app keeps dates
  description: { type: String, default: '' },
  method: { type: String, enum: ['momo', 'cash', 'bank', 'other'], default: 'momo' },
  reference: { type: String, default: '' },          // the MoMo transaction id, where there is one
  // Dues are owed by a person, so an income row can name the member who paid.
  memberId: { type: String, default: '' },
  memberName: { type: String, default: '' },
  payee: { type: String, default: '' },              // who an expense went to
  receiptFileId: { type: String, default: '' },
  term: { type: String, default: '' },               // e.g. '2026/27 Sem 1', for dues
  recordedBy: { type: String, default: '' },
  // Who recorded it, as a link rather than a name. The Welfare head gives like
  // anybody else, and when they do they are recording their own money - which
  // is not wrong, but it is exactly the thing an overseer should be able to
  // pick out. Compared by id because two people can share a name and a name
  // can be corrected later.
  recordedByMemberId: { type: String, default: '' }
}, { timestamps: true });

const retentionAlertSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, required: true, index: true },
  memberName: { type: String, default: '' },
  daysAbsent: { type: Number, default: 0 },
  lastPresentDate: { type: String, default: '' },
  status: { type: String, enum: ['open', 'contacted', 'resolved'], default: 'open' },
  alertType: { type: String, enum: ['inactivity_30d'], default: 'inactivity_30d' },
  notes: { type: String, default: '' },
  createdBy: { type: String, default: 'system' },
  handledBy: { type: String, default: '' }
}, { timestamps: true });

const onboardingTaskSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  memberId: { type: String, required: true, index: true },
  memberEmail: { type: String, default: '' },
  memberName: { type: String, default: '' },
  sequence: { type: String, enum: ['day0_welcome', 'day3_cell_invite'], required: true },
  sendAt: { type: Date, required: true },
  status: { type: String, enum: ['scheduled', 'sent', 'skipped', 'failed'], default: 'scheduled' },
  result: { type: String, default: '' }
}, { timestamps: true });

const reconciliationBatchSchema = new Schema({
  id: { type: String, required: true, unique: true },
  chapterId: { type: String, default: '', index: true },
  intentIds: { type: [String], default: [] },
  financeEntryIds: { type: [String], default: [] },
  totalAmount: { type: Number, default: 0 },
  status: { type: String, enum: ['pending_approval', 'approved', 'rejected'], default: 'pending_approval' },
  createdBy: { type: String, default: '' },
  approvedBy: { type: String, default: '' },
  approvedAt: { type: Date, default: null },
  notes: { type: String, default: '' }
}, { timestamps: true });

const nationalFeatureSchema = new Schema({
  key: { type: String, required: true, unique: true },
  enabled: { type: Boolean, default: false },
  description: { type: String, default: '' }
}, { timestamps: true });

const nationalReportSchema = new Schema({
  reportDate: { type: Date, default: Date.now },
  region: { type: String, default: '' },
  continent: { type: String, default: '' },
  metrics: { type: Schema.Types.Mixed, default: {} }
}, { timestamps: true });


// A number the database moves on and hands back in one step, so no two
// requests ever get the same one: each chapter's next membership number
// (lib/membershipNumbers.js).
const counterSchema = new Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 }
});

module.exports = {
  MEMBER_EMAIL_INDEX,
  Counter: mongoose.model('Counter', counterSchema),
  THEME_MONTH_INDEX,
  Chapter: mongoose.model('Chapter', chapterSchema),
  FeatureFlags: mongoose.model('FeatureFlags', featureFlagsSchema),
  Form: mongoose.model('Form', formSchema),
  FormSubmission: mongoose.model('FormSubmission', formSubmissionSchema),
  BibleStudy: mongoose.model('BibleStudy', bibleStudySchema),
  SermonNote: mongoose.model('SermonNote', sermonNoteSchema),
  Group: mongoose.model('Group', groupSchema),
  GroupPost: mongoose.model('GroupPost', groupPostSchema),
  GroupMeeting: mongoose.model('GroupMeeting', groupMeetingSchema),
  DepartmentMeeting: mongoose.model('DepartmentMeeting', departmentMeetingSchema),
  ExecutiveMinute: mongoose.model('ExecutiveMinute', executiveMinuteSchema),
  SemesterOutline: mongoose.model('SemesterOutline', semesterOutlineSchema),
  BudgetCall: mongoose.model('BudgetCall', budgetCallSchema),
  BudgetSubmission: mongoose.model('BudgetSubmission', budgetSubmissionSchema),
  AnnouncementCall: mongoose.model('AnnouncementCall', announcementCallSchema),
  AnnouncementItem: mongoose.model('AnnouncementItem', announcementItemSchema),
  Committee: mongoose.model('Committee', committeeSchema),
  ChapterRequest: mongoose.model('ChapterRequest', chapterRequestSchema),
  DailyVerse: mongoose.model('DailyVerse', dailyVerseSchema),
  CouncilPost: mongoose.model('CouncilPost', councilPostSchema),
  ChatTopic: mongoose.model('ChatTopic', chatTopicSchema),
  ChatMessage: mongoose.model('ChatMessage', chatMessageSchema),
  VolunteerAssignment: mongoose.model('VolunteerAssignment', volunteerAssignmentSchema),
  Milestone: mongoose.model('Milestone', milestoneSchema),
  WelfareRequest: mongoose.model('WelfareRequest', welfareRequestSchema),
  WelfareEntry: mongoose.model('WelfareEntry', welfareEntrySchema),
  GivingIntent: mongoose.model('GivingIntent', givingIntentSchema),
  RetentionAlert: mongoose.model('RetentionAlert', retentionAlertSchema),
  OnboardingTask: mongoose.model('OnboardingTask', onboardingTaskSchema),
  ReconciliationBatch: mongoose.model('ReconciliationBatch', reconciliationBatchSchema),
  Department: mongoose.model('Department', departmentSchema),
  DepartmentRequest: mongoose.model('DepartmentRequest', departmentRequestSchema),
  AlumniProfile: mongoose.model('AlumniProfile', alumniProfileSchema),
  AlumniEntry: mongoose.model('AlumniEntry', alumniEntrySchema),
  AlumniDetail: mongoose.model('AlumniDetail', alumniDetailSchema),
  AlumniSpotlight: mongoose.model('AlumniSpotlight', alumniSpotlightSchema),
  MonthlyTheme: mongoose.model('MonthlyTheme', monthlyThemeSchema),
  MeetingRoom: mongoose.model('MeetingRoom', meetingRoomSchema),
  Event: mongoose.model('Event', eventSchema),
  Sermon: mongoose.model('Sermon', sermonSchema),
  ContentItem: mongoose.model('ContentItem', contentItemSchema),
  MediaDesk: mongoose.model('MediaDesk', mediaDeskSchema),
  Passkey: mongoose.model('Passkey', passkeySchema),
  JoinRequest: mongoose.model('JoinRequest', joinRequestSchema),
  PrayerRequest: mongoose.model('PrayerRequest', prayerRequestSchema),
  Testimony: mongoose.model('Testimony', testimonySchema),
  ContactMessage: mongoose.model('ContactMessage', contactMessageSchema),
  Settings: mongoose.model('Settings', settingsSchema),
  CustomPage: mongoose.model('CustomPage', customPageSchema),
  EventRegistration: mongoose.model('EventRegistration', eventRegistrationSchema),
  Executive: mongoose.model('Executive', executiveSchema),
  Member: mongoose.model('Member', memberSchema),
  Notification: mongoose.model('Notification', notificationSchema),
  PushSubscription: mongoose.model('PushSubscription', pushSubscriptionSchema),
  SystemState: mongoose.model('SystemState', systemStateSchema),
  DoorCode: mongoose.model('DoorCode', doorCodeSchema),
  FingerprintStation: mongoose.model('FingerprintStation', fingerprintStationSchema),
  PhoneCode: mongoose.model('PhoneCode', phoneCodeSchema),
  IdempotencyKey: mongoose.model('IdempotencyKey', idempotencyKeySchema),
  Metric: mongoose.model('Metric', metricSchema),
  ShepherdingRecord: mongoose.model('ShepherdingRecord', shepherdingRecordSchema),
  FinanceEntry: mongoose.model('FinanceEntry', financeEntrySchema),
  Budget: mongoose.model('Budget', budgetSchema),
  AttendanceRecord: mongoose.model('AttendanceRecord', attendanceRecordSchema),
  ScheduledNotification: mongoose.model('ScheduledNotification', scheduledNotificationSchema),
  SmsLog: mongoose.model('SmsLog', smsLogSchema),
  ChurchFounder: mongoose.model('ChurchFounder', churchFounderSchema),
  NationalFeature: mongoose.model('NationalFeature', nationalFeatureSchema),
  NationalReport: mongoose.model('NationalReport', nationalReportSchema),
  StaffUser: mongoose.model('StaffUser', staffUserSchema)
};
