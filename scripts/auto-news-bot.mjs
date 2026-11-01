/**
 * Auto News Bot
 *
 * This script demonstrates automated fetching from 3 different APIs
 * (Reddit, TMDB, and Jikan) to generate engaging "Spinpapa Style"
 * public posts with polls, ready for the Global Feed.
 */

import mongoose from "mongoose";
import dotenv from "dotenv";
import { publishAutomatedPosts } from "../lib/automatedPostPublisher.mjs";

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI;
const SYSTEM_USER_EMAIL = process.env.SYSTEM_USER_EMAIL || process.env.SYSTEM_USER_ID || "gauravsingh9314@gmail.com";
const TMDB_API_KEY = process.env.TMDB_API_KEY;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_FETCH_ATTEMPTS = 3;

async function fetchJsonWithRetry(source, url, options = {}) {
  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      if (response.ok) return await response.json();

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === MAX_FETCH_ATTEMPTS) {
        console.warn(`${source} request skipped (HTTP ${response.status}).`);
        return null;
      }

      const retryAfterSeconds = Number(response.headers.get("retry-after"));
      const delay = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.min(retryAfterSeconds * 1000, 5000)
        : attempt * 500;
      await new Promise((resolve) => setTimeout(resolve, delay));
    } catch (error) {
      const retryable =
        error.name === "AbortError" ||
        error instanceof TypeError ||
        ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(error.cause?.code);

      if (!retryable || attempt === MAX_FETCH_ATTEMPTS) {
        console.warn(`${source} request skipped after ${attempt} attempt(s): ${error.message}`);
        return null;
      }

      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    } finally {
      clearTimeout(timeout);
    }
  }

  return null;
}

async function connectMongoDB() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log("✓ Connected to MongoDB");
  } catch (error) {
    console.error("✗ MongoDB connection failed:", error.message);
    process.exit(1);
  }
}

