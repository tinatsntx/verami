import sharp from "sharp";

import { CHEMISTRY_ALLOWED_TAGS, type ChemistryAllowedTag } from "./allowedTags";

const allowedTagSet = new Set<string>(CHEMISTRY_ALLOWED_TAGS);
const disallowedPatterns = [
  /race/i,
  /ethnic/i,
  /relig/i,
  /politic/i,
  /health/i,
  /diagnos/i,
  /disab/i,
  /orientation/i,
  /gender/i,
  /age/i,
  /attractiveness/i,
];

const keywordTagMap: Array<{ pattern: RegExp; tags: ChemistryAllowedTag[] }> = [
  { pattern: /hike|trail|summit|peak/i, tags: ["hiking", "outdoors", "nature"] },
  { pattern: /dog|puppy|petpark/i, tags: ["dogs", "pets"] },
  { pattern: /cat|kitten/i, tags: ["cats", "pets"] },
  { pattern: /trip|travel|flight|passport|vacation/i, tags: ["travel", "road_trips"] },
  { pattern: /music|concert|show|festival|band/i, tags: ["live_music", "concerts"] },
  { pattern: /coffee|latte|espresso|cafe/i, tags: ["coffee"] },
  { pattern: /cook|kitchen|recipe|food/i, tags: ["cooking", "foodie"] },
  { pattern: /beach|ocean|sea|coast/i, tags: ["beach", "travel"] },
  { pattern: /run|marathon|jog/i, tags: ["running", "fitness"] },
  { pattern: /bike|cycling/i, tags: ["cycling", "fitness"] },
  { pattern: /book|read|library/i, tags: ["reading"] },
  { pattern: /museum|gallery|art/i, tags: ["art", "museums"] },
];

function normalizeTag(tag: string): string | null {
  const normalized = tag.trim().toLowerCase().replace(/\s+/g, "_");
  if (!normalized.length) {
    return null;
  }
  if (disallowedPatterns.some((pattern) => pattern.test(normalized))) {
    return null;
  }
  if (!allowedTagSet.has(normalized)) {
    return null;
  }
  return normalized;
}

function dedupeTags(tags: string[], max = 20): string[] {
  const output: string[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const normalized = normalizeTag(tag);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    output.push(normalized);
    if (output.length >= max) {
      break;
    }
  }
  return output;
}

function collectFilenameLabels(fileName?: string | null): string[] {
  if (!fileName) {
    return [];
  }
  return fileName
    .split(/[^a-zA-Z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
}

function inferTagsFromVisualSignals(input: {
  redMean: number;
  greenMean: number;
  blueMean: number;
  brightness: number;
  saturation: number;
  contrast: number;
}): ChemistryAllowedTag[] {
  const tags: ChemistryAllowedTag[] = [];

  const redBias = input.redMean - (input.greenMean + input.blueMean) / 2;
  const greenBias = input.greenMean - (input.redMean + input.blueMean) / 2;
  const blueBias = input.blueMean - (input.redMean + input.greenMean) / 2;

  if (greenBias > 12) {
    tags.push("outdoors", "nature", "hiking");
  }
  if (blueBias > 10) {
    tags.push("travel", "beach");
  }
  if (redBias > 10) {
    tags.push("foodie", "coffee");
  }
  if (input.brightness < 75 && input.contrast > 35) {
    tags.push("live_music", "concerts");
  }
  if (input.saturation > 45) {
    tags.push("photography", "community_events");
  }
  if (input.contrast < 18 && input.brightness > 130) {
    tags.push("yoga");
  }

  return tags;
}

export function mapModelLabelsToTags(labels: string[]): string[] {
  const mapped: string[] = [];
  for (const label of labels) {
    for (const entry of keywordTagMap) {
      if (entry.pattern.test(label)) {
        mapped.push(...entry.tags);
      }
    }
  }
  return dedupeTags(mapped);
}

export async function extractTagsFromImage(
  imageBuffer: Buffer,
  options?: {
    fileName?: string | null;
  },
): Promise<string[]> {
  const labels = collectFilenameLabels(options?.fileName);
  const mappedFromName = mapModelLabelsToTags(labels);

  try {
    const image = sharp(imageBuffer, { failOnError: false });
    const stats = await image.stats();
    const redMean = stats.channels[0]?.mean ?? 0;
    const greenMean = stats.channels[1]?.mean ?? redMean;
    const blueMean = stats.channels[2]?.mean ?? redMean;
    const brightness = (redMean + greenMean + blueMean) / 3;
    const contrast =
      stats.channels.reduce((sum, channel) => sum + (channel?.stdev ?? 0), 0) /
      Math.max(1, stats.channels.length);
    const saturation = Math.max(redMean, greenMean, blueMean) - Math.min(redMean, greenMean, blueMean);
    const inferred = inferTagsFromVisualSignals({
      redMean,
      greenMean,
      blueMean,
      brightness,
      saturation,
      contrast,
    });
    return dedupeTags([...mappedFromName, ...inferred]);
  } catch {
    return dedupeTags(mappedFromName);
  }
}

export function buildChemistryProfile(
  tags: string[],
  answers?: string[] | null,
): { tags: string[]; summary: string } {
  const normalizedTags = dedupeTags(tags, 20);
  const normalizedAnswers = (answers ?? [])
    .filter((answer): answer is string => typeof answer === "string")
    .map((answer) => answer.trim())
    .filter((answer) => answer.length > 0);
  const answerTags = mapModelLabelsToTags(normalizedAnswers);
  const merged = dedupeTags([...normalizedTags, ...answerTags], 20);

  const summary =
    merged.length > 0
      ? `Interest signals: ${merged.slice(0, 8).map((tag) => tag.replace(/_/g, " ")).join(", ")}.`
      : "No strong interest tags detected yet.";

  return {
    tags: merged,
    summary,
  };
}
