import type { WriterDocument } from '../types/editor';

export const DEFAULT_DOCUMENTS: WriterDocument[] = [
  {
    id: 'doc-q3-memo',
    title: 'Q3 Engineering Rollout Letter',
    updatedAt: Date.now() - 1000 * 60 * 14,
    contentHtml: `<h1>Q3 Platform Rollout Update</h1>
<p>Hi team, I wanted to write a quick note to let everyone know where we are at with the Q3 desktop migration and to make sure all of the groups recieve the updated dates before we head into next week. There has been a lot of back and forth about whether we should ship the macOS and Linux builds together, and after talking with QA, it seems like <span data-comment-id="seed-c1" class="pw-comment-anchor">keeping them aligned is definately the safer path</span> for support.</p>
<h2>Release Schedule</h2>
<p>Please review there schedule carefully and let me know if any milestone does not meets your team's current capacity. We have roughly three weeks before the public beta goes live.</p>
<h3>Desktop Build Freeze</h3>
<p>All feature branches for macOS and Fedora Linux need to be merged by <span data-comment-id="seed-c2" class="pw-comment-anchor">Thursday at 5:00 PM Pacific</span>. The release engineering group will cut candidate installers on Friday morning so testers can verify offline signing and printing behavior.</p>
<h3>Documentation &amp; Support Handoff</h3>
<p>Before we announce the beta, we need someone from product to finalize the migration FAQ, and support needs a short checklist covering local model setup. If your team has any open blockers, <span data-comment-id="seed-c3" class="pw-comment-anchor">please reply to this letter by Wednesday noon</span> with the specific issue and who owns the fix.</p>
<h2>Next Steps</h2>
<p>I know everyone is juggling multiple priorities right now, so I appreciate you taking the time to look over this. Once we confirm the dates on Thursday, I will send out the final calendar invites for the release readiness review.</p>`,
    comments: [
      {
        id: 'seed-c1',
        category: 'revision',
        body: 'Tighten this opening paragraph and lead directly with the ship-together decision.',
        quotedText: 'keeping them aligned is definately the safer path',
        sectionTitle: 'Q3 Platform Rollout Update',
        createdAt: Date.now() - 1000 * 60 * 48,
        updatedAt: Date.now() - 1000 * 60 * 48,
        resolved: false,
      },
      {
        id: 'seed-c2',
        category: 'research',
        body: 'Double-check with Release Engineering whether the Apple Silicon notarization queue needs a 3:00 PM cutoff instead.',
        quotedText: 'Thursday at 5:00 PM Pacific',
        sectionTitle: 'Desktop Build Freeze',
        createdAt: Date.now() - 1000 * 60 * 32,
        updatedAt: Date.now() - 1000 * 60 * 32,
        resolved: false,
      },
      {
        id: 'seed-c3',
        category: 'question',
        body: 'Should we cut the Wednesday noon deadline and gather blockers live in Thursday standup instead?',
        quotedText: 'please reply to this letter by Wednesday noon',
        sectionTitle: 'Documentation & Support Handoff',
        createdAt: Date.now() - 1000 * 60 * 15,
        updatedAt: Date.now() - 1000 * 60 * 15,
        resolved: false,
      },
    ],
  },
  {
    id: 'doc-architecture',
    title: 'Cross-Platform Workstation Spec',
    updatedAt: Date.now() - 1000 * 60 * 60 * 3,
    contentHtml: `<h1>Cross-Platform Architecture Notes</h1>
<p>This specification outlines a privacy-first local writing studio designed to run identically across macOS, Fedora Linux, and Android (including Samsung DeX) from a single shared codebase.</p>
<h2>Core Runtime Strategy</h2>
<p>Wrapping the TypeScript editor inside a <strong>Tauri v2</strong> Rust shell produces lightweight native binaries (~10 MB) without shipping a duplicate Chromium runtime on every machine.</p>
<h3>macOS &amp; Fedora Linux Targets</h3>
<ul>
<li><p><strong>macOS</strong>: Universal Apple Silicon + Intel <code>.app</code> and <code>.dmg</code> bundle using native WKWebView.</p></li>
<li><p><strong>Fedora Linux</strong>: Native <code>.rpm</code> and <code>.AppImage</code> packages using WebKitGTK with Wayland support.</p></li>
</ul>
<h3>Android &amp; Samsung DeX</h3>
<p>Tauri v2 compiles the same responsive interface to Android APK/AAB packages. When docked into Samsung DeX, the workspace automatically expands to full desktop layout with persistent outline navigation and keyboard shortcuts.</p>
<h2>Local &amp; Cloud AI Routing</h2>
<p>On desktop machines, the editor communicates directly with a local <strong>Ollama</strong> background daemon running models such as <code>gemma4:12b</code>. When writing on mobile devices without local GPU headroom, the provider switch routes requests to an online API endpoint without changing the writing workflow.</p>
<h3>Strict Editing Guardrails</h3>
<blockquote><p>Background AI inspects spelling and grammar only. Prose rewriting remains locked until explicitly permitted per request.</p></blockquote>`,
  },
];
