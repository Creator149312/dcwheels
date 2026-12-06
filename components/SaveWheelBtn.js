"use client";

import { useState, useContext, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { SegmentsContext } from "@app/SegmentsContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "./ui/textarea";
import { CloudUpload } from "lucide-react";
import Tooltip from "./Tooltip";
import { useSaveWheel } from "./useSaveWheel";
import AboutTopicPicker, { resolveCommunityByParam } from "@components/AboutTopicPicker";

function useUrlTopic() {
  const [topic, setTopic] = useState(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type") || params.get("cr_type");
    const id = params.get("id") || params.get("cr_id");
    const topicPageId = params.get("cr_topic_page_id");
    if (
      type &&
      id &&
      ["anime", "movie", "game", "character", "custom"].includes(type)
    ) {
      setTopic({
        type,
        id,
        topicPageId,
        slug: params.get("cr_slug") || "",
        title: params.get("cr_title") || id,
      });
    }
  }, []);
  return topic;
}

export default function SaveWheelBtn({ segmentsData }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const { data: sessionData, status: sessionStatus } = useSession();
  const createdBy = sessionData?.user?.email;
  const sessionLoading = sessionStatus === "loading";
  const { segData, wheelData, wheelType } = useContext(SegmentsContext);

  const [showDataDialog, setShowDataDialog] = useState(false);
  const [selectedWheel, setSelectedWheel] = useState(null);
  const [selectedEntities, setSelectedEntities] = useState([]);
  const [communityId, setCommunityId] = useState(undefined);
  const [showUpdateDropdown, setShowUpdateDropdown] = useState(false);
  const urlTopic = useUrlTopic();
  const defaultsAppliedRef = useRef(false);
  const urlTopicAppliedRef = useRef(false);

  // Pre-fill community from ?community=slug-or-id when present
  useEffect(() => {
    if (!urlTopic || urlTopicAppliedRef.current) return;
    urlTopicAppliedRef.current = true;
    setSelectedEntities([{
      type: urlTopic.type,
      topicPageId: urlTopic.topicPageId || "",
      externalId: urlTopic.id,
      slug: urlTopic.slug || "",
      title: urlTopic.title || urlTopic.id,
    }]);
  }, [urlTopic]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const commParam = params.get("community");
    if (!commParam || params.get("cr_topic_page_id")) return;
    resolveCommunityByParam(commParam).then((comm) => {
      if (comm?.id) {
        setCommunityId((prev) => prev || comm.id);
      }
    });
  }, []);

  // Initialize title/description with defaults once when the dialog opens.
  // We gate this with a ref so clearing the input while editing doesn't
  // snap the value back to the default.
  useEffect(() => {
    if (showDataDialog && !selectedWheel && !defaultsAppliedRef.current) {
      defaultsAppliedRef.current = true;
      if (!description) {
        const segCount = Array.isArray(segData) ? segData.length : 0;
        setDescription(`A custom wheel with ${segCount} options ready to spin.`);
      }
    }
  }, [showDataDialog, selectedWheel, description, segData]);

  // Reset the defaults gate when the dialog closes so the next open
  // gets a fresh application of defaults.
  useEffect(() => {
    if (!showDataDialog) {
      defaultsAppliedRef.current = false;
    }
  }, [showDataDialog]);

  const {
    savedWheels,
    fetchSavedWheels,
    saveWheel,
    isSaving,
    isLoading: wheelsLoading,
    error,
    setError,
  } = useSaveWheel({ createdBy, segData, wheelData, wheelType });

  // If the user opted to overwrite an existing wheel, fetch their wheels.
  // Refetch when the dropdown is enabled or when they are in update mode and email becomes available.
  useEffect(() => {
    if (showDataDialog && (showUpdateDropdown || selectedWheel) && createdBy) {
      fetchSavedWheels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDataDialog, showUpdateDropdown, selectedWheel, createdBy]);

  // Clean state when dialog opens or closes
  useEffect(() => {
    if (!showDataDialog) {
      setShowUpdateDropdown(false);
      setSelectedWheel(null);
      // Title/description are intentionally left as-is so a user who
      // reopens the modal to tweak something doesn't lose their edits.
    }
  }, [showDataDialog]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const pickerTopics = selectedEntities
      .filter((ent) => ent.type && (ent.externalId || ent.slug))
      .map((ent) => ({ type: ent.type, id: ent.externalId || ent.slug }));
    const mergedTopics = pickerTopics.length > 0
      ? pickerTopics
      : urlTopic
      ? [urlTopic]
      : [];

    const success = await saveWheel({
      title,
      description,
      selectedWheel,
      selectedTopics: mergedTopics,
      topicPageId: communityId
        ? null
        : selectedEntities.find((entity) => entity?.topicPageId)?.topicPageId || null,
      communityId,
      e,
    });
    if (success) {
      setShowDataDialog(false);
    }
  };

  const handleWheelChange = (e) => {
    const wheel = savedWheels.find((w) => w._id === e.target.value);
    setSelectedWheel(wheel);
    setTitle(wheel ? wheel.title : "New Wheel");
    setDescription(wheel ? wheel.description : "This is my new wheel");
    setCommunityId(
      wheel
        ? wheel.topicPageId
          ? null
          : wheel.communityId
            ? String(wheel.communityId)
            : null
        : undefined
    );
    if (wheel) {
      const topics = (Array.isArray(wheel.relatedTopics) ? wheel.relatedTopics : [])
        .map((topic) => ({
          ...topic,
          externalId: String(topic.externalId || topic.id || ""),
          title: topic.title || topic.slug || String(topic.id || ""),
        }));
      if (wheel.topicPage?._id) {
        const pageEntity = {
          type: wheel.topicPage.type,
          topicPageId: String(wheel.topicPage._id),
          externalId: String(wheel.topicPage.relatedId || wheel.topicPage._id),
          slug: wheel.topicPage.slug || "",
          title: wheel.topicPage.title || wheel.topicPage.slug || "Topic Page",
          image: wheel.topicPage.cover || null,
        };
        const matchingTopic = topics.find(
          (topic) =>
            String(topic.externalId) === pageEntity.externalId ||
            (topic.slug && topic.slug === pageEntity.slug)
        );
        setSelectedEntities(
          matchingTopic
            ? topics.map((topic) =>
                topic === matchingTopic
                  ? { ...topic, topicPageId: pageEntity.topicPageId, ...pageEntity }
                  : topic
              )
            : [pageEntity, ...topics]
        );
      } else {
        setSelectedEntities(topics);
      }
    } else {
      setSelectedEntities([]);
    }
    setError(null);
  };

  return (
    <Dialog open={showDataDialog} onOpenChange={setShowDataDialog}>
      <DialogTrigger asChild>
        <Button
          size="default"
          variant="default"
          disabled={isSaving}
          onClick={() => {
            setShowDataDialog(true);
          }}
          className="w-full h-11 sm:h-9 flex items-center justify-center gap-2 text-sm sm:text-xs font-bold shadow-sm bg-indigo-600 hover:bg-indigo-700 text-white border border-transparent transition-all duration-150 rounded-xl sm:rounded-lg cursor-pointer touch-manipulation"
        >
          {isSaving ? (
            "Saving..."
          ) : (
            <>
              <span>Save Wheel</span>
              <CloudUpload size={17} className="sm:w-[15px] sm:h-[15px] shrink-0" />
            </>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md bg-card rounded-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{selectedWheel ? "Update Your Wheel" : "Save Your Wheel"}</DialogTitle>
          <DialogDescription>
            {selectedWheel 
              ? "Update the details and segments of your existing wheel." 
              : "Store your wheel securely on the cloud to share or spin later."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <div className="space-y-4">
            {selectedWheel ? (
              <div className="space-y-2 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
                <Label className="text-xs uppercase font-bold tracking-wider text-amber-600 dark:text-amber-400">
                  Target: Update Existing Wheel
                </Label>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm max-w-[70%] truncate text-amber-700 dark:text-amber-300">
                    {selectedWheel.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWheel(null);
                      setTitle("New Wheel");
                      setDescription("This is my new wheel");
                      setCommunityId(undefined);
                    }}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Reset to Save as New
                  </button>
                </div>
              </div>
            ) : showUpdateDropdown ? (
              <div className="space-y-2 border border-border/80 bg-muted/20 p-3 rounded-lg">
                <div className="flex justify-between items-center">
                  <Label htmlFor="update-wheel" className="text-sm font-semibold">
                    Select a Wheel to Overwrite
                  </Label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowUpdateDropdown(false);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                  >
                    Cancel update
                  </button>
                </div>
                <select
                  id="update-wheel"
                  value={selectedWheel?._id || ""}
                  onChange={handleWheelChange}
                  disabled={sessionLoading || wheelsLoading}
                  className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="">
                    {sessionLoading
                      ? "Loading session\u2026"
                      : wheelsLoading
                      ? "Loading your wheels\u2026"
                      : "-- Choose a stored wheel --"}
                  </option>
                  {savedWheels.length > 0 && (
                    <optgroup label="Your Saved Wheels">
                      {savedWheels.map((wheel) => (
                        <option key={wheel._id} value={wheel._id}>
                          {wheel.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {wheelsLoading && (
                  <p className="text-xs text-muted-foreground animate-pulse">
                    Connecting to database, please wait...
                  </p>
                )}
                {!wheelsLoading && savedWheels.length === 0 && createdBy && (
                  <p className="text-xs text-muted-foreground">
                    You don&apos;t have any saved wheels yet.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex justify-between items-center text-xs px-1">
                <span className="text-muted-foreground">Saving as a brand new wheel.</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowUpdateDropdown(true);
                  }}
                  className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline"
                >
                  Overwrite an existing wheel?
                </button>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="name" className="text-sm font-medium">
                Wheel Title
              </Label>
              <Input
                id="name"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter a catchy title"
                maxLength={100}
                className="h-10 w-full"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label htmlFor="description" className="text-sm font-medium">
                  Description
                </Label>
                <span className={`text-xs ${description.length >= 500 ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {description.length}/500
                </span>
              </div>
              <Textarea
                id="description"
                value={description}
                maxLength={500}
                placeholder="Give your wheel a clear description so others can find it."
                className="min-h-[100px] w-full resize-none pb-6"
                onChange={(e) => setDescription(e.target.value)}
              />
              {segData.length < 4 && (
                <p className="text-xs text-muted-foreground">
                  Add {4 - segData.length} more segment{4 - segData.length === 1 ? "" : "s"} for discovery feeds.
                </p>
              )}
            </div>

            <AboutTopicPicker
              entities={selectedEntities}
              onEntitiesChange={setSelectedEntities}
              communityId={communityId}
              onCommunityChange={(id) => setCommunityId(id)}
              suggestionText={[title, description].filter(Boolean).join(" ")}
              disabled={isSaving}
            />

            {urlTopic && (
              <div className="flex items-center gap-2 text-xs bg-muted/50 rounded-md px-3 py-2">
                <span className="text-muted-foreground">Linked to:</span>
                <span className="font-semibold capitalize">{urlTopic.type}</span>
                <span className="text-muted-foreground">#{urlTopic.id}</span>
              </div>
            )}
          </div>

          <DialogFooter className="mt-6 flex sm:justify-between items-center">
            {error && (
              <p className="text-sm text-destructive flex-1 pr-4">{error}</p>
            )}
            <Button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto"
            >
              {isSaving ? "Saving..." : selectedWheel ? "Update Wheel" : "Save as New"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
