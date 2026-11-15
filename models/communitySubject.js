import mongoose from "mongoose";

const { Schema, models } = mongoose;

const CommunitySubjectSchema = new Schema(
  {
    communityId: {
      type: Schema.Types.ObjectId,
      ref: "Community",
      required: true,
    },
    topicPageId: {
      type: Schema.Types.ObjectId,
      ref: "TopicPage",
      required: true,
    },
    isPrimary: {
      type: Boolean,
      default: true,
    },
    linkedBy: { type: String, default: null, trim: true, maxlength: 120 },
  },
  { timestamps: true }
);

CommunitySubjectSchema.index({ communityId: 1, topicPageId: 1 }, { unique: true });
CommunitySubjectSchema.index({ topicPageId: 1, communityId: 1 });
CommunitySubjectSchema.index(
  { topicPageId: 1 },
  { unique: true, partialFilterExpression: { isPrimary: true } }
);

const CommunitySubject =
  models.CommunitySubject || mongoose.model("CommunitySubject", CommunitySubjectSchema);
export default CommunitySubject;