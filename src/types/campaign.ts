export type ValidationRule =
  | { type: 'flag'; expected: string; caseSensitive?: boolean }
  | { type: 'file_exists_equals'; path: string; expectedTrimmed: string }
  | { type: 'file_exists_contains'; path: string; expectedSubstring: string }
  | { type: 'file_header_hex'; path: string; offset: number; expectedHex: string }
  | { type: 'file_readable'; path: string }
  | { type: 'sql_result'; dbPath: string; expectedSql: string; orderMatters?: boolean }
  | { type: 'sql_uses_index'; dbPath: string; targetQuery: string; tableName: string }
  | { type: 'net_reachable'; fromNode: string; targetHost: string; port?: number }
  | { type: 'net_blocked'; fromNode: string; targetHost: string; port?: number }
  | {
      type: 'composite_net_and_file';
      fromNode: string;
      targetHost: string;
      port: number;
      path: string;
      expectedSubstring: string;
    };

export interface GitCommit {
  hash: string;
  author: string;
  date: string;
  message: string;
  diff: string;
}

export interface FirewallRule {
  id: string;
  action: 'ALLOW' | 'DENY';
  proto: 'TCP' | 'ICMP' | 'ANY';
  srcCidr: string;
  dstCidr: string;
  dstPort?: number;
  enabled: boolean;
}

export interface RouteEntry {
  cidr: string;
  via: string;
}

export interface ServicePort {
  port: number;
  name: string;
  bindAddress: '127.0.0.1' | '0.0.0.0';
}

export interface HttpEndpoint {
  host: string;
  port: number;
  path: string;
  requiredToken?: string;
  responseBody: string;
}

export interface PcapPacket {
  id: number;
  timestamp: string;
  srcIp: string;
  srcPort?: number;
  dstIp: string;
  dstPort?: number;
  proto: 'TCP' | 'DNS' | 'ICMP' | 'HTTP' | 'TLS';
  flags?: string;
  length: number;
  info: string;
  payloadPreview: string;
  suspicious?: boolean;
}

export interface NetworkNode {
  id: string;
  label: string;
  role: 'workstation' | 'router' | 'server';
  ip: string;
  mask: number;
  gateway?: string;
  hostsFile?: Record<string, string>;
  routes?: RouteEntry[];
  firewall?: FirewallRule[];
  services?: ServicePort[];
}

export interface NetworkTopology {
  nodes: NetworkNode[];
  links: Array<[string, string]>;
  dnsServerIp: string;
  dnsRecords: Record<string, string>;
  httpEndpoints: HttpEndpoint[];
  pcapPackets?: PcapPacket[];
}

export interface CampaignSeedFile {
  type: 'file' | 'dir';
  perms: string;
  owner?: string;
  immutable?: boolean;
  allowChmod?: boolean;
  encoding?: 'utf8' | 'base64';
  content?: string;
  modifiedAt?: string;
}

export interface ManualPage {
  id: string;
  title: string;
  category: 'cli' | 'hex' | 'sql' | 'net';
  markdown: string;
}

export interface PuzzleDef {
  id: string;
  app: 'term' | 'hex' | 'sql' | 'net';
  chapter: number;
  title: string;
  requires: string[];
  prompt: string;
  validation: ValidationRule;
  hints: [string, string, string];
  unlocks?: {
    files?: string[];
    note?: string;
  };
}

export interface TimelineNodeDef {
  id: string;
  time: string;
  title: string;
  actor: string;
  summary: string;
  requiredPuzzleId: string;
  targetApp: 'term' | 'hex' | 'sql' | 'net';
  targetPayload?: {
    filePath?: string;
    tab?: string;
    sqlPreset?: string;
  };
  linksTo?: string[];
}

export type CommsMessageTone = 'dispatch' | 'intruder' | 'system';

export interface CommsAlertDef {
  id: string;
  triggerPuzzleId: string;
  sender: string;
  role: string;
  title: string;
  message: string;
  tone?: CommsMessageTone;
  timestampLabel?: string;
  actionLabel?: string;
  actionApp?: 'term' | 'hex' | 'sql' | 'net' | 'board' | 'manual' | 'tracker';
  actionPayload?: {
    filePath?: string;
    tab?: string;
    sqlPreset?: string;
    manualPageId?: string;
  };
}

export interface SimProcess {
  pid: number;
  ppid: number;
  user: string;
  tty: string;
  cpu: number;
  mem: number;
  startedAt: string;
  command: string;
  suspicious?: boolean;
  killable?: boolean;
  note?: string;
}

export type AppLockId = 'term' | 'hex' | 'sql' | 'net' | 'board' | 'manual' | 'tracker';

export type ScriptedEventTrigger =
  | { type: 'campaign_start' }
  | { type: 'puzzle_solved'; puzzleId: string }
  | { type: 'process_killed'; pid: number };

export type ScriptedEventAction =
  | { type: 'unlock_apps'; apps: AppLockId[] }
  | { type: 'comms_message'; message: CommsAlertDef }
  | { type: 'toast'; title: string; detail: string; tone: 'info' | 'success' | 'error' }
  | {
      type: 'upsert_file';
      path: string;
      content: string;
      perms?: string;
      owner?: string;
      immutable?: boolean;
      append?: boolean;
    }
  | { type: 'delete_file'; path: string }
  | { type: 'spawn_process'; process: SimProcess }
  | { type: 'terminal_broadcast'; text: string; tone?: 'info' | 'warn' | 'alert' };

export interface ScriptedEventDef {
  id: string;
  trigger: ScriptedEventTrigger;
  delayMs?: number;
  actions: ScriptedEventAction[];
}

export interface OnboardingConfig {
  initialUnlockedApps: AppLockId[];
  bootMotd?: string;
  appUnlockHints?: Partial<Record<AppLockId, string>>;
}

export interface CampaignData {
  campaignId: string;
  version: number;
  title?: string;
  subtitle?: string;
  vfsSeed: Record<string, CampaignSeedFile>;
  gitRepos: Record<string, GitCommit[]>;
  databases: Record<string, { seedSql: string }>;
  network: NetworkTopology;
  manualPages: ManualPage[];
  puzzles: PuzzleDef[];
  timeline?: TimelineNodeDef[];
  commsAlerts?: CommsAlertDef[];
  onboarding?: OnboardingConfig;
  initialProcesses?: SimProcess[];
  events?: ScriptedEventDef[];
}
