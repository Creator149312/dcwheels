import mongoose from "mongoose";
import { unstable_cache } from "next/cache";
import { connectMongoDB } from "@lib/mongodb";
import Comment from "@models/comment";
import Follow from "@models/follow";
import Post from "@models/post";
import QuizCompletion from "@models/quizCompletion";
import UnifiedList from "@models/unifiedlist";
import Wheel from "@models/wheel";
import WheelAnalytics from "@models/wheelAnalytics";

const emptyAggregate = { count: 0, likes: 0, shares: 0, votes: 0, comments: 0 };

async function fetchCreatorParticipation(userId) {
  await connectMongoDB();
  const ownerId = new mongoose.Types.ObjectId(String(userId));
  const postMatch = { userId: ownerId, isPublic: true, isDeleted: false, shadowBanned: false };
  const wheelMatch = { userId: ownerId, isPublic: true, isDeleted: { $ne: true } };
  const listMatch = { userId: ownerId, isPublic: true, isSystem: { $ne: true }, isDeleted: { $ne: true } };

  const [
    followers,
    postTotals,
    wheelTotals,
    listTotals,
    postIds,
    wheelIds,
    listIds,
  ] = await Promise.all([
    Follow.countDocuments({ entityType: "user", entityId: ownerId }),
    Post.aggregate([
      { $match: postMatch },
      {
        $project: {
          likeCount: { $ifNull: ["$likeCount", 0] },
          commentCount: { $ifNull: ["$commentCount", 0] },
          shareCount: { $ifNull: ["$shareCount", 0] },
          pollVotes: {
            $sum: {
              $map: {
                input: { $ifNull: ["$pollOptions", []] },
                as: "option",
                in: { $ifNull: ["$$option.voteCount", 0] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          likes: { $sum: "$likeCount" },
          comments: { $sum: "$commentCount" },
          shares: { $sum: "$shareCount" },
          votes: { $sum: "$pollVotes" },
        },
      },
    ]),
    Wheel.aggregate([
      { $match: wheelMatch },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          likes: { $sum: { $ifNull: ["$likeCount", 0] } },
          comments: { $sum: { $ifNull: ["$commentCount", 0] } },
          shares: { $sum: { $ifNull: ["$shareCount", 0] } },
        },
      },
    ]),
    UnifiedList.aggregate([
      { $match: listMatch },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          likes: { $sum: { $ifNull: ["$likeCount", 0] } },
          comments: { $sum: { $ifNull: ["$commentCount", 0] } },
          shares: { $sum: { $ifNull: ["$shareCount", 0] } },
        },
      },
    ]),
    Post.distinct("_id", postMatch),
    Wheel.distinct("_id", wheelMatch),
    UnifiedList.distinct("_id", listMatch),
  ]);

  const posts = postTotals[0] || emptyAggregate;
  const wheels = wheelTotals[0] || emptyAggregate;
  const lists = listTotals[0] || emptyAggregate;
  const allActivityIds = [...postIds, ...wheelIds, ...listIds];
  const wheelIdVariants = wheelIds.flatMap((id) => [id, String(id)]);

  const [replies, wheelAnalytics, quizCompletions, saveAggregates] = await Promise.all([
    allActivityIds.length
      ? Comment.countDocuments({
          entityType: { $in: ["post", "wheel", "list"] },
          entityId: { $in: allActivityIds },
          parentCommentId: { $exists: true, $ne: null },
          isDeleted: false,
        })
      : 0,
    wheelIds.length
      ? WheelAnalytics.aggregate([
          { $match: { wheel: { $in: wheelIds } } },
          {
            $group: {
              _id: null,
              spins: { $sum: { $ifNull: ["$spin_count", 0] } },
            },
          },
        ])
      : [],
    wheelIds.length ? QuizCompletion.countDocuments({ wheel: { $in: wheelIds } }) : 0,
    wheelIds.length
      ? UnifiedList.aggregate([
          {
            $match: {
              userId: { $ne: ownerId },
              isDeleted: { $ne: true },
              "items.entityType": { $in: ["wheel", "uwheel"] },
              "items.entityId": { $in: wheelIdVariants },
            },
          },
          { $unwind: "$items" },
          {
            $match: {
              "items.type": "entity",
              "items.entityType": { $in: ["wheel", "uwheel"] },
              "items.entityId": { $in: wheelIdVariants },
            },
          },
          {
            $group: {
              _id: { saverId: "$userId", activityId: { $toString: "$items.entityId" } },
            },
          },
          { $count: "count" },
        ])
      : [],
  ]);

  return {
    followers,
    votes: posts.votes || 0,
    quizCompletions,
    spins: wheelAnalytics[0]?.spins || 0,
    replies,
    saves: saveAggregates[0]?.count || 0,
    shares: (posts.shares || 0) + (wheels.shares || 0) + (lists.shares || 0),
  };
}

export async function getCreatorParticipation(userId) {
  const normalizedUserId = String(userId || "");
  if (!mongoose.Types.ObjectId.isValid(normalizedUserId)) {
    return { followers: 0, votes: 0, quizCompletions: 0, spins: 0, replies: 0, saves: 0, shares: 0 };
  }

  return unstable_cache(
    () => fetchCreatorParticipation(normalizedUserId),
    [`creator-participation-${normalizedUserId}`],
    { revalidate: 60, tags: [`profile-${normalizedUserId}`] }
  )();
}