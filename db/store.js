import fs from 'node:fs';
import path from 'node:path';
import { isMongoActive } from '../config/db.js';
import { env } from '../config/env.js';
import {
  ArticleModel,
  BookingModel,
  IdempotencyModel,
  NotificationModel,
  ProviderSubmissionModel,
  ServiceModel,
  SupportTicketModel,
  SystemStateModel,
  UserModel,
  WalletTxnModel,
} from '../models/schemas.js';
import { createInitialSeedData } from './seedData.js';

function loadStoreFromDisk() {
  const dataDir = path.dirname(env.dataFilePath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (!fs.existsSync(env.dataFilePath)) {
    const seeded = createInitialSeedData();
    fs.writeFileSync(env.dataFilePath, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }

  try {
    const raw = fs.readFileSync(env.dataFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    const seed = createInitialSeedData();
    return {
      ...seed,
      ...parsed,
      services:
        Array.isArray(parsed.services) && parsed.services.length > 0 ? parsed.services : seed.services,
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : seed.bookings,
      providerSubmissions: Array.isArray(parsed.providerSubmissions)
        ? parsed.providerSubmissions
        : seed.providerSubmissions,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
      articles: Array.isArray(parsed.articles) ? parsed.articles : [],
      walletTransactions:
        parsed.walletTransactions && typeof parsed.walletTransactions === 'object'
          ? parsed.walletTransactions
          : {},
      notifications:
        parsed.notifications && typeof parsed.notifications === 'object' ? parsed.notifications : {},
      idempotencyRecords:
        parsed.idempotencyRecords && typeof parsed.idempotencyRecords === 'object'
          ? parsed.idempotencyRecords
          : {},
    };
  } catch {
    const seeded = createInitialSeedData();
    fs.writeFileSync(env.dataFilePath, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
}

const state = loadStoreFromDisk();

let mongoSyncQueue = Promise.resolve();

function enqueueMongoSync(task) {
  if (!isMongoActive()) return;
  mongoSyncQueue = mongoSyncQueue
    .then(task)
    .catch((err) => console.error('Mongo sync warning:', err.message));
}

export async function initializeStore() {
  if (!isMongoActive()) return;

  const [
    sysState,
    userDocs,
    serviceDocs,
    bookingDocs,
    submissionDocs,
    txnDocs,
    notifDocs,
    ticketDocs,
    idemDocs,
    articleDocs,
  ] = await Promise.all([
    SystemStateModel.findOne({ key: 'primary' }).lean(),
    UserModel.find({}).lean(),
    ServiceModel.find({}).lean(),
    BookingModel.find({}).sort({ createdAt: -1 }).lean(),
    ProviderSubmissionModel.find({}).sort({ submittedAt: -1 }).lean(),
    WalletTxnModel.find({}).sort({ createdAt: -1 }).lean(),
    NotificationModel.find({}).sort({ createdAt: -1 }).lean(),
    SupportTicketModel.find({}).sort({ createdAt: -1 }).lean(),
    IdempotencyModel.find({}).lean(),
    ArticleModel.find({}).sort({ createdAt: -1 }).lean(),
  ]);

  if (serviceDocs.length === 0) {
    const seed = createInitialSeedData();
    await ServiceModel.insertMany(seed.services);
    await BookingModel.insertMany(seed.bookings);
    await ProviderSubmissionModel.insertMany(seed.providerSubmissions);
    await SystemStateModel.findOneAndUpdate(
      { key: 'primary' },
      {
        key: 'primary',
        bookingSequence: seed.bookingSequence,
        claimedAdminInviteHash: seed.claimedAdminInviteHash,
      },
      { upsert: true },
    );
    return;
  }

  state.bookingSequence = sysState?.bookingSequence ?? state.bookingSequence;
  state.claimedAdminInviteHash = sysState?.claimedAdminInviteHash ?? null;
  state.users = userDocs.map(({ _id, ...rest }) => rest);
  state.services = serviceDocs.map(({ _id, ...rest }) => rest);
  state.bookings = bookingDocs.map(({ _id, ...rest }) => rest);
  state.providerSubmissions = submissionDocs.map(({ _id, ...rest }) => rest);
  state.supportTickets = ticketDocs.map(({ _id, ...rest }) => rest);
  state.articles = articleDocs.map(({ _id, ...rest }) => rest);

  state.walletTransactions = {};
  for (const t of txnDocs) {
    const { _id, userId, ...clean } = t;
    state.walletTransactions[userId] = state.walletTransactions[userId] || [];
    state.walletTransactions[userId].push(clean);
  }

  state.notifications = {};
  for (const n of notifDocs) {
    const { _id, ...clean } = n;
    state.notifications[n.userId] = state.notifications[n.userId] || [];
    state.notifications[n.userId].push(clean);
  }

  state.idempotencyRecords = {};
  for (const rec of idemDocs) {
    const linkedBooking = state.bookings.find((b) => b.id === rec.bookingId) || null;
    if (linkedBooking) {
      state.idempotencyRecords[rec.compositeKey] = {
        key: rec.key,
        userId: rec.userId,
        booking: linkedBooking,
        walletBalance: rec.walletBalance,
        createdAt: rec.createdAt,
      };
    }
  }
}

export function persistStore() {
  const dataDir = path.dirname(env.dataFilePath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const tmpPath = `${env.dataFilePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, env.dataFilePath);
}

export const db = {
  getUsers: () => state.users,
  findUserById: (id) => state.users.find((u) => u.id === id) || null,
  findUserByEmail: (email) => state.users.find((u) => u.email === email) || null,
  addUser: (user) => {
    state.users.push(user);
    persistStore();
    enqueueMongoSync(() => UserModel.create(user));
    return user;
  },
  updateUser: (id, updater) => {
    const user = state.users.find((u) => u.id === id);
    if (!user) return null;
    updater(user);
    persistStore();
    enqueueMongoSync(() => UserModel.findOneAndUpdate({ id: user.id }, user, { upsert: true }));
    return user;
  },

  getClaimedAdminInviteHash: () => state.claimedAdminInviteHash,
  setClaimedAdminInviteHash: (hash) => {
    state.claimedAdminInviteHash = hash;
    persistStore();
    enqueueMongoSync(() =>
      SystemStateModel.findOneAndUpdate(
        { key: 'primary' },
        { claimedAdminInviteHash: hash },
        { upsert: true },
      ),
    );
  },
  isAdminSetupNeeded: () => {
    if (env.adminInviteCode) return false;
    if (state.claimedAdminInviteHash) return false;
    if (state.users.some((u) => u.role === 'admin')) return false;
    return true;
  },

  getServices: () => state.services,
  findServiceById: (id) => state.services.find((s) => s.id === id) || null,
  addService: (service) => {
    state.services.unshift(service);
    persistStore();
    enqueueMongoSync(() => ServiceModel.create(service));
    return service;
  },
  removeService: (id) => {
    const idx = state.services.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    state.services.splice(idx, 1);
    persistStore();
    enqueueMongoSync(() => ServiceModel.deleteOne({ id }));
    return true;
  },

  getBookings: () => state.bookings,
  nextTrackingNumber: () => {
    state.bookingSequence += 1;
    const seq = state.bookingSequence;
    persistStore();
    enqueueMongoSync(() =>
      SystemStateModel.findOneAndUpdate(
        { key: 'primary' },
        { bookingSequence: seq },
        { upsert: true },
      ),
    );
    return `SH-2026-${String(seq).padStart(4, '0')}`;
  },
  addBooking: (booking) => {
    state.bookings.unshift(booking);
    persistStore();
    enqueueMongoSync(() => BookingModel.create(booking));
    return booking;
  },
  syncBooking: (booking) => {
    persistStore();
    enqueueMongoSync(() => BookingModel.findOneAndUpdate({ id: booking.id }, booking, { upsert: true }));
  },
  syncUser: (user) => {
    persistStore();
    enqueueMongoSync(() => UserModel.findOneAndUpdate({ id: user.id }, user, { upsert: true }));
  },
  syncService: (service) => {
    persistStore();
    enqueueMongoSync(() => ServiceModel.findOneAndUpdate({ id: service.id }, service, { upsert: true }));
  },
  save: () => persistStore(),

  getWalletTransactions: (userId) => state.walletTransactions[userId] || [],
  prependWalletTransaction: (userId, txn) => {
    const existing = state.walletTransactions[userId] || [];
    state.walletTransactions[userId] = [txn, ...existing];
    persistStore();
    enqueueMongoSync(() => WalletTxnModel.create({ ...txn, userId }));
    return txn;
  },

  getIdempotencyRecord: (compositeKey) => state.idempotencyRecords[compositeKey] || null,
  setIdempotencyRecord: (compositeKey, record) => {
    state.idempotencyRecords[compositeKey] = record;
    persistStore();
    enqueueMongoSync(() =>
      IdempotencyModel.findOneAndUpdate(
        { compositeKey },
        {
          compositeKey,
          key: record.key,
          userId: record.userId,
          bookingId: record.booking.id,
          walletBalance: record.walletBalance,
          createdAt: record.createdAt,
        },
        { upsert: true },
      ),
    );
  },

  getNotifications: (userId) => state.notifications[userId] || [],
  prependNotification: (userId, item) => {
    const existing = state.notifications[userId] || [];
    state.notifications[userId] = [item, ...existing];
    persistStore();
    enqueueMongoSync(() => NotificationModel.create(item));
    return item;
  },
  syncNotifications: (userId) => {
    persistStore();
    const list = state.notifications[userId] || [];
    enqueueMongoSync(() =>
      Promise.all(
        list.map((n) => NotificationModel.findOneAndUpdate({ id: n.id }, { read: n.read })),
      ),
    );
  },

  getProviderSubmissions: () => state.providerSubmissions,
  upsertProviderSubmission: (submission) => {
    const idx = state.providerSubmissions.findIndex((s) => s.providerId === submission.providerId);
    if (idx !== -1) {
      state.providerSubmissions[idx] = submission;
    } else {
      state.providerSubmissions.unshift(submission);
    }
    persistStore();
    enqueueMongoSync(() =>
      ProviderSubmissionModel.findOneAndUpdate(
        { providerId: submission.providerId },
        submission,
        { upsert: true },
      ),
    );
    return submission;
  },
  syncProviderSubmission: (submission) => {
    persistStore();
    enqueueMongoSync(() =>
      ProviderSubmissionModel.findOneAndUpdate({ id: submission.id }, submission, { upsert: true }),
    );
  },

  getSupportTickets: () => state.supportTickets,
  addSupportTicket: (ticket) => {
    state.supportTickets.unshift(ticket);
    persistStore();
    enqueueMongoSync(() => SupportTicketModel.create(ticket));
    return ticket;
  },

  getArticles: () => state.articles,
  findArticleById: (id) => state.articles.find((a) => a.id === id) || null,
  addArticle: (article) => {
    state.articles.unshift(article);
    persistStore();
    enqueueMongoSync(() => ArticleModel.create(article));
    return article;
  },
  syncArticle: (article) => {
    persistStore();
    enqueueMongoSync(() => ArticleModel.findOneAndUpdate({ id: article.id }, article, { upsert: true }));
  },
  removeArticle: (id) => {
    const idx = state.articles.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    state.articles.splice(idx, 1);
    persistStore();
    enqueueMongoSync(() => ArticleModel.deleteOne({ id }));
    return true;
  },
};
