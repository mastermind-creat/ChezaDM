export type ChangelogCategory = 'New' | 'Improved' | 'Fixed';

export interface ChangelogHighlight {
  category: ChangelogCategory;
  title: string;
  description: string;
}

export interface ChangelogEntry {
  id: string;
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: ChangelogHighlight[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    id: '2026.12.13-themes-profiles-moments',
    version: '2.5.1',
    date: 'Dec 13, 2026',
    title: 'Video Chat Themes, Video Moments & Detailed Profiles',
    summary:
      'Personalize conversations with looping video wallpapers, share trimmed video Moments, and manage contacts from detailed profiles.',
    highlights: [
      {
        category: 'New',
        title: '30-Second Video Chat Themes',
        description:
          'Pick a short looping video from Settings or Room Details with a frameless preview, clip trimmer, and circular upload progress.',
      },
      {
        category: 'New',
        title: 'Video Moments, Viewer Lists & Reposts',
        description:
          'Post short videos with automatic trimming, see who viewed your Moments, react or reply, and save or repost friends’ updates.',
      },
      {
        category: 'New',
        title: 'Detailed Contact Profiles',
        description:
          'Inspect shared media, files, links, and groups, add friends to groups, clear chat history, or block and report users in one sheet.',
      },
      {
        category: 'Improved',
        title: 'Automatic E2EE Key Sync',
        description:
          'Messages display seamlessly while security key sync runs cleanly from a simplified Sync verification view.',
      },
    ],
  },
  {
    id: '2026.12.07-messaging-moments',
    version: '2.5.0',
    date: 'Dec 7, 2026',
    title: 'Scheduled Messages, View-Once Media & Social Moments',
    summary:
      'Take control of when messages arrive, share media privately, and post short-lived updates with friends.',
    highlights: [
      {
        category: 'New',
        title: 'Scheduled Messages & Send When Online',
        description:
          'Schedule direct messages for a specific time or queue them to send when a friend comes online. Review or cancel pending messages.',
      },
      {
        category: 'New',
        title: 'Send Silently & Urgent Ping',
        description:
          'Choose quiet delivery or send a one-time urgent ping that can bypass Quiet Hours.',
      },
      {
        category: 'New',
        title: 'View-Once Photos, Videos & Voice Notes',
        description:
          'Share media through private storage with one-time access for each recipient; viewed media is removed when no longer needed or when it expires.',
      },
      {
        category: 'New',
        title: '24-Hour Social Moments',
        description:
          'Post photo or text Moments for all friends or Close Friends, react with emoji, and reply in a private DM. Moments expire after 24 hours.',
      },
    ],
  },
  {
    id: '2026.12.06-community',
    version: '2.4.0',
    date: 'Dec 6, 2026',
    title: 'People Directory, Starred Messages & Smarter Search',
    summary:
      'Discover everyone on ChezaDM, manage friend requests with clarity, keep unsent drafts, and star important messages.',
    highlights: [
      {
        category: 'New',
        title: 'Discover Everyone on ChezaDM',
        description:
          'Browse registered members under Friends → All People, filter by online status, search by @username or name, and send friend requests in one tap.',
      },
      {
        category: 'New',
        title: 'Starred Messages & Room Bookmarks',
        description:
          'Star key messages in any chat and jump back to them anytime from the Starred Messages drawer or room menu.',
      },
      {
        category: 'New',
        title: 'Saved Unsent Drafts & Date Dividers',
        description:
          'Half-written messages stay saved per chat with a Draft preview in your chat list, alongside Today / Yesterday date separators inside conversations.',
      },
      {
        category: 'New',
        title: 'Post-Update Changelog',
        description:
          'Every time you install a ChezaDM update, a summary of everything new appears once and dismisses cleanly after you read it.',
      },
      {
        category: 'Improved',
        title: 'Clear Friend Request Actions',
        description:
          'Incoming requests now show crisp Accept and Reject buttons, plus options to cancel outgoing requests or remove a friend.',
      },
      {
        category: 'Improved',
        title: 'In-Chat Search Stepper',
        description:
          'Search inside rooms now highlights matches in context with 1 / N jump arrows instead of hiding surrounding messages.',
      },
    ],
  },
  {
    id: '2026.12.01-chatlist',
    version: '2.3.0',
    date: 'Dec 1, 2026',
    title: 'Redesigned Chat List, Read Ticks & Responsive Header',
    summary:
      'Instant presence indicators, 48-hour expiry rings, swipe gestures, and adaptive chat headers.',
    highlights: [
      {
        category: 'New',
        title: 'Chat List Read Ticks & Smart Previews',
        description:
          'See sent, delivered, and read checkmarks plus typing status, missed calls, and media previews right in the conversation list.',
      },
      {
        category: 'Improved',
        title: 'Responsive Chat Navbar',
        description:
          'Header icons measure available width and gracefully tuck overflow items into the ⋮ menu while preserving active indicator dots.',
      },
      {
        category: 'Improved',
        title: 'Frameless Media & Lightbox Video Player',
        description:
          'Shared photos and videos render cleanly edge-to-edge and open in a full-screen viewer with playback and swipe navigation.',
      },
      {
        category: 'Fixed',
        title: 'Instant Online Presence & Grouped Call Attempts',
        description:
          'Online indicators update in real time and repeated missed or unanswered call attempts collapse into one tidy bubble.',
      },
    ],
  },
];

export const LATEST_CHANGELOG_ID = CHANGELOG_ENTRIES[0].id;

export function getUnseenChangelogEntries(sinceReleaseId?: string | null): ChangelogEntry[] {
  if (!sinceReleaseId) {
    return [];
  }
  const idx = CHANGELOG_ENTRIES.findIndex((entry) => entry.id === sinceReleaseId);
  if (idx === -1) {
    return [CHANGELOG_ENTRIES[0]];
  }
  if (idx === 0) {
    return [];
  }
  return CHANGELOG_ENTRIES.slice(0, idx);
}
