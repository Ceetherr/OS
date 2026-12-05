import type { Case01EndingChoice } from '../engine/saveTypes';
import type { CampaignData, CampaignSeedFile, CommsAlertDef } from '../types/campaign';

export interface Case01EndingDef {
  choice: Case01EndingChoice;
  shortLabel: string;
  recipientTitle: string;
  recipientRole: string;
  recipientAddress: string;
  choiceSummary: string;
  dispositionBadge: string;
  endingHeadline: string;
  endingParagraphs: [string, string];
  transmissionReceiptText: string;
  case02FallbackPreview: string;
  case02DispositionTag: string;
  case02DispositionNote: string;
  case02BootMotd: string;
  case02BriefingReadme: string;
  case02OutcomeFileText: string;
  case02OpeningCommsAlert: CommsAlertDef;
  case02TrackerDispatches: Record<number, { from: string; subject: string; body: string }>;
  case02FinaleHeadline: string;
  case02FinaleAftermath: string;
}

export const CASE01_ENDINGS: Record<Case01EndingChoice, Case01EndingDef> = {
  ceo: {
    choice: 'ceo',
    shortLabel: 'Helios CEO',
    recipientTitle: 'Helios CEO · Henrik Lindholm',
    recipientRole: 'Executive Board & Legal Counsel',
    recipientAddress: 'ceo@helios.internal',
    choiceSummary:
      'Deliver the sealed bundle internally for quiet executive containment without public or regulatory disclosure.',
    dispositionBadge: 'INTERNAL BOARD NDA',
    endingHeadline: 'Executive Containment — Buried Under Board NDA',
    endingParagraphs: [
      'CEO Henrik Lindholm convenes an emergency closed-door board session within the hour. VP V. Krell is placed on quiet "medical administrative leave," Marcus Hale’s E-409 badge is scrubbed from facilities rosters, and the 400,000 staged manifests are purged silently off shadow-vpc-eu-west before market open.',
      'Publicly, Helios sticks to Maren’s cover story of a brief rack fiber fault. Maren returns from safe harbor under a mutual non-disclosure agreement—but Compliance Lead A. Morales warns you off the record that locking the audit inside executive vaults left Krell’s broader edge automation keys untouched.',
    ],
    transmissionReceiptText: [
      '=== TRACEOS EVIDENCE TRANSMISSION RECEIPT — INCIDENT #7741 ===',
      'RECIPIENT: Henrik Lindholm (CEO, Helios Cloud Logistics) <ceo@helios.internal>',
      'CLASSIFICATION: INTERNAL EXECUTIVE NDA',
      'DISPOSITION: V. Krell sidelined silently; hardware outage cover story retained.',
      'WARNING (A. MORALES): Edge automation credentials outside core vault remain active.',
      '',
    ].join('\n'),
    case02FallbackPreview:
      'Without external seizure or company-wide key rotation, Krell’s allies still control edge automation.',
    case02DispositionTag: 'Case 01 Sent to CEO (Internal NDA)',
    case02DispositionNote:
      'Management kept Incident #7741 secret under NDA—no public breach notice, leaving legacy edge keys active as Krell’s allies scramble to cover tracks.',
    case02BootMotd: [
      'TraceOS Recovery Shell (TermSH) — Case 02 Snapshot (2026-11-17 01:22 UTC)',
      'CASE 01 DISPOSITION: Sent to CEO Henrik Lindholm (Internal NDA — Silent Containment).',
      'NOTE: Krell’s edge keys were never publicly revoked. Inspect ~/case01_outcome.txt & ~/README_IF_MISSING.txt.',
    ].join('\n'),
    case02BriefingReadme: [
      '=== CASE 02 BRIEFING: EDGE-CACHE-02 (POST-NDA AFTERMATH) ===',
      '48 hours after you handed Incident #7741 to CEO Henrik Lindholm under Board NDA,',
      'executive counsel banned external disclosures and delayed full credential rotation.',
      '',
      'Tonight, telemetry fired on Edge Cache Cluster 02: someone with lingering internal access',
      'pushed a silent Redis config drift, disabled requirepass, and started streaming RDB shards offsite',
      'to erase Krell’s remaining edge footprint before the board audit resumes.',
      '',
      'Read /home/maren/case01_outcome.txt for the full NDA aftermath, then investigate:',
      '/srv/cache-ops (git log -p), /var/log/redis-audit.jsonl, /home/maren/captures/beacon_stub.bin,',
      '/opt/helios/cache_audit.db, and NetOps PCAP.',
      '',
    ].join('\n'),
    case02OutcomeFileText: [
      '=== CASE 01 DISPOSITION DOSSIER: EXECUTIVE NDA (SENT TO CEO) ===',
      'INCIDENT #7741 RECIPIENT: Henrik Lindholm <ceo@helios.internal>',
      'STATUS: Sealed Internally · Board NDA Active',
      '',
      'SUMMARY OF AFTERMATH (48H ELAPSED):',
      '- Public outage report still blames "UPLINK-04 optical transceiver failure."',
      '- VP V. Krell placed on quiet leave; Marcus Hale (E-409) dismissed without police referral.',
      '- To avoid alerting enterprise EU clients, executive counsel halted aggressive edge token revocation.',
      '- A. Morales flagged tonight’s edge-cache-02 Redis drift as an inside cleanup operation by',
      '  remaining Krell-aligned scripts using unrotated service tokens.',
      '',
    ].join('\n'),
    case02OpeningCommsAlert: {
      id: 'alert-c2-branch-ceo',
      triggerPuzzleId: '',
      sender: 'A. MORALES',
      role: 'Compliance Lead (NDA Backchannel)',
      tone: 'system',
      timestampLabel: '01:18 UTC',
      title: 'CEO Kept #7741 Under NDA — Now Edge-Cache-02 Is Bleeding',
      message:
        'Because Henrik buried Case 01 inside a Board NDA without sweeping edge credentials, someone inside Krell’s network just unlocked `edge-cache-02` and started streaming `shard_eu_manifests` offsite. Read `~/case01_outcome.txt` and trace `/srv/cache-ops` fast—management is still stalling external responders.',
      actionLabel: 'Inspect Cache Repo',
      actionApp: 'term',
    },
    case02TrackerDispatches: {
      1: {
        from: 'DISPATCH · A. MORALES (NDA BACKCHANNEL)',
        subject: 'Board NDA Backfired — Edge Cache Cluster Drift',
        body: 'Keeping Case 01 internal let Krell’s unrotated edge scripts survive. Someone pushed a silent Redis `replicaof` commit on `edge-cache-02`. Audit git, JSONL logs, and `beacon_stub.bin` before board counsel tries to hush this cluster too.',
      },
      2: {
        from: 'DISPATCH · A. MORALES (CONTAINMENT)',
        subject: 'Clean-Up Exfil Active — Sever Port 6389 & Seal Node',
        body: 'Identify the exfiltrated shard token in `cache_audit.db`, confirm the port `6389` stream in NetOps PCAP, block the rogue drop on `gw-edge`, and collect `/seal`—we need hard containment proof this time.',
      },
    },
    case02FinaleHeadline: 'NDA Shattered — Emergency Board Coup',
    case02FinaleAftermath:
      'With your sealed proof from both Incident #7741 and edge-cache-02 on the table, the Board can no longer contain Krell’s breach behind closed doors. Independent directors force CEO Henrik Lindholm to notify EU data regulators within 72 hours, terminate all remaining krell-holdings service accounts, and formally exonerate Maren Lindqvist.',
  },

  police: {
    choice: 'police',
    shortLabel: 'Cyber Police',
    recipientTitle: 'Federal Cyber Crime Taskforce',
    recipientRole: 'Law Enforcement & Regulators',
    recipientAddress: 'warrant-cc7741@cybercrimes.gov.example',
    choiceSummary:
      'Hand the chain-of-custody bundle directly to federal cybercrime investigators for criminal prosecution.',
    dispositionBadge: 'CRIMINAL REFERRAL · CC-7741',
    endingHeadline: 'Federal Subpoena Executed — Criminal Indictment Opened',
    endingParagraphs: [
      'Within four hours, Federal Cyber Crime agents serve preservation Warrant #CC-7741 on Helios’s Oslo and Frankfurt enclaves. V. Krell’s corporate access is frozen under subpoena, and temp contractor Marcus Hale (E-409) is taken into custody after matching the reconstructed badge photo.',
      'Maren Lindqvist is immediately cleared of sabotage accusations and placed under formal whistleblower protection. Lead Investigator R. Vasquez cautions that Krell’s external confederates still possess dormant perimeter tokens—and may attempt a panic wipe of edge shards ahead of tomorrow’s forensic seizure.',
    ],
    transmissionReceiptText: [
      '=== TRACEOS EVIDENCE TRANSMISSION RECEIPT — INCIDENT #7741 ===',
      'RECIPIENT: Federal Cyber Crime Taskforce <warrant-cc7741@cybercrimes.gov.example>',
      'CLASSIFICATION: CHAIN-OF-CUSTODY SUBPOENA (WARRANT #CC-7741)',
      'DISPOSITION: Krell assets frozen; Marcus Hale detained; Maren protected as whistleblower.',
      'NOTE (AGENT VASQUEZ): Expect desperate evidence-destruction attempts on perimeter caches.',
      '',
    ].join('\n'),
    case02FallbackPreview:
      'Facing federal subpoenas, Krell’s confederates may panic-exfiltrate or burn edge shards.',
    case02DispositionTag: 'Case 01 Sent to Police (Warrant #CC-7741)',
    case02DispositionNote:
      'Federal Cyber Crime froze Krell’s core accounts under Warrant #CC-7741—triggering a panicked offsite dump of `shard_eu_manifests` on `edge-cache-02` before seizure.',
    case02BootMotd: [
      'TraceOS Recovery Shell (TermSH) — Case 02 Snapshot (2026-11-17 01:22 UTC)',
      'CASE 01 DISPOSITION: Sent to Cyber Crime Taskforce (Warrant #CC-7741 Active).',
      'ALERT: Krell’s confederates are dumping edge caches ahead of seizure. See ~/case01_outcome.txt.',
    ].join('\n'),
    case02BriefingReadme: [
      '=== CASE 02 BRIEFING: EDGE-CACHE-02 (SUBPOENA EVASION) ===',
      '48 hours after you turned Incident #7741 over to Federal Cyber Crime (Warrant #CC-7741),',
      'investigators locked down Helios core vaults and detained Marcus Hale.',
      '',
      'Tonight at 01:15 UTC—eight hours before federal agents arrive to image perimeter nodes—',
      'an internal pivot (10.88.4.19) stripped Redis auth on Edge Cache Cluster 02 and began',
      'panic-streaming shard_eu_manifests offsite to preserve stolen cargo outside court reach.',
      '',
      'Read /home/maren/case01_outcome.txt for Warrant #CC-7741 details, then inspect',
      '/srv/cache-ops (git log -p), /var/log/redis-audit.jsonl, /home/maren/captures/beacon_stub.bin,',
      '/opt/helios/cache_audit.db, and NetOps PCAP.',
      '',
    ].join('\n'),
    case02OutcomeFileText: [
      '=== CASE 01 DISPOSITION DOSSIER: WARRANT #CC-7741 (SENT TO POLICE) ===',
      'INCIDENT #7741 RECIPIENT: Federal Cyber Crime Taskforce <warrant-cc7741@cybercrimes.gov.example>',
      'STATUS: Criminal Subpoena Active · Lead Liaison: Agent R. Vasquez',
      '',
      'SUMMARY OF AFTERMATH (48H ELAPSED):',
      '- V. Krell’s core Helios accounts frozen; grand jury preservation order issued for Rack B.',
      '- Maren Lindqvist cleared of wrongdoing and assisting taskforce under whistleblower status.',
      '- Tonight’s edge-cache-02 alert hit while federal seizure vans were staged for 09:00 UTC:',
      '  suspects used an unmonitored cache deploy token to siphon 640 MB before seizure.',
      '',
    ].join('\n'),
    case02OpeningCommsAlert: {
      id: 'alert-c2-branch-police',
      triggerPuzzleId: '',
      sender: 'AGENT R. VASQUEZ',
      role: 'Cyber Crime Unit · CC-7741',
      tone: 'dispatch',
      timestampLabel: '01:18 UTC',
      title: 'Warrant #CC-7741 Triggered Panic Dump on Edge-Cache-02',
      message:
        'Your Case 01 bundle gave us the probable cause to freeze Krell’s core accounts—and his outside crew just panicked before our morning seizure. They stripped auth on `edge-cache-02` and started draining `shard_eu_manifests`. Read `~/case01_outcome.txt` and seal the cache so we lock the second indictment.',
      actionLabel: 'Open TermSH',
      actionApp: 'term',
    },
    case02TrackerDispatches: {
      1: {
        from: 'DISPATCH · AGENT VASQUEZ (WARRANT #CC-7741)',
        subject: 'Pre-Seizure Panic Drift on Edge-Cache-02',
        body: 'Following your criminal referral of Case 01, suspects on `10.88.4.19` disabled Redis auth on `edge-cache-02` ahead of our 09:00 warrant sweep. Preserve git diffs, audit logs, and `beacon_stub.bin` for supplemental evidence.',
      },
      2: {
        from: 'DISPATCH · TASKFORCE & MORALES',
        subject: 'Sever Rogue Exfil & Seal Cache for Subpoena',
        body: 'Extract the `svc_cache_ops` token in `cache_audit.db`, cut `198.51.100.77:6389` in NetOps, and seal `/seal`—every sealed packet strengthens the prosecution.',
      },
    },
    case02FinaleHeadline: 'Supplemental Evidence Sealed for Federal Trial',
    case02FinaleAftermath:
      'Agent R. Vasquez appends your edge-cache-02 containment seal directly to Warrant #CC-7741, tying the 10.88.4.19 pivot and 198.51.100.77 replica drop to V. Krell’s offshore co-conspirators. All remaining shards are preserved intact ahead of trial, and Maren returns to lead Helios’s hardened security team.',
  },

  journalist: {
    choice: 'journalist',
    shortLabel: 'Journalist',
    recipientTitle: 'The Civic Ledger · Clara Vance',
    recipientRole: 'Investigative Tech Desk',
    recipientAddress: 'tips@civicledger.press',
    choiceSummary:
      'Leak the verified audit bundle to investigative press for immediate public disclosure and sunlight.',
    dispositionBadge: 'FRONT-PAGE PUBLIC EXPOSÉ',
    endingHeadline: 'Sunlight Disclosure — Front-Page Exposé Published',
    endingParagraphs: [
      'By 06:00 UTC, Clara Vance publishes the verified svc_audit trace, V. Krell’s E-409 Rack B overrides, and the 400,000-manifest staging logs on the front page of The Civic Ledger. Helios trading halts before market open, EU privacy regulators launch an emergency audit, and Maren Lindqvist is publicly vindicated.',
      'V. Krell resigns in disgrace before noon—but Helios’s fractured emergency ops teams are overwhelmed by press inquiries and uncoordinated password resets, leaving a blind spot on perimeter edge clusters where a third-party buyer tries to snatch the remaining EU manifests in the chaos.',
    ],
    transmissionReceiptText: [
      '=== TRACEOS EVIDENCE TRANSMISSION RECEIPT — INCIDENT #7741 ===',
      'RECIPIENT: Clara Vance (The Civic Ledger) <tips@civicledger.press> · PGP 0x9F2A',
      'CLASSIFICATION: PUBLIC WHISTLEBLOWER DISCLOSURE',
      'DISPOSITION: Front-page exposé live; V. Krell resigned; EU regulators investigating.',
      'RISK NOTE: Operational chaos around public fallout leaves edge clusters exposed.',
      '',
    ].join('\n'),
    case02FallbackPreview:
      'Public scandal forces sudden panic lockdowns—leaving edge nodes vulnerable to opportunistic raids.',
    case02DispositionTag: 'Case 01 Leaked to Journalist (Public Exposé)',
    case02DispositionNote:
      'The Civic Ledger front-page leak forced Krell’s resignation and triggered PR panic at Helios—creating an unmonitored window exploited tonight on `edge-cache-02`.',
    case02BootMotd: [
      'TraceOS Recovery Shell (TermSH) — Case 02 Snapshot (2026-11-17 01:22 UTC)',
      'CASE 01 DISPOSITION: Leaked to The Civic Ledger (Public Exposé Published).',
      'CONTEXT: Amid PR crisis & regulator sweep, an opportunist hit edge-cache-02. See ~/case01_outcome.txt.',
    ].join('\n'),
    case02BriefingReadme: [
      '=== CASE 02 BRIEFING: EDGE-CACHE-02 (PUBLIC FALLOUT WINDOW) ===',
      '48 hours after The Civic Ledger published your leaked Incident #7741 bundle,',
      'V. Krell resigned in disgrace and EU data inspectors descended on Helios headquarters.',
      '',
      'Amid emergency rotations and PR crisis lockdowns, an intruder pivoted from 10.88.4.19',
      'onto Edge Cache Cluster 02, disabled Redis protected-mode, and began draining',
      'shard_eu_manifests before EU inspectors complete their morning audit.',
      '',
      'Read /home/maren/case01_outcome.txt for press fallout context, then inspect',
      '/srv/cache-ops (git log -p), /var/log/redis-audit.jsonl, /home/maren/captures/beacon_stub.bin,',
      '/opt/helios/cache_audit.db, and NetOps PCAP.',
      '',
    ].join('\n'),
    case02OutcomeFileText: [
      '=== CASE 01 DISPOSITION DOSSIER: PUBLIC EXPOSÉ (SENT TO JOURNALIST) ===',
      'INCIDENT #7741 RECIPIENT: Clara Vance <tips@civicledger.press> (The Civic Ledger)',
      'STATUS: Published Front Page · V. Krell Resigned · EU Regulatory Audit Active',
      '',
      'SUMMARY OF AFTERMATH (48H ELAPSED):',
      '- Every major outlet carried the Rack B badge log and shadow-vpc staging proof.',
      '- Maren Lindqvist cleared in public; CEO summoned before emergency parliamentary panel.',
      '- Tonight’s edge-cache-02 breach exploited confusion between emergency press war-rooms and',
      '  on-call rotations as an outside buyer moved to pull shard_eu_manifests before dawn.',
      '',
    ].join('\n'),
    case02OpeningCommsAlert: {
      id: 'alert-c2-branch-journalist',
      triggerPuzzleId: '',
      sender: 'A. MORALES',
      role: 'Compliance Lead (Crisis Desk)',
      tone: 'system',
      timestampLabel: '01:18 UTC',
      title: 'Post-Exposé Scramble Left Edge-Cache-02 Exposed',
      message:
        'Since *The Civic Ledger* broke Case 01 wide open, Krell is out—but half of Ops is locked in regulator hearings while someone on `10.88.4.19` just hijacked `edge-cache-02` to steal the last EU shard before dawn. Check `~/case01_outcome.txt` and stop the bleed.',
      actionLabel: 'Open TermSH',
      actionApp: 'term',
    },
    case02TrackerDispatches: {
      1: {
        from: 'DISPATCH · A. MORALES (CRISIS DESK)',
        subject: 'Media Storm Blind Spot — Edge-Cache-02 Compromised',
        body: 'Public disclosure vindicated Maren and forced Krell out, yet while Ops scrambled under regulator scrutiny, someone mutated Redis config on `edge-cache-02`. Trace the git push, audit JSONL, and `beacon_stub.bin`.',
      },
      2: {
        from: 'DISPATCH · A. MORALES (REGULATORY AUDIT)',
        subject: 'Stop Second Leak Before Morning Press Briefing',
        body: 'If `shard_eu_manifests` finishes draining to `198.51.100.77:6389`, EU inspectors will shut Helios down permanently. Pull the token from `cache_audit.db`, block port `6389`, and seal `/seal`.',
      },
    },
    case02FinaleHeadline: 'Second Breach Halted — Full Public Transparency Secured',
    case02FinaleAftermath:
      'Containing edge-cache-02 before the morning press cycle prevented a catastrophic second leak on top of Incident #7741. Clara Vance publishes a follow-up noting Helios’s recovery team caught and sealed the secondary raid in real time, crediting Maren’s forensic architecture for saving EU customer records.',
  },
};

export function applyCase01ChoiceToCampaignSeed(
  campaign: CampaignData,
  choice: Case01EndingChoice | null
): Record<string, CampaignSeedFile> {
  if (campaign.campaignId !== 'campaign-02' || !choice) {
    return campaign.vfsSeed;
  }

  const def = CASE01_ENDINGS[choice];
  return {
    ...campaign.vfsSeed,
    '/home/maren/README_IF_MISSING.txt': {
      type: 'file',
      perms: '0644',
      owner: 'maren',
      immutable: true,
      encoding: 'utf8',
      content: def.case02BriefingReadme,
    },
    '/home/maren/case01_outcome.txt': {
      type: 'file',
      perms: '0644',
      owner: 'maren',
      immutable: true,
      encoding: 'utf8',
      content: def.case02OutcomeFileText,
    },
  };
}
