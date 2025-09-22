export type CandidateProfile = {
  id: string;
  name: string;
  age: number;
  pronouns: string;
  city: string;
  neighborhood: string;
  occupation: string;
  tagline: string;
  about: string;
  values: string[];
  dealbreakers: string[];
  interests: string[];
  lifestyle: {
    smoking: 'yes' | 'no' | 'sometimes';
    drinking: 'none' | 'low' | 'social' | 'often';
    wantsKids: 'yes' | 'no' | 'open';
    faithPractice?: string;
    schedule?: string;
  };
  readyFor?: string[];
};

export const CANDIDATES: CandidateProfile[] = [
  {
    id: "jordan-kim",
    name: "Jordan Kim",
    age: 32,
    pronouns: "she/her",
    city: "Dallas, TX",
    neighborhood: "Bishop Arts",
    occupation: "Art teacher",
    tagline: "Creative mentor with big Sunday dinner energy",
    about:
      "Leads the visual arts program at a public magnet school and volunteers at the DMA. Weekends mean gallery walks, cooking Korean family recipes, and hiking at Cedar Ridge with friends.",
    values: ["long_term", "service", "family", "creative_expression", "faith_friendly"],
    dealbreakers: ["daily smoker", "does not want kids ever"],
    interests: ["gallery hopping", "farmers markets", "pottery", "hiking"],
    lifestyle: {
      smoking: "no",
      drinking: "social",
      wantsKids: "open",
      faithPractice: "Progressive Presbyterian roots; attends twice a month",
      schedule: "Weekdays 7a-4p, open most evenings",
    },
    readyFor: ["nurturing commitment", "shared service projects"],
  },
  {
    id: "marcus-allen",
    name: "Marcus Allen",
    age: 35,
    pronouns: "he/him",
    city: "Dallas, TX",
    neighborhood: "Lakewood",
    occupation: "Product strategist at a climate tech startup",
    tagline: "Strategic optimist obsessed with impact",
    about:
      "Runs product at a Series B climate tech firm and mentors founders at The DEC. Loves sunrise rides around White Rock Lake and curating dinner salons for friends.",
    values: ["long_term", "ambition", "service", "wellness", "family"],
    dealbreakers: ["unwilling to travel", "anti-kid"],
    interests: ["cycling", "meal prepping", "live jazz", "mentoring"],
    lifestyle: {
      smoking: "no",
      drinking: "social",
      wantsKids: "yes",
      faithPractice: "Spiritual but not religious; enjoys mindfulness retreats",
      schedule: "Early workouts, travels one week each month",
    },
    readyFor: ["building a grounded partnership", "co-hosting dinner salons"],
  },
  {
    id: "priya-shah",
    name: "Priya Shah",
    age: 29,
    pronouns: "she/her",
    city: "Plano, TX",
    neighborhood: "Legacy West",
    occupation: "Healthcare operations leader",
    tagline: "Systems thinker who leads with heart",
    about:
      "Modernized patient flow at a regional hospital system and leads a women-in-medicine book club. Saturdays alternate between hot yoga and cheering on the Mavs with her brothers.",
    values: ["long_term", "family", "service", "growth", "balance"],
    dealbreakers: ["rigid gender roles", "heavy partier"],
    interests: ["hot yoga", "NBA games", "cookbook testing", "community volunteering"],
    lifestyle: {
      smoking: "no",
      drinking: "low",
      wantsKids: "open",
      faithPractice: "Hindu upbringing; celebrates major festivals with family",
      schedule: "Hospital hours with two free weeknights",
    },
    readyFor: ["thoughtful partnership", "community rooted family planning"],
  },
  {
    id: "elena-rodriguez",
    name: "Elena Rodriguez",
    age: 33,
    pronouns: "she/her",
    city: "Dallas, TX",
    neighborhood: "Oak Lawn",
    occupation: "Urban planner",
    tagline: "City shaper who believes in joyful neighborhoods",
    about:
      "Designs equitable transit corridors for DART and co-leads a Latina professionals network. Sundays rotate between salsa socials and planning community garden builds.",
    values: ["long_term", "equity", "community", "adventure", "family"],
    dealbreakers: ["closed-minded", "sedentary lifestyle"],
    interests: ["urban hikes", "salsa dancing", "community gardening", "travel"],
    lifestyle: {
      smoking: "no",
      drinking: "social",
      wantsKids: "open",
      faithPractice: "Catholic family with flexible practice",
      schedule: "Flexible schedule with evening community meetings",
    },
    readyFor: ["co-creating a lively home", "shared civic projects"],
  },
  {
    id: "cameron-brooks",
    name: "Cameron Brooks",
    age: 31,
    pronouns: "he/him",
    city: "Fort Worth, TX",
    neighborhood: "Near Southside",
    occupation: "Commercial architect",
    tagline: "Design nerd with a patient, grounded vibe",
    about:
      "Focuses on adaptive reuse projects and serves on the board of a housing non-profit. Weekends include pickup basketball, smoking brisket for neighbors, and deep dives into sci-fi novels.",
    values: ["long_term", "stability", "creativity", "service", "playfulness"],
    dealbreakers: ["career drifter", "unreliable"],
    interests: ["architecture tours", "bbq", "pickup basketball", "sci-fi"],
    lifestyle: {
      smoking: "no",
      drinking: "social",
      wantsKids: "yes",
      faithPractice: "Non-denominational Christian, attends monthly",
      schedule: "Project site visits midweek; most weekends local",
    },
    readyFor: ["designing a future home", "steady emotional support"],
  },
  {
    id: "alexis-nguyen",
    name: "Alexis Nguyen",
    age: 34,
    pronouns: "they/she",
    city: "Dallas, TX",
    neighborhood: "Deep Ellum",
    occupation: "Head of experience design at a mission-driven fintech",
    tagline: "Playful strategist with a big empathy battery",
    about:
      "Builds inclusive product journeys by day and hosts improv-for-leaders workshops by night. Loves food truck crawls, road trips to national parks, and mentoring queer youth.",
    values: ["long_term", "authenticity", "adventure", "equity", "joy"],
    dealbreakers: ["dishonesty", "emotionally unavailable"],
    interests: ["improv", "food truck crawls", "national parks", "mentoring"],
    lifestyle: {
      smoking: "no",
      drinking: "social",
      wantsKids: "open",
      faithPractice: "Buddhist meditation with a weekly sangha",
      schedule: "Flexible hybrid schedule; open to travel",
    },
    readyFor: ["co-creating rituals", "expansive love that celebrates identity"],
  },
];