async function runBot() {
  try {
    const db = mongoose.connection.db;
    
    // 1. Get the admin/bot user
    const botUser = await db.collection("users").findOne({ email: SYSTEM_USER_EMAIL });
    if (!botUser) {
      throw new Error(`Bot user not found: ${SYSTEM_USER_EMAIL}`);
    }

    const newPosts = [];

    // ==========================================
    // 1. TMDB - #1 Trending Movie + Auto Poll
    // ==========================================
    console.log("Fetching TMDB trending movie...");
    if (TMDB_API_KEY) {
      const tmdbData = await fetchJsonWithRetry(
        "TMDB",
        `https://api.themoviedb.org/3/trending/movie/day?api_key=${TMDB_API_KEY}`
      );
      if (tmdbData) {
        const topMovie = tmdbData.results?.[0];
        
        if (topMovie) {
          newPosts.push({
            userId: botUser._id,
            authorName: botUser.name || botUser.username,
            authorImage: botUser.image,
            sourceKey: `tmdb:movie:${topMovie.id}`,
            sourceUrl: `https://www.themoviedb.org/movie/${topMovie.id}`,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            title: `Currently #1 Trending Worldwide: ${topMovie.title}`,
            content: `"${String(topMovie.overview || "").slice(0, 500)}"\n\nIs the hype justified?`,
            tags: ["movies", "trending", "cinema", "box-office"],
            isPublic: true,
            hasPoll: true,
            pollOptions: [
              { _id: new mongoose.Types.ObjectId(), text: "Watching it ASAP", voteCount: 0 },
              { _id: new mongoose.Types.ObjectId(), text: "Waiting for streaming", voteCount: 0 },
              { _id: new mongoose.Types.ObjectId(), text: "Not interested", voteCount: 0 }
            ],
            contentRef: {
              type: "movie",
              externalId: topMovie.id.toString(),
              title: topMovie.title,
              image: `https://image.tmdb.org/t/p/w500${topMovie.poster_path}`
            },
            likeCount: 0,
            commentCount: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          console.log(`✓ Added TMDB Post: ${topMovie.title}`);
        }
      }
    } else {
      console.warn("TMDB skipped: TMDB_API_KEY is not configured.");
    }

    // ==========================================
    // 2. JIKAN - Top Airing Anime + Auto Poll
    // ==========================================
    console.log("Fetching Jikan top airing anime...");
    const animeData = await fetchJsonWithRetry(
      "Jikan",
      "https://api.jikan.moe/v4/top/anime?filter=airing&limit=1"
    );
    if (animeData) {
      const topAnime = animeData.data && animeData.data[0];
      
      if (topAnime) {
        newPosts.push({
          userId: botUser._id,
          authorName: botUser.name || botUser.username,
          authorImage: botUser.image,
          sourceKey: `jikan:anime:${topAnime.mal_id}`,
          sourceUrl: topAnime.url,
          expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          title: `Everyone is talking about ${topAnime.title}`,
          content: `It just hit the top of the charts with a massive score of ${topAnime.score}/10! Are you following the hype?`,
          tags: ["anime", "trending", "manga", "discussion"],
          isPublic: true,
          hasPoll: true,
          pollOptions: [
            { _id: new mongoose.Types.ObjectId(), text: "Peak Fiction!", voteCount: 0 },
            { _id: new mongoose.Types.ObjectId(), text: "It's Overrated", voteCount: 0 },
            { _id: new mongoose.Types.ObjectId(), text: "Haven't watched yet", voteCount: 0 }
          ],
          contentRef: {
            type: "anime",
            externalId: topAnime.mal_id.toString(),
            title: topAnime.title,
            image: topAnime.images.jpg.large_image_url
          },
          likeCount: 0,
          commentCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        console.log(`✓ Added Jikan Post: ${topAnime.title}`);
      }
    }

    // ==========================================
    // 3. Reddit Cheat Code - r/gaming Hot
    // ==========================================
    console.log("Fetching Reddit r/gaming hot post...");
    // Bypass Reddit API blocks by using User-Agent
    const redditData = await fetchJsonWithRetry(
      "Reddit",
      "https://www.reddit.com/r/gaming/hot.json?limit=3",
      { headers: { "User-Agent": "Mozilla/5.0 (SpinpapaBot/1.0)" } }
    );

    if (redditData) {
      // Skip the pinned megathreads, get a real post
      const topGamingPost = redditData.data?.children?.find(child => !child.data.stickied)?.data;
      
      if (topGamingPost) {
        // Clean up title and keep it short
        const cleanTitle = topGamingPost.title.length > 90 
          ? topGamingPost.title.substring(0, 90) + "..." 
          : topGamingPost.title;

        newPosts.push({
          userId: botUser._id,
          authorName: botUser.name || botUser.username,
          authorImage: botUser.image,
          sourceKey: `reddit:gaming:${topGamingPost.id}`,
          sourceUrl: `https://www.reddit.com${topGamingPost.permalink}`,
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          title: cleanTitle,
          content: "Spotted this trending heavily in the gaming community right now. What's your take?",
          tags: ["gaming", "news", "reddit-hot", "video-games"],
          isPublic: true,
          hasPoll: true,
          pollOptions: [
            { _id: new mongoose.Types.ObjectId(), text: "Strongly Agree", voteCount: 0 },
            { _id: new mongoose.Types.ObjectId(), text: "Disagree completely", voteCount: 0 }
          ],
          // No direct contentRef here as it's a general discussion
          likeCount: 0,
          commentCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        console.log(`✓ Added Reddit Post: ${cleanTitle}`);
      }
    }

    // Preview by default. Publishing requires an explicit --publish flag.
    if (newPosts.length > 0) {
      const dryRun = !process.argv.includes("--publish");
      const result = await publishAutomatedPosts(db, newPosts.reverse(), { dryRun });
      console.log(`\n${dryRun ? "DRY RUN" : "PUBLISHED"}: ${result.insertedCount} inserted, ${result.duplicates} duplicates.`);
      result.posts.forEach((post) => {
        console.log(`  [${post.status}] ${post.content.slice(0, 120)} | ${post.sourceUrl}`);
      });
    }

  } catch (error) {
    console.error("Bot execution failed:", error);
  } finally {
    mongoose.connection.close();
  }
}

connectMongoDB().then(runBot);
