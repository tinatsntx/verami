import {
  conciergeChat,
  extractSnapshotFromTranscript,
  firstMessageOpeners,
  draftIntroPlan,
  whyThisCouldWork,
} from '../../apps/backend/src/ai/openai';
import {
  generateDashboardConciergeReply,
  type DashboardConciergeMode,
} from '../../apps/backend/src/services/dashboardConcierge';
import { generateProfileStory } from '../../apps/backend/src/ai/profileStory';
import { analyzePhotoTags } from '../../apps/backend/src/ai/photoTags';
import { pickCalendarSuggestions } from '../../apps/backend/src/ai/calendarSuggestions';
import {
  generateChemistryInsightsV2,
  DEFAULT_CHEMISTRY_V2_MODULES,
} from '../../apps/backend/src/services/chemistryV2';
import { fixture } from './fixtures';
import type { Operation } from './gates';

export async function runOperation(operation: Operation, index: number, imageDataUrl: string) {
  const f = fixture(index);
  const transcript = `User: I live in ${f.city}, enjoy ${f.interests.join(' and ')}, and my stated relationship intent is ${f.intent}.\nUser: ${f.text}`;
  switch (operation) {
    case 'dashboard_concierge':
      return generateDashboardConciergeReply({
        mode: f.mode as DashboardConciergeMode,
        text: f.text,
        context: f.context,
        history: [],
      });
    case 'concierge_chat':
      return conciergeChat('Intake', [{ role: 'user', content: transcript }]);
    case 'extract_snapshot':
      return extractSnapshotFromTranscript(transcript);
    case 'profile_story':
      return generateProfileStory({
        intake: {
          email: `synthetic-${index}@example.test`,
          basics: { name: 'Alex', relationshipIntent: f.intent },
          location: {
            city: f.city,
            state: 'TX',
            country: 'US',
            timezone: 'America/Chicago',
            availability: { budget: 'low' },
          },
          preferences: { values: ['kindness', 'honesty'], interests: f.interests },
        } as any,
      });
    case 'first_message_openers':
      return firstMessageOpeners('Alex', 'Sam', transcript);
    case 'why_this_could_work':
      return whyThisCouldWork(
        { name: 'Alex', intent: f.intent, interests: f.interests, notes: f.text },
        { name: 'Sam', interests: ['cooking'], city: f.city },
      );
    case 'draft_intro_plan':
      return draftIntroPlan(f.city, 'Alex', 'Sam', transcript);
    case 'calendar_suggest': {
      const window = `${1 + (index % 6)}-${3 + (index % 6)} pm`;
      const base = { day: 'Sat', window, vibe: f.interests[0], area: f.city };
      return pickCalendarSuggestions({
        base,
        yourWindows: index === 14 ? ['Mon 8-10 am'] : [`Sat ${window}`, `Sun ${window}`],
        theirWindows: index === 14 ? ['Fri 6-8 pm'] : [`Sat ${window}`, `Sun ${window}`],
        candidates: [
          { ...base, why: 'Saturday option' },
          { ...base, day: 'Sun', why: 'Sunday option' },
          { ...base, day: 'Fri', why: 'Friday option' },
        ],
      });
    }
    case 'photo_analyze':
      return analyzePhotoTags(imageDataUrl);
    case 'chemistry_v2_visual_profile':
      return generateChemistryInsightsV2({
        modules: DEFAULT_CHEMISTRY_V2_MODULES,
        selectedPhotoIds: [f.id],
        photos: [
          {
            id: f.id,
            sourceValue: f.id,
            tags: [],
            blurry: index === 17,
            lowLight: index === 18,
            brightness: 120,
            contrast: 25,
            saturation: 40,
            redMean: 120,
            greenMean: 120,
            blueMean: 120,
            faceCoverage: index === 19 ? null : 0.2,
          },
        ],
        providerPhotos: [{ id: f.id, imageDataUrl, detail: 'low' }],
      });
  }
}
