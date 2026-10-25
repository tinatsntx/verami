// Standalone development entry; not a route or entrypoint in the production build.
import { createRoot } from 'react-dom/client';
import { WarmIntroCard } from '../components/member/WarmIntroCard';
import type { DashboardWarmIntroPacket } from '../api/dashboard';
import '../styles/tailwind.css';
import '../styles/warm-spark.css';

const packet: DashboardWarmIntroPacket = {
  id: 'fictional-design-example', status: 'ready', audience: 'both',
  headline: 'A shared love of slow Sundays. A little room for discovery.',
  whyThisCouldWork: ['You both value consistency and kindness.', 'You prefer an easy first meeting in a public place.'],
  conversationStarter: 'What does your ideal Sunday look like?',
  goodNextStep: 'Start with one question. See where the conversation goes.',
  safetyNote: 'Keep first meetings in a public place.',
  updatedAt: '',
  viewerState: { lifecycleStatus: 'intro_response_needed', viewedAt: null, responseIntent: null, respondedAt: null },
  resolution: { status: 'intro_pending_response', waitingOn: 'viewer', otherMemberResponded: false, otherMemberViewedAt: null, otherMemberRespondedAt: null, mutualInterest: false, openerReady: false, openerSentOrChatStarted: false, viewerAskedForHelp: false, closedReason: null, conversationStartedAt: null, lastMessageAt: null },
};

function IntroductionPreview() {
  return (
    <main className="warm-spark spark-introduction-preview">
      <div className="spark-preview-shell">
      <p className="spark-eyebrow">Fictional example · No real members</p>
      <h1>A thoughtful introduction.</h1>
      <p className="spark-preview-copy">An example of the guidance in an existing Verami introduction.</p>
      <WarmIntroCard packet={packet} preview title="A little common ground" className="spark-intro-card" />
      </div>
    </main>
  );
}

if (import.meta.env.DEV) createRoot(document.getElementById('root')!).render(<IntroductionPreview />);
