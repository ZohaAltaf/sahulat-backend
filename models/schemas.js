import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, index: true },
    role: { type: String, enum: ['customer', 'provider', 'admin', 'user'], required: true },
    status: { type: String, enum: ['active', 'block'], default: 'active' },
    city: { type: String, default: 'Lahore' },
    area: { type: String, default: 'Gulberg III' },
    phone: { type: String, default: '+92 300 0000000' },
    walletBalance: { type: Number, default: 0 },
    providerStatus: { type: String, enum: ['Pending', 'Verified', 'Rejected'] },
    verified: { type: Boolean },
    passwordHash: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);

const serviceSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    titleUr: { type: String, required: true },
    category: {
      type: String,
      enum: ['Home Services', 'Health Appointments', 'Bills', 'Tutoring'],
      required: true,
    },
    description: { type: String, required: true },
    descriptionUr: { type: String, required: true },
    pricePkr: { type: Number, required: true },
    durationMinutes: { type: Number, default: 60 },
    city: { type: String, required: true },
    area: { type: String, required: true },
    imageUrl: { type: String, required: true },
    provider: {
      id: { type: String, required: true },
      name: { type: String, required: true },
      city: String,
      area: String,
      rating: Number,
      completedJobs: Number,
      verified: Boolean,
      verificationStatus: String,
      specialty: String,
      experienceYears: Number,
    },
  },
  { versionKey: false },
);

const bookingSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    trackingNumber: { type: String, required: true, unique: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: String,
    customerPhone: String,
    providerId: { type: String, required: true, index: true },
    providerName: String,
    providerVerified: Boolean,
    serviceId: String,
    serviceTitle: String,
    category: String,
    city: String,
    area: String,
    address: String,
    scheduledFor: String,
    notes: String,
    pricePkr: Number,
    status: {
      type: String,
      enum: ['Requested', 'Accepted', 'On the way', 'In Progress', 'Completed', 'Cancelled'],
      default: 'Requested',
    },
    paymentStatus: { type: String, enum: ['Unpaid', 'Paid'], default: 'Unpaid' },
    statusHistory: [
      {
        status: String,
        timestamp: String,
        actorName: String,
        actorRole: String,
        note: String,
      },
    ],
    receipt: {
      receiptNumber: String,
      trackingNumber: String,
      amountPaidPkr: Number,
      paymentStatus: String,
      paidAt: String,
      method: String,
      idempotencyKey: String,
    },
    createdAt: String,
    updatedAt: String,
  },
  { versionKey: false },
);

const walletTxnSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    type: { type: String, enum: ['topup', 'payment'], required: true },
    amountPkr: { type: Number, required: true },
    description: String,
    trackingNumber: String,
    idempotencyKey: String,
    createdAt: String,
  },
  { versionKey: false },
);

const providerSubmissionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    providerId: { type: String, required: true, unique: true, index: true },
    providerName: String,
    email: String,
    city: String,
    area: String,
    category: String,
    cnicNumber: String,
    experienceYears: Number,
    cnicFileName: String,
    cnicStoredName: String,
    certificateFileName: String,
    certificateStoredName: String,
    status: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' },
    reviewNote: String,
    submittedAt: String,
  },
  { versionKey: false },
);

const notificationSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    title: String,
    message: String,
    type: String,
    trackingNumber: String,
    articleId: String,
    status: String,
    read: { type: Boolean, default: false },
    createdAt: String,
  },
  { versionKey: false },
);

const supportTicketSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    ticketNumber: { type: String, required: true, unique: true },
    name: String,
    email: String,
    topic: String,
    trackingNumber: String,
    message: String,
    createdAt: String,
  },
  { versionKey: false },
);

const idempotencySchema = new mongoose.Schema(
  {
    compositeKey: { type: String, required: true, unique: true, index: true },
    key: String,
    userId: String,
    bookingId: String,
    walletBalance: Number,
    createdAt: String,
  },
  { versionKey: false },
);

const systemStateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    bookingSequence: { type: Number, default: 4 },
    claimedAdminInviteHash: { type: String, default: null },
  },
  { versionKey: false },
);

export const UserModel = mongoose.models.User || mongoose.model('User', userSchema);
export const ServiceModel = mongoose.models.Service || mongoose.model('Service', serviceSchema);
export const BookingModel = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
export const WalletTxnModel =
  mongoose.models.WalletTransaction || mongoose.model('WalletTransaction', walletTxnSchema);
export const ProviderSubmissionModel =
  mongoose.models.ProviderSubmission ||
  mongoose.model('ProviderSubmission', providerSubmissionSchema);
export const NotificationModel =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
export const SupportTicketModel =
  mongoose.models.SupportTicket || mongoose.model('SupportTicket', supportTicketSchema);
export const IdempotencyModel =
  mongoose.models.IdempotencyRecord || mongoose.model('IdempotencyRecord', idempotencySchema);
export const SystemStateModel =
  mongoose.models.SystemState || mongoose.model('SystemState', systemStateSchema);
export { Article as ArticleModel } from './Article.js';
