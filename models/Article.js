import mongoose from 'mongoose';

const articleSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: [
        'Home Care Guides',
        'Health & Wellness',
        'Utility & Bills',
        'Education & Tutoring',
        'Community',
      ],
      default: 'Community',
    },
    summary: { type: String, required: true, trim: true },
    content: { type: String, required: true, trim: true },
    imageUrl: { type: String, required: true },
    imagePublicId: { type: String, default: '' },
    authorId: { type: String, required: true, index: true },
    authorName: { type: String, required: true },
    authorEmail: { type: String, default: '' },
    authorRole: { type: String, default: 'customer' },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewNote: { type: String, default: '' },
    reviewedBy: { type: String, default: '' },
    reviewedAt: { type: String, default: '' },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);

export const Article = mongoose.models.Article || mongoose.model('Article', articleSchema);
export default Article;
