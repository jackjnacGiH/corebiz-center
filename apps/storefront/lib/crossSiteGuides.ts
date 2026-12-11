import { KNOWLEDGE_GUIDES, getKnowledgeGuide, type KnowledgeGuide } from "./knowledgeGuides";

export interface CrossSiteGuide {
  eyebrow: string;
  title: string;
  description: string;
  href: string;
  cta: string;
}

function toInternalGuide(guide: KnowledgeGuide): CrossSiteGuide {
  return {
    eyebrow: "คู่มือเชิงลึกจาก JNAC",
    title: guide.title,
    description: guide.description,
    href: `/knowledge/${guide.slug}`,
    cta: guide.ctaLabel,
  };
}

const FLAP_DISC = getKnowledgeGuide("flap-disc-guide")!;
const GRINDING_SAFETY = getKnowledgeGuide("grinding-wheel-safety")!;
const SANDPAPER_USAGE = getKnowledgeGuide("sandpaper-usage-guide")!;
const NON_WOVEN_WOOL = getKnowledgeGuide("non-woven-and-wool-polishing")!;
const FIBER_DISC = getKnowledgeGuide("fiber-disc-guide")!;

const GROUP_GUIDES: Record<string, CrossSiteGuide> = {
  "64e1a9b0-97cd-4579-b418-eb56076dbb5d": toInternalGuide(FLAP_DISC),
  "b21702f8-fcef-4fee-a6ba-b98d0473b2f5": toInternalGuide(FLAP_DISC),
  "7542d7b3-02b0-4bf2-89b9-47d52b61a23a": toInternalGuide(FLAP_DISC),
  "96e5cd13-9734-46ee-bf3b-6d3e3f313e8f": toInternalGuide(NON_WOVEN_WOOL),
  "7dcec239-efab-4258-bcce-025bba8db15f": toInternalGuide(NON_WOVEN_WOOL),
  "a0698188-b36f-4abd-bf19-a599aa956075": toInternalGuide(SANDPAPER_USAGE),
};

interface TopicGuide extends CrossSiteGuide {
  terms: string[];
}

export const ABRASIVES_TOPIC_GUIDES: TopicGuide[] = KNOWLEDGE_GUIDES.map((g) => ({
  ...toInternalGuide(g),
  terms: g.matchTerms,
}));

function findTopicGuide(text: string): CrossSiteGuide | null {
  const normalized = text.toLocaleLowerCase("th");
  return (
    ABRASIVES_TOPIC_GUIDES.find((guide) =>
      guide.terms.some((term) => normalized.includes(term.toLocaleLowerCase("th"))),
    ) ?? null
  );
}

export function getGroupCrossSiteGuide(groupId: string, groupName = ""): CrossSiteGuide | null {
  return GROUP_GUIDES[groupId] ?? findTopicGuide(groupName);
}

export function getProductCrossSiteGuide(text: string): CrossSiteGuide | null {
  return findTopicGuide(text);
}

const COMPARISON_GUIDES: Record<string, CrossSiteGuide[]> = {
  "fiber-disc-vs-flap-disc": [toInternalGuide(FLAP_DISC), toInternalGuide(FIBER_DISC), toInternalGuide(GRINDING_SAFETY)],
  "flap-disc-soft-vs-hard-backing": [toInternalGuide(FLAP_DISC)],
  "wet-vs-dry-sandpaper": [toInternalGuide(SANDPAPER_USAGE)],
  "psa-vs-hook-loop-sandpaper": [toInternalGuide(SANDPAPER_USAGE)],
  "aluminum-oxide-vs-zirconia-vs-ceramic": [toInternalGuide(SANDPAPER_USAGE), toInternalGuide(FIBER_DISC)],
};

export function getComparisonCrossSiteGuides(slug: string): CrossSiteGuide[] {
  return COMPARISON_GUIDES[slug] ?? [];
}
