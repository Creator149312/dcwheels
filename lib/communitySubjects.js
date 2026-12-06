import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import "@models/community";
import CommunitySubject from "@models/communitySubject";
import "@models/topicpage";

export async function getActiveCommunitiesForSubject(topicPageId) {
  if (!mongoose.Types.ObjectId.isValid(String(topicPageId || ""))) return [];

  await connectMongoDB();
  const links = await CommunitySubject.find({ topicPageId })
    .populate({
      path: "communityId",
      match: { status: "active" },
      select: "name slug icon categories",
    })
    .sort({ isPrimary: -1, createdAt: 1, _id: 1 })
    .lean();

  return links.map((link) => link.communityId).filter(Boolean);
}

export async function getSubjectsForCommunity(communityId) {
  if (!mongoose.Types.ObjectId.isValid(String(communityId || ""))) return [];

  await connectMongoDB();
  const links = await CommunitySubject.find({ communityId })
    .populate({
      path: "topicPageId",
      select: "type slug title cover details",
    })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  return links.map((link) => link.topicPageId).filter(Boolean);
}