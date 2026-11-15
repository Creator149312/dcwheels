import mongoose from "mongoose";

const { Schema, models } = mongoose;

const quizCompletionSchema = new Schema(
  {
    wheel: { type: Schema.Types.ObjectId, ref: "Wheel", required: true },
    attemptId: { type: String, required: true },
  },
  { timestamps: true }
);

quizCompletionSchema.index({ wheel: 1, attemptId: 1 }, { unique: true });

const QuizCompletion = models.QuizCompletion || mongoose.model("QuizCompletion", quizCompletionSchema);

export default QuizCompletion